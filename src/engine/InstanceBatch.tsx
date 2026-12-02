import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { CYLINDER_AXIS, sphereSegmentsFor, unitGeometry, type UnitKind } from './units'
import { createBatchMaterial, type SurfaceKind } from './materials'

/**
 * ChemViz · 实例化批渲染核心
 * ------------------------------------------------------------
 * 一个批 = 一份单位几何 + 一份材质 + 一次 draw call。调用方在 write() 里逐实例写
 * 「位置 / 尺寸 / 颜色 / 不透明度」，本组件负责把这几组数组标脏并交给 GPU。
 *
 * 为什么动画器要用它：旧写法每个原子一个 mesh、每根键两个半 mesh，一个反应几十个 draw call，
 * 高 DPR 大屏下 GPU 提交开销全花在这些重复小对象上；成批后原子一批、键一批。
 *
 * 不可见的实例直接把缩放写成 0：几何塌成一个点，既不占填充也不投影，
 * 省掉旧写法里「material.transparent 但 mesh.visible=false」那套遮丑逻辑。
 */

/** 低于该不透明度就当作不存在（塌成 0 缩放），和逐 mesh 时代的取值一致 */
export const MIN_VISIBLE_OPACITY = 0.02

const MATRIX = new THREE.Matrix4()
const QUAT = new THREE.Quaternion()
const POS = new THREE.Vector3()
const SCALE = new THREE.Vector3()
const DIR = new THREE.Vector3()
const MID = new THREE.Vector3()
const COLOR = new THREE.Color()

/** 交给调用方的逐实例写入接口，只在 write() 回调期间有效 */
export interface BatchWriter {
  /** 球：世界坐标 + 实际半径 + 不透明度（1 = 完全不透明） */
  sphere(index: number, x: number, y: number, z: number, radius: number, opacity: number): void
  /** 棍：两端世界坐标 + 半径 + 不透明度，长度由两端算出，所以拉伸 / 生长不用调用方算中点 */
  bar(
    index: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    radius: number,
    opacity: number,
  ): void
  /** 逐实例颜色：同批里不同元素共用一份材质，靠 instanceColor 区分 */
  tint(index: number, color: THREE.ColorRepresentation): void
}

interface BatchModel {
  mesh: THREE.InstancedMesh
  opacity: Float32Array
  attribute: THREE.InstancedBufferAttribute
}

function makeWriter(model: BatchModel): BatchWriter {
  const { mesh, opacity, attribute } = model

  const hide = (index: number, o: number, radius: number) => {
    // 塌成 0 缩放 + alpha 0，两个通道都归零，避免出现「看不见但还在投影」的球
    if (o < MIN_VISIBLE_OPACITY || radius <= 0) {
      MATRIX.compose(POS.set(0, 0, 0), QUAT.identity(), SCALE.set(0, 0, 0))
      mesh.setMatrixAt(index, MATRIX)
      opacity[index] = 0
      attribute.needsUpdate = true
      return true
    }
    return false
  }

  return {
    sphere(index, x, y, z, radius, o) {
      if (hide(index, o, radius)) return
      MATRIX.compose(POS.set(x, y, z), QUAT.identity(), SCALE.setScalar(radius))
      mesh.setMatrixAt(index, MATRIX)
      opacity[index] = o
      attribute.needsUpdate = true
    },
    bar(index, ax, ay, az, bx, by, bz, radius, o) {
      DIR.set(bx - ax, by - ay, bz - az)
      const length = DIR.length()
      if (hide(index, o, radius * length)) return
      MID.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
      QUAT.setFromUnitVectors(CYLINDER_AXIS, DIR.divideScalar(length))
      MATRIX.compose(MID, QUAT, SCALE.set(radius, length, radius))
      mesh.setMatrixAt(index, MATRIX)
      opacity[index] = o
      attribute.needsUpdate = true
    },
    tint(index, color) {
      mesh.setColorAt(index, COLOR.set(color as THREE.ColorRepresentation))
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    },
  }
}

