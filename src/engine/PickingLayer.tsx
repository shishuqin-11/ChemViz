import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import PickCard from './PickCard'
import { forEachPickable, pickSphere, type PickableAtom } from './picking'
import { usePickingStore } from '@/store/usePickingStore'

/**
 * ChemViz · 隐式交互层（Raycaster 悬停 + 名称卡片）
 * ------------------------------------------------------------
 * 本组件只做一件事：每帧用 Raycaster 把指针射线对全部可拾取原子做球面求交，取最近的一颗写进
 * usePickingStore，卡片由 PickCard 读同一份状态弹出来。晶格与反应场景走这条通道；
 * 分子页改由 InstancedMesh 的实例事件报悬停，所以那边不挂本组件（见 EngineLabPage 的模式分支）。
 *
 * 不做逐 mesh 的 raycast：V2 之后原子都在 InstancedMesh 里，不可见的实例矩阵缩放为 0，
 * three 的实例求交会把这些退化矩阵当有效对象命中；对位置数组做解析求交既准又便宜。
 */

/** 命中半径放大系数：原子球在屏幕上只有十几像素，按真实半径要点得很准才算不上「隐式」 */
const PICK_SCALE = 1.3
/** 按下与抬起超过这个位移就算拖动视角，不是点击 */
const CLICK_SLOP = 4

const SPHERE = new THREE.Sphere()
const HIT = new THREE.Vector3()

function bestHitOn(ray: THREE.Ray): PickableAtom | null {
  let best: PickableAtom | null = null
  let bestDistance = Infinity
  forEachPickable((item) => {
    if (!item.visible) return
    if (!ray.intersectSphere(pickSphere(item, PICK_SCALE, SPHERE), HIT)) return
    const distance = ray.origin.distanceTo(HIT)
    if (distance < bestDistance) {
      bestDistance = distance
      best = item
    }
  })
  return best
}

export default function PickingLayer() {
  const camera = useThree((s) => s.camera)
  const pointer = useThree((s) => s.pointer)
  const gl = useThree((s) => s.gl)
  /**
   * three 的 pointer 初值是 NDC (0,0)，也就是画布正中心。不门控的话首帧就有一次「谁也没碰过」的求交：
   * 离屏幕中心最近的那颗原子被涂成高亮色、顶上凭空弹出一张名称卡片，触屏设备上更是永远不会有鼠标进来。
   */
  const armed = useRef(false)

  const raycaster = useMemo(() => new THREE.Raycaster(), [])

  useEffect(() => {
    const dom = gl.domElement
    let downX = 0
    let downY = 0
    const onMove = () => {
      armed.current = true
    }
    const onDown = (e: PointerEvent) => {
      armed.current = true
      downX = e.clientX
      downY = e.clientY
    }
    const onUp = (e: PointerEvent) => {
      // 拖动旋转视角的收尾也会触发 pointerup，位移超过阈值就不该改固定状态
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > CLICK_SLOP) return
      const { hover: hit, toggleSelect } = usePickingStore.getState()
      toggleSelect(hit)
    }
    const onLeave = () => {
      armed.current = false
      usePickingStore.getState().setHover(null)
    }
    dom.addEventListener('pointermove', onMove)
    dom.addEventListener('pointerdown', onDown)
    dom.addEventListener('pointerup', onUp)
    dom.addEventListener('pointerleave', onLeave)
    return () => {
      dom.removeEventListener('pointermove', onMove)
      dom.removeEventListener('pointerdown', onDown)
      dom.removeEventListener('pointerup', onUp)
      dom.removeEventListener('pointerleave', onLeave)
    }
  }, [gl])

  useFrame(() => {
    if (!armed.current) return
    raycaster.setFromCamera(pointer, camera)
    usePickingStore.getState().setHover(bestHitOn(raycaster.ray))
  })

  return <PickCard />
}
