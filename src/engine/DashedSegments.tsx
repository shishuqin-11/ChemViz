import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { createDashedLineMaterial } from './materials'
import { MIN_VISIBLE_OPACITY } from './InstanceBatch'

/**
 * ChemViz · 虚线批（LineSegments）
 * ------------------------------------------------------------
 * 离子键 / 配位键 / 晶胞棱边一律走这一条通道：一条线段就是两个顶点，
 * 整批一次 draw call，dashSize 与线长自适配。旧写法用一串小圆柱拼虚线，
 * 段数一多就是几十倍的对象数，而且线的疏密不会跟着键长变。
 *
 * 逐段淡入淡出走 RGBA 顶点色（three 在 color 属性 itemSize=4 时启用 USE_COLOR_ALPHA），
 * 所以一根键在断裂阶段单独变淡，不会带着整批一起消失。
 */

export interface SegmentWriter {
  /** 两端世界坐标 + 颜色 + 不透明度；alpha 不足时两端重合，等于从批里摘掉 */
  set(
    index: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    color: THREE.ColorRepresentation,
    opacity: number,
  ): void
}

export interface DashedSegmentsProps {
  count: number
  dashSize?: number
  gapSize?: number
  /** 静态批（晶胞骨架）只在挂载时写一次；动画批每帧重算顶点与虚线节奏 */
  dynamic?: boolean
  write: (writer: SegmentWriter) => void
}

const COLOR = new THREE.Color()

export default function DashedSegments({
  count,
  dashSize = 0.12,
  gapSize = 0.09,
  dynamic = true,
  write,
}: DashedSegmentsProps) {
  const lineRef = useRef<THREE.LineSegments>(null)

  const { geometry, material } = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 2 * 3), 3))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 2 * 4), 4))
    // three 的虚线着色器读 lineDistance，这里自己算，免得每帧走 computeLineDistances 重新分配数组
    g.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(count * 2), 1))
    return {
      geometry: g,
      material: createDashedLineMaterial({ color: '#ffffff', dashSize, gapSize }),
    }
  }, [count, dashSize, gapSize])

  useEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )

  const flush = () => {
    const lines = lineRef.current
    if (!lines) return
    const position = geometry.getAttribute('position') as THREE.BufferAttribute
    const tint = geometry.getAttribute('color') as THREE.BufferAttribute
    const distance = geometry.getAttribute('lineDistance') as THREE.BufferAttribute

    write({
      set(index, ax, ay, az, bx, by, bz, color, opacity) {
        const visible = opacity >= MIN_VISIBLE_OPACITY
        const p = index * 6
        const c = index * 8
        // 不可见时两端重合：零长度线段不产生像素，dashSize 也不会剩下一截孤点
        position.array[p] = visible ? ax : bx
        position.array[p + 1] = visible ? ay : by
        position.array[p + 2] = visible ? az : bz
        position.array[p + 3] = bx
        position.array[p + 4] = by
        position.array[p + 5] = bz

        COLOR.set(color)
        for (let v = 0; v < 2; v += 1) {
          tint.array[c + v * 4] = COLOR.r
          tint.array[c + v * 4 + 1] = COLOR.g
          tint.array[c + v * 4 + 2] = COLOR.b
          tint.array[c + v * 4 + 3] = visible ? opacity : 0
        }

        distance.array[index * 2] = 0
        distance.array[index * 2 + 1] = visible ? Math.hypot(bx - ax, by - ay, bz - az) : 0
      },
    })

    position.needsUpdate = true
    tint.needsUpdate = true
    distance.needsUpdate = true
    lines.frustumCulled = false
  }

  useLayoutEffect(flush, [geometry, write])
  useFrame(() => {
    if (dynamic) flush()
  })

  return <lineSegments ref={lineRef} args={[geometry, material]} />
}