export interface InstanceBatchProps {
  unit: UnitKind
  surface: SurfaceKind
  count: number
  /** 逐帧写入（动画批）；静态批只在挂载与 count 变化时写一次，省掉每帧的缓冲区上传 */
  dynamic?: boolean
  write: (writer: BatchWriter) => void
  /**
   * 实例级指针事件：装了才让这个批进 R3F 的拾取列表，命中实例的序号由 event.instanceId 给出。
   * 进入只认 onPointerMove —— over/out 是按对象发的，从 A 球滑到 B 球不会先 out 再 over，
   * 卡片因此不在两颗原子之间闪一下。
   */
  onInstanceOver?: (index: number, event: ThreeEvent<PointerEvent>) => void
  /** 指针离开整个批（回到空白处或别的物体上），index 不可靠，只用来清悬停 */
  onInstanceOut?: (event: ThreeEvent<PointerEvent>) => void
  /** 命中实例的序号同样来自 event.instanceId；R3F 的 click 事件基类是 MouseEvent */
  onInstanceClick?: (index: number, event: ThreeEvent<MouseEvent>) => void
  /** 这次点击没落在本批上（空白处 / 键棍 / 地面）：分子页拿它取消固定 */
  onMissedClick?: (event: MouseEvent) => void
}

/** 命中实例的序号：非实例命中或越界序号一律当作没命中，免得把隐形槽位当成画面内容 */
function indexOf(e: { instanceId?: number }, count: number) {
  const i = e.instanceId
  return i === undefined || i < 0 || i >= count ? -1 : i
}

export default function InstanceBatch({
  unit,
  surface,
  count,
  dynamic = true,
  write,
  onInstanceOver,
  onInstanceOut,
  onInstanceClick,
  onMissedClick,
}: InstanceBatchProps) {
  const meshRef = useRef<THREE.InstancedMesh | null>(null)

  const { geometry, material } = useMemo(() => {
    // 实例数决定球的细分档位：批越大，单颗球越不该占三角形
    const g = unitGeometry(unit, unit === 'sphere' ? sphereSegmentsFor(count) : undefined)
    g.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(new Float32Array(count), 1))
    return { geometry: g, material: createBatchMaterial(surface) }
  }, [unit, surface, count])

  // 批的生命周期跟着几何 / 材质走，卸载时一起释放，避免切反应时显存只涨不落
  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  const model = (): BatchModel | null => {
    const mesh = meshRef.current
    if (!mesh) return null
    const attribute = geometry.getAttribute('aOpacity') as THREE.InstancedBufferAttribute
    return { mesh, opacity: attribute.array as Float32Array, attribute }
  }

  const flush = () => {
    const current = model()
    if (!current) return
    write(makeWriter(current))
    current.mesh.instanceMatrix.needsUpdate = true
    if (current.mesh.instanceColor) current.mesh.instanceColor.needsUpdate = true
    current.attribute.needsUpdate = true
  }

  // ref 回调先于 layout effect，所以这里 mesh 已经就位
  useLayoutEffect(flush, [geometry, count, write])
  useFrame(() => {
    if (dynamic) flush()
  })

  return (
    <instancedMesh
      ref={(el) => {
        meshRef.current = el
        // 实例矩阵每帧重算，视锥剔除用的包围球会过时，直接关掉剔除
        if (el) {
          el.frustumCulled = false
          el.instanceMatrix.setUsage(dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage)
          // 先建出 instanceColor（基色纯白，tint() 随后写入真实元素色）
          el.setColorAt(0, COLOR.set('#ffffff'))
        }
      }}
      args={[geometry, material, count]}
      castShadow
      onPointerMove={
        onInstanceOver &&
        ((e) => {
          const i = indexOf(e, count)
          if (i >= 0) onInstanceOver(i, e)
        })
      }
      onPointerOut={onInstanceOut && ((e) => onInstanceOut(e))}
      onClick={
        onInstanceClick &&
        ((e) => {
          const i = indexOf(e, count)
          if (i >= 0) onInstanceClick(i, e)
        })
      }
      onPointerMissed={onMissedClick && ((e) => onMissedClick(e))}
    />
  )
}
