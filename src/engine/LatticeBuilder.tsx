import { useCallback, useEffect, useMemo, type MutableRefObject } from 'react'
import gsap from 'gsap'
import * as THREE from 'three'
import InstanceBatch, { type BatchWriter } from './InstanceBatch'
import DashedSegments, { type SegmentWriter } from './DashedSegments'
import { buildLattice, type LatticeModel, type LatticeSpec } from './lattice'
import { registerPickables, type PickableAtom } from './picking'
import { elementName, elementTitle } from './elements'
import { highlightedKeysOf, usePickingStore } from '@/store/usePickingStore'

/**
 * ChemViz · 晶体晶格渲染器（InstancedMesh + LineSegments）
 * ------------------------------------------------------------
 * 重复原子一律成批：一个 3×3×3 的 NaCl 超胞有 100 多个离子，旧写法就是一百多个 mesh、
 * 一百多次 draw call；这里原子一批画完，晶胞骨架用一批虚线画完，总共两次提交。
 *
 * 组装动画不靠物理：散乱球壳与严格格位是一组静态端点，GSAP 只补间「组装进度 t」和
 * 「整团绕 Y 轴的转角」，位置 = lerp(散, 聚, t) 再统一旋转，所以拖回去还是同一副姿态。
 *
 * 旋转作用在写入坐标上而不是 group 变换上：拾取层要对原子做球面求交，
 * 世界坐标只有在这里算出来，登记给拾取层的才是同一份，不会出现「卡片和球对不上」。
 */

/** 骨架线颜色：棱边中性灰，面对角线用青色强调「最密堆积方向」 */
const EDGE_COLOR = '#5b6b82'
const DIAGONAL_COLOR = '#0284c7'
const HIGHLIGHT_COLOR = '#67e8f9'

export interface LatticeBuilderProps {
  spec: LatticeSpec
  /** 展开几个晶胞，默认 2×2×2：只画一个晶胞看不出「重复单元」这件事 */
  cells?: [number, number, number]
  /** 一个晶胞边长画成多大（场景单位） */
  span?: number
  /** 组装进度 0~1：0 = 散成球壳，1 = 回到严格格位 */
  assemble?: number
  /** 整团自转速度（度/秒），0 = 不自转 */
  spinDegPerSec?: number
  /** 反应链路每帧写入的世界坐标；试验台不传，默认留在原点 */
  positionRef?: MutableRefObject<THREE.Vector3>
  /** 反应链路按进度写入的整体透明度 */
  opacityRef?: MutableRefObject<number>
  /** 多个晶格块同时存在时，保证拾取 key 不碰撞 */
  keyPrefix?: string
  /** 反应链路要求进度可逆，不能另挂一个组装时钟 */
  animateAssemble?: boolean
}

interface LatticeState {
  model: LatticeModel
  /** 目标格位（未旋转的场景坐标） */
  sites: THREE.Vector3[]
  /** 组装前的散乱位：黄金角球壳，确定性的，不带随机数 */
  scattered: THREE.Vector3[]
  /** GSAP 补间的两个量：组装进度与整团转角 */
  proxy: { t: number; angle: number }
  pickables: PickableAtom[]
}

function buildState(spec: LatticeSpec, cells: [number, number, number], span: number, keyPrefix: string): LatticeState {
  const model = buildLattice(spec, cells, span)
  const sites = model.atoms.map((a) => new THREE.Vector3(...a.position))
  const shellRadius = span * Math.max(cells[0], cells[1], cells[2]) * 0.62
  const golden = Math.PI * (3 - Math.sqrt(5))
  const scattered = sites.map((_, i) => {
    const n = sites.length
    const y = n < 2 ? 0 : 1 - (i / (n - 1)) * 2
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const theta = golden * i
    return new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r).multiplyScalar(shellRadius)
  })

  const detailOf = (index: number) => {
    const a = model.atoms[index]
    const charge = a.charge === 0 ? '电中性' : `${a.charge > 0 ? '+' : ''}${a.charge} 电荷`
    return `${a.label} · ${charge} · 格位 ${siteLabel(a.site)}`
  }

  return {
    model,
    sites,
    scattered,
    proxy: { t: 0, angle: 0 },
    pickables: model.atoms.map((a, i) => ({
      key: keyPrefix ? `${keyPrefix}:${a.key}` : a.key,
      title: `${elementTitle(a.element)} · ${a.label}`,
      detail: detailOf(i),
      card: {
        symbol: a.element,
        name: elementName(a.element) || a.label,
        valence: a.charge === 0 ? '0' : a.charge > 0 ? `+${a.charge}` : `${a.charge}`,
      },
      speciesFormula: spec.formula,
      position: new THREE.Vector3(...a.position),
      radius: a.radius,
      visible: true,
    })),
  }
}

function siteLabel(site: LatticeModel['atoms'][number]['site']) {
  return { corner: '顶角（8 格共用）', face: '面心（2 格共用）', body: '体心（独占）', edge: '棱心（4 格共用）' }[site]
}

/** 默认 2×2×2 超胞；写成模块常量而不是行内字面量，否则每次渲染都是新数组，useMemo 会白白重建 */
const DEFAULT_CELLS: [number, number, number] = [2, 2, 2]

export default function LatticeBuilder({
  spec,
  cells = DEFAULT_CELLS,
  span = 3,
  assemble = 1,
  spinDegPerSec = 0,
  positionRef,
  opacityRef,
  keyPrefix = '',
  animateAssemble = true,
}: LatticeBuilderProps) {
  const state = useMemo(() => buildState(spec, cells, span, keyPrefix), [spec, cells, span, keyPrefix])
  const { model, sites, scattered, proxy, pickables } = state

  useEffect(
    () =>
      registerPickables(() => pickables),
    [pickables],
  )

  // 组装进度：GSAP 只补间一个标量，位置由 t 反解，拖回去就是同一条路
  useEffect(() => {
    if (!animateAssemble) {
      proxy.t = THREE.MathUtils.clamp(assemble, 0, 1)
      return
    }
    const tween = gsap.to(proxy, {
      t: THREE.MathUtils.clamp(assemble, 0, 1),
      duration: 0.55,
      ease: 'power2.out',
      overwrite: 'auto',
    })
    return () => {
      tween.kill()
    }
  }, [proxy, assemble, animateAssemble])

  // 整团自转：GSAP 无限重复的角度补间，不是 requestAnimationFrame 手搓
  useEffect(() => {
    if (spinDegPerSec <= 0) return
    const turn = (Math.PI * 2 * spinDegPerSec) / 360
    const tween = gsap.to(proxy, { angle: '+=6.2831853', duration: 6.2831853 / turn, repeat: -1, ease: 'none' })
    return () => {
      tween.kill()
    }
  }, [proxy, spinDegPerSec])

  const segments = useMemo(
    () => [...model.cellEdges.map((e) => ({ edge: e, color: EDGE_COLOR })), ...model.faceDiagonals.map((e) => ({ edge: e, color: DIAGONAL_COLOR }))],
    [model],
  )

  const writeAtoms = useCallback(
    (w: BatchWriter) => {
      const { t, angle } = proxy
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const keys = highlightedKeysOf(usePickingStore.getState())
      const px = positionRef?.current.x ?? 0
      const py = positionRef?.current.y ?? 0
      const pz = positionRef?.current.z ?? 0
      const opacity = opacityRef?.current ?? 1
      for (let i = 0; i < sites.length; i += 1) {
        const site = sites[i]
        const free = scattered[i]
        const x = THREE.MathUtils.lerp(free.x, site.x, t)
        const y = THREE.MathUtils.lerp(free.y, site.y, t)
        const z = THREE.MathUtils.lerp(free.z, site.z, t)
        const rx = x * cos + z * sin
        const rz = -x * sin + z * cos
        const atom = model.atoms[i]
        const picked = keys.has(pickables[i].key)
        w.sphere(i, rx + px, y + py, rz + pz, atom.radius * (picked ? 1.18 : 1), (0.14 + 0.86 * t) * opacity)
        w.tint(i, picked ? HIGHLIGHT_COLOR : atom.color)
        const live = pickables[i]
        live.position.set(rx + px, y + py, rz + pz)
        live.radius = atom.radius
        // 还在散开途中就不该被拾取：那时屏幕上的球并不属于任何格位
        live.visible = t > 0.55 && opacity > 0.05
      }
    },
    [model, pickables, proxy, scattered, sites, positionRef, opacityRef],
  )

  const writeSkeleton = useCallback(
    (w: SegmentWriter) => {
      const { t, angle } = proxy
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const px = positionRef?.current.x ?? 0
      const py = positionRef?.current.y ?? 0
      const pz = positionRef?.current.z ?? 0
      const opacity = opacityRef?.current ?? 1
      // 骨架比原子晚一点显影：先把球摆正，再交代它们属于哪个晶胞
      const alpha = THREE.MathUtils.clamp((t - 0.45) / 0.55, 0, 1) * opacity
      const spin = (p: readonly number[], out: [number, number, number]) => {
        out[0] = p[0] * cos + p[2] * sin
        out[1] = p[1]
        out[2] = -p[0] * sin + p[2] * cos
      }
      const a: [number, number, number] = [0, 0, 0]
      const b: [number, number, number] = [0, 0, 0]
      for (let i = 0; i < segments.length; i += 1) {
        const [from, to] = segments[i].edge
        spin(from, a)
        spin(to, b)
        w.set(i, a[0] + px, a[1] + py, a[2] + pz, b[0] + px, b[1] + py, b[2] + pz, segments[i].color, alpha)
      }
    },
    [proxy, segments, positionRef, opacityRef],
  )

  return (
    <>
      <InstanceBatch
        unit="sphere"
        surface={spec.surface}
        count={model.atoms.length}
        write={writeAtoms}
      />
      <DashedSegments
        count={segments.length}
        dashSize={0.1}
        gapSize={0.08}
        write={writeSkeleton}
      />
    </>
  )
}

/** 晶格讲解数据（配位数、晶胞内容数与反算校验），页面直接读它写文案 */
export const latticeMetaOf = (spec: LatticeSpec, cells: [number, number, number], span = 3) =>
  buildLattice(spec, cells, span).meta
