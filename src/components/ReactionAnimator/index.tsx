import { useEffect, useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import gsap from 'gsap'
import {
  PHASE_EASES,
  PHASE_STOPS,
  buildTracks,
  type AggregateTrack,
  type AtomTrack,
  type BondTrack,
  type SceneView,
} from '@/animation/reactionTracks'
import InstanceBatch, { type BatchWriter } from '@/engine/InstanceBatch'
import DashedSegments, { type SegmentWriter } from '@/engine/DashedSegments'
import AggregateEffect, { type AggregateProxy } from '@/engine/aggregate'
import LatticeBuilder from '@/engine/LatticeBuilder'
import { LATTICE_PRESETS, type LatticeSpec } from '@/engine/lattice'
import { elementName, elementTitle, isMetalElement } from '@/engine/elements'
import { registerPickables, type PickableAtom } from '@/engine/picking'
import { highlightedKeysOf, usePickingStore } from '@/store/usePickingStore'
import { PROGRESS_MAX, useReactionStore } from '@/store/useReactionStore'
import type { ReactionData } from '@/types/reaction'

/**
 * ChemViz · 反应动画器（方案 4.3 模块 2 ReactionAnimator）
 * ------------------------------------------------------------
 * 数据流（方案 4.4）：ControlPanel 写 progress → useReactionStore → 本组件读 → GSAP Timeline 插值
 * → 逐原子球 / 逐化学键棍的世界坐标与不透明度（命令式写实例矩阵，不走 React 重渲染）。
 *
 * 时间轴以「进度 0~1」为唯一单位，PHASE_STOPS 把方案六步流程铺在进度轴上：
 *   0-20% 反应物靠近 → 20-35% 旧键拉伸 → 35-50% 旧键断裂、原子飞散
 *   50-70% 原子重组 → 70-80% 新键形成 → 80-100% 生成物分离
 * 全部 tween 用 fromTo 显式声明起点，因此进度条来回拖拽时同一进度必然得到同一反应姿态；
 * 水溶液自由离子在这套姿态上叠加持续热运动，避免电离终态看起来像反应卡死。
 *
 * 渲染分成四批：非金属原子、金属单质原子、实心键（每根两个半棍实例）、虚线键（每根两个线段），
 * 再加若干聚合特效层，一次播放头的写入只提交这么多次 draw call。
 *
 * 化学键用「对称两半」模型：半长 = 键长/2 × 合拢度 g。断键看到的是从中段撕开并淡出，
 * 成键看到的是从两端长到中间合拢；实心棍与虚线段共用同一条 g 时间轴。
 *
 * 播放头只写 timeline.progress，不调用 reverse()：倒拖就是同一批 tween 取更小的进度，
 * 反应姿态完全由 progress 反解，不依赖上一帧；自由离子的热运动则独立于播放头持续运行。
 *
 * 逐帧顺序有讲究：本组件的 useFrame 用 -1 优先级注册，永远排在各批渲染（优先级 0）之前，
 * 于是这一帧写进 GPU 的矩阵就是这一帧的播放头，不会出现拖进度条慢一帧的错觉。
 */

/** 指数平滑系数：把 Store 每 50ms 一跳的台阶变成连续位移，拖拽进度条时又能立刻跟手 */
const FOLLOW_RATE = 14
/** 阶段个数 = 关键帧个数 - 1 */
const PHASE_COUNT = PHASE_STOPS.length - 1
/** 悬停 / 点选中的原子与键换成这个颜色，比调 emissive 便宜，也不用给每个实例一份材质 */
const HIGHLIGHT_COLOR = '#67e8f9'
/** 被拾中的原子稍微胀一点，高亮才不只是「换个色」 */
const PICK_EXPAND = 1.16

/** GSAP 补间的目标对象：原子带世界坐标与不透明度，键带不透明度与合拢度 */
type AtomProxy = { x: number; y: number; z: number; o: number }
type BondProxy = { o: number; g: number }

interface AtomNode {
  track: AtomTrack
  proxy: AtomProxy
  pickable: PickableAtom
  /** 金属单质的球用金属质感材质，所以分成两批 */
  metallic: boolean
}

interface BondNode {
  track: BondTrack
  proxy: BondProxy
}

interface AggregateNode {
  track: AggregateTrack
  proxy: AggregateProxy
}

type LatticeSide = 'reactant' | 'product'

interface ReactionLatticeBlock {
  key: string
  spec: LatticeSpec
  cells: [number, number, number]
  span: number
  track: AtomTrack
  side: LatticeSide
}

type AtomLookup = Map<string, AtomNode>

const stopKeys = (track: AtomTrack): AtomProxy[] =>
  track.spots.map((p, i) => ({ x: p.x, y: p.y, z: p.z, o: track.opacity[i] ?? 1 }))

const signed = (v: number) => `${v > 0 ? '+' : ''}${v}`
const valenceText = (v?: number) => (v === undefined ? '' : v > 0 ? `+${v}` : `${v}`)

/** 卡片次行：所属物质 + 氧化数 + 电荷，数据没写就不编 */
function detailOf(track: AtomTrack) {
  return [
    track.speciesFormula ? `属于 ${track.speciesFormula}` : '',
    track.oxidation !== undefined ? `氧化数 ${signed(track.oxidation)}` : '',
    track.charge ? `带 ${signed(track.charge)} 电荷` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** 在 time = PHASE_STOPS[i] 处插入一段 fromTo，终点值来自第 i+1 个关键帧 */
function addPhase(
  tl: gsap.core.Timeline,
  target: object,
  keys: Record<string, number>[],
  i: number,
) {
  tl.fromTo(
    target,
    keys[i],
    {
      ...keys[i + 1],
      duration: PHASE_STOPS[i + 1] - PHASE_STOPS[i],
      ease: PHASE_EASES[i],
      overwrite: 'auto',
      // fromTo 默认 immediateRender，最后创建的那段会把它的起点值盖到 proxy 上；
      // 而进度 0 时 paused timeline 本来就在 0，progress(0) 不触发渲染，首帧就会停在 80% 姿态。
      immediateRender: false,
    },
    PHASE_STOPS[i],
  )
}

function buildTimeline(atoms: AtomNode[], bonds: BondNode[], aggregates: AggregateNode[]) {
  const tl = gsap.timeline({ paused: true })
  for (const node of atoms) {
    const keys = stopKeys(node.track)
    for (let i = 0; i < PHASE_COUNT; i += 1) addPhase(tl, node.proxy, keys, i)
  }
  for (const node of bonds) {
    const keys = node.track.opacity.map((o, i) => ({ o, g: node.track.grow[i] }))
    for (let i = 0; i < PHASE_COUNT; i += 1) addPhase(tl, node.proxy, keys, i)
  }
  for (const node of aggregates) {
    const keys = node.track.opacity.map((opacity, i) => ({ gather: node.track.gather[i], opacity }))
    for (let i = 0; i < PHASE_COUNT; i += 1) addPhase(tl, node.proxy, keys, i)
  }
  return tl
}

/**
 * 哪些原子算「金属单质」：固体、内部没有任何化学键、元素本身是金属。
 * 只看元素符号会把 Fe₂O₃ 里的 Fe³⁺ 也涂成金属光泽，那已经不是铁块而是离子晶体。
 */
function metallicKeysOf(reaction: ReactionData) {
  const out = new Set<string>()
  for (const list of [reaction.reactants, reaction.products]) {
    for (const s of list) {
      if (s.state !== 's' || s.molecule.bonds.length > 0) continue
      if (!s.molecule.atoms.every((a) => isMetalElement(a.element))) continue
      const tags = s.instances?.length
        ? s.instances.map((inst) => inst.id)
        : Array.from({ length: Math.max(1, s.coefficient) }, (_, i) => `${i}`)
      for (const tag of tags) for (const a of s.molecule.atoms) out.add(`${s.id}:${tag}:${a.id}`)
    }
  }
  return out
}

function thermalSeed(group: string) {
  let hash = 2166136261
  for (let i = 0; i < group.length; i += 1) {
    hash ^= group.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) / 4294967295 * Math.PI * 2
}

function writeThermalOffset(group: string, time: number, out: THREE.Vector3) {
  const seed = thermalSeed(group)
  const amplitude = 0.18
  out.set(
    Math.sin(time * 0.83 + seed) + Math.sin(time * 1.71 + seed * 2.3) * 0.32,
    Math.sin(time * 1.07 + seed * 1.7) + Math.sin(time * 1.93 + seed) * 0.28,
    Math.sin(time * 0.71 + seed * 2.1) + Math.sin(time * 1.37 + seed * 1.3) * 0.3,
  ).multiplyScalar(amplitude)
  return out
}

/** 原子批：整批一次提交，同时把实时位置回写给拾取登记表；高亮在这帧决定，不额外建对象 */
function atomWriter(
  list: AtomNode[],
  latticeTracks: Map<string, LatticeSide>,
  progressRef: MutableRefObject<number>,
  timeRef: MutableRefObject<number>,
) {
  const offsets = new Map<string, THREE.Vector3>()
  return (w: BatchWriter) => {
    const keys = highlightedKeysOf(usePickingStore.getState())
    const progress = progressRef.current
    const time = timeRef.current
    for (let i = 0; i < list.length; i += 1) {
      const { track, proxy, pickable } = list[i]
      const picked = keys.has(track.key)
      const latticeSide = latticeTracks.get(track.key)
      const reveal = latticeSide === 'reactant'
        ? THREE.MathUtils.smoothstep(progress, 0.35, 0.5)
        : latticeSide === 'product'
          ? 1 - THREE.MathUtils.smoothstep(progress, 0.8, 1)
          : 1
      const opacity = proxy.o * reveal
      let offset: THREE.Vector3 | undefined
      if (track.thermal && opacity > 0.02) {
        offset = offsets.get(track.thermal.group)
        if (!offset) {
          offset = new THREE.Vector3()
          offsets.set(track.thermal.group, offset)
        }
        writeThermalOffset(track.thermal.group, time, offset)
      }
      const x = proxy.x + (offset?.x ?? 0)
      const y = proxy.y + (offset?.y ?? 0)
      const z = proxy.z + (offset?.z ?? 0)
      w.sphere(i, x, y, z, track.radius * (picked ? PICK_EXPAND : 1), opacity)
      w.tint(i, picked ? HIGHLIGHT_COLOR : track.color)
      pickable.position.set(x, y, z)
      pickable.radius = track.radius
      // 淡出途中的球不该还能被拾到，否则卡片会指向一颗看不见的原子
      pickable.visible = opacity > 0.35
    }
  }
}

function writeSpotAt(spots: THREE.Vector3[], progress: number, out: THREE.Vector3) {
  let i = 0
  while (i < PHASE_STOPS.length - 2 && progress > PHASE_STOPS[i + 1]) i += 1
  const span = PHASE_STOPS[i + 1] - PHASE_STOPS[i]
  const t = THREE.MathUtils.clamp((progress - PHASE_STOPS[i]) / span, 0, 1)
  out.copy(spots[i]).lerp(spots[i + 1], t)
}

function ReactionLatticeBlock({
  block,
  progressRef,
}: {
  block: ReactionLatticeBlock
  progressRef: MutableRefObject<number>
}) {
  const positionRef = useRef(new THREE.Vector3(...block.track.spots[0].toArray()))
  const opacityRef = useRef(block.side === 'reactant' ? 1 : 0)
  useFrame(() => {
    const progress = progressRef.current
    writeSpotAt(block.track.spots, progress, positionRef.current)
    opacityRef.current = block.side === 'reactant'
      ? 1 - THREE.MathUtils.smoothstep(progress, 0.35, 0.5)
      : THREE.MathUtils.smoothstep(progress, 0.8, 1)
  }, -0.5)
  return (
    <LatticeBuilder
      spec={block.spec}
      cells={block.cells}
      span={block.span}
      assemble={1}
      animateAssemble={false}
      positionRef={positionRef}
      opacityRef={opacityRef}
      keyPrefix={`reaction-lattice:${block.key}`}
    />
  )
}

/** 一根键的两端与半长：实心棍与虚线段用同一段算式，只是写进不同的批 */
function bondSpan(node: BondNode, atomByKey: AtomLookup) {
  const from = atomByKey.get(node.track.from)
  const to = atomByKey.get(node.track.to)
  const opacity = from && to ? node.proxy.o * Math.min(from.proxy.o, to.proxy.o) : 0
  const fx = from?.proxy.x ?? 0
  const fy = from?.proxy.y ?? 0
  const fz = from?.proxy.z ?? 0
  const tx = to?.proxy.x ?? fx
  const ty = to?.proxy.y ?? fy
  const tz = to?.proxy.z ?? fz
  return { fx, fy, fz, tx, ty, tz, opacity, k: 0.5 * node.proxy.g }
}

function bondColor(node: BondNode, keys: Set<string>) {
  return keys.has(node.track.from) || keys.has(node.track.to) ? HIGHLIGHT_COLOR : node.track.color
}

/** 实心键批：side=0 从起点长到中点，side=1 从终点长回中点，g=1 时正好接成整根 */
function solidBondWriter(list: BondNode[], atomByKey: AtomLookup) {
  return (w: BatchWriter) => {
    const keys = highlightedKeysOf(usePickingStore.getState())
    for (let i = 0; i < list.length; i += 1) {
      const node = list[i]
      const { fx, fy, fz, tx, ty, tz, opacity, k } = bondSpan(node, atomByKey)
      const dx = tx - fx
      const dy = ty - fy
      const dz = tz - fz
      const color = bondColor(node, keys)
      w.bar(i * 2, fx, fy, fz, fx + dx * k, fy + dy * k, fz + dz * k, node.track.radius, opacity)
      w.bar(i * 2 + 1, tx, ty, tz, tx - dx * k, ty - dy * k, tz - dz * k, node.track.radius, opacity)
      w.tint(i * 2, color)
      w.tint(i * 2 + 1, color)
    }
  }
}

/** 虚线键批：合拢度直接作用在线段长度上，断键看到的就是虚线从中段断开 */
function dashedBondWriter(list: BondNode[], atomByKey: AtomLookup) {
  return (w: SegmentWriter) => {
    const keys = highlightedKeysOf(usePickingStore.getState())
    for (let i = 0; i < list.length; i += 1) {
      const node = list[i]
      const { fx, fy, fz, tx, ty, tz, opacity, k } = bondSpan(node, atomByKey)
      const color = bondColor(node, keys)
      w.set(i * 2, fx, fy, fz, fx + (tx - fx) * k, fy + (ty - fy) * k, fz + (tz - fz) * k, color, opacity)
      w.set(i * 2 + 1, tx, ty, tz, tx + (fx - tx) * k, ty + (fy - ty) * k, tz + (fz - tz) * k, color, opacity)
    }
  }
}

function spectatorPosition(node: AtomNode, time: number, out: THREE.Vector3, offset: THREE.Vector3) {
  out.set(node.proxy.x, node.proxy.y, node.proxy.z)
  if (node.track.thermal) {
    writeThermalOffset(node.track.thermal.group, time, offset)
    out.add(offset)
  }
  return out
}

function SpectatorHydrationLayer({ nodes, timeRef }: { nodes: AtomNode[]; timeRef: MutableRefObject<number> }) {
  const mesh = useRef<THREE.InstancedMesh | null>(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const position = useMemo(() => new THREE.Vector3(), [])
  const offset = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    if (!mesh.current) return
    nodes.forEach((node, index) => {
      spectatorPosition(node, timeRef.current, position, offset)
      dummy.position.copy(position)
      dummy.scale.setScalar(node.track.radius * 1.9)
      dummy.updateMatrix()
      mesh.current?.setMatrixAt(index, dummy.matrix)
    })
    mesh.current.instanceMatrix.needsUpdate = true
  })
  if (nodes.length === 0) return null
  return (
    <>
      <instancedMesh
        ref={(el) => {
          mesh.current = el
          if (el) {
            el.frustumCulled = false
            el.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
          }
        }}
        args={[undefined, undefined, nodes.length]}
        renderOrder={1}
      >
        <sphereGeometry args={[1, 24, 16]} />
        <meshBasicMaterial
          color="#38bdf8"
          transparent
          opacity={0.085}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </instancedMesh>
    </>
  )
}

export default function ReactionAnimator({ reaction }: { reaction: ReactionData }) {
  // 取景参数：相机位置在挂载时取一次（此后用户缩放不应重排布局），画幅比例跟随 Canvas 尺寸
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const { width, height } = useThree((s) => s.size)
  const view: SceneView = useMemo(
    () => ({ cameraZ: camera.position.z, fovDeg: camera.fov, aspect: width / Math.max(1, height) }),
    [camera, width, height],
  )

  const tracks = useMemo(() => buildTracks(reaction, view), [reaction, view])
  const latticeBlocks = useMemo(() => {
    const blocks: ReactionLatticeBlock[] = []
    for (const side of ['reactant', 'product'] as const) {
      const speciesList = side === 'reactant' ? reaction.reactants : reaction.products
      for (const species of speciesList) {
        if (!species.lattice) continue
        const spec = LATTICE_PRESETS[species.lattice.preset]
        if (!spec) continue
        const instances = species.instances?.length
          ? species.instances
          : Array.from({ length: Math.max(1, species.coefficient) }, (_, index) => ({ id: `${index}`, position: species.scenePosition ?? [0, 0, 0] }))
        const usedTracks = new Set<string>()
        for (const instance of instances) {
          let track: AtomTrack | undefined
          if (side === 'reactant') {
            track = tracks.atoms.find((atom) => atom.key.startsWith(`${species.id}:${instance.id}:`))
          } else {
            const target = new THREE.Vector3(...instance.position).multiplyScalar(tracks.layout.scale)
            track = tracks.atoms
              .filter((atom) => !usedTracks.has(atom.key) && atom.speciesFormula === species.molecule.formula)
              .sort((a, b) => a.spots[a.spots.length - 1].distanceToSquared(target) - b.spots[b.spots.length - 1].distanceToSquared(target))[0]
          }
          if (!track) continue
          usedTracks.add(track.key)
          blocks.push({
            key: `${side}:${species.id}:${instance.id}`,
            spec,
            cells: (species.lattice.cells ?? [2, 2, 2]) as [number, number, number],
            span: (species.lattice.span ?? 1) * tracks.layout.scale,
            track,
            side,
          })
        }
      }
    }
    return blocks
  }, [reaction, tracks])
  const latticeTracks = useMemo(
    () => new Map(latticeBlocks.map((block) => [block.track.key, block.side] as const)),
    [latticeBlocks],
  )

  const scene = useMemo(() => {
    const metallicKeys = metallicKeysOf(reaction)
    const atomList: AtomNode[] = tracks.atoms.map((track) => {
      const first = stopKeys(track)[0]
      return {
        track,
        proxy: { ...first },
        metallic: metallicKeys.has(track.key),
        pickable: {
          key: track.key,
          title: `${track.atomLabel || elementTitle(track.element)} · ${track.key.split(':').pop()}`,
          detail: detailOf(track),
          card: {
            symbol: track.element,
            name: elementName(track.element) || track.atomLabel || track.element,
            valence: valenceText(track.oxidation),
          },
          speciesFormula: track.speciesFormula,
          position: new THREE.Vector3(first.x, first.y, first.z),
          radius: track.radius,
          visible: first.o > 0.35,
        },
      }
    })
    const bondList: BondNode[] = tracks.bonds.map((track) => ({
      track,
      proxy: { o: track.opacity[0] ?? 0, g: track.grow[0] ?? 0 },
    }))
    const aggregateList: AggregateNode[] = tracks.aggregates.map((track) => ({
      track,
      proxy: { gather: track.gather[0] ?? 0, opacity: track.opacity[0] ?? 0 },
    }))
    const solids = bondList.filter((node) => !node.track.dashed)
    const dashed = bondList.filter((node) => node.track.dashed)
    return {
      pickables: atomList.map((node) => node.pickable),
      atomByKey: new Map(atomList.map((node) => [node.track.key, node] as const)),
      metals: atomList.filter((node) => node.metallic),
      plain: atomList.filter((node) => !node.metallic),
      solids,
      dashed,
      aggregates: aggregateList,
      timeline: buildTimeline(atomList, bondList, aggregateList),
    }
  }, [tracks, reaction])

  // 平滑后的进度，切换反应时直接落到 Store 当前进度（selectReaction 会归零）
  const smooth = useRef(0)
  const latticeProgress = useRef(0)
  const thermalTime = useRef(0)

  useEffect(() => registerPickables(() => scene.pickables), [scene])

  useEffect(() => {
    smooth.current = useReactionStore.getState().progress / PROGRESS_MAX
    // 换反应时清掉悬停与固定卡片：上一张卡片指向的原子已经不存在了
    usePickingStore.getState().clear()
    return () => {
      scene.timeline.kill()
    }
  }, [scene])

  const writePlainAtoms = useMemo(() => atomWriter(scene.plain, latticeTracks, latticeProgress, thermalTime), [scene, latticeTracks])
  const writeMetalAtoms = useMemo(() => atomWriter(scene.metals, latticeTracks, latticeProgress, thermalTime), [scene, latticeTracks])
  const writeSolidBonds = useMemo(() => solidBondWriter(scene.solids, scene.atomByKey), [scene])
  const writeDashedBonds = useMemo(() => dashedBondWriter(scene.dashed, scene.atomByKey), [scene])
  const spectators = useMemo(() => scene.plain.filter((node) => node.track.spectator), [scene])

  useFrame((_, delta) => {
    const target = useReactionStore.getState().progress / PROGRESS_MAX
    smooth.current += (target - smooth.current) * (1 - Math.exp(-delta * FOLLOW_RATE))
    scene.timeline.progress(Math.min(1, Math.max(0, smooth.current)))
    latticeProgress.current = smooth.current
    thermalTime.current += delta
  }, -1)

  return (
    <>
      <InstanceBatch unit="sphere" surface="atom" count={scene.plain.length} write={writePlainAtoms} />
      <InstanceBatch unit="sphere" surface="metal" count={scene.metals.length} write={writeMetalAtoms} />
      <InstanceBatch
        unit="cylinder"
        surface="bond"
        count={scene.solids.length * 2}
        write={writeSolidBonds}
      />
      <DashedSegments
        count={scene.dashed.length * 2}
        dashSize={0.14}
        gapSize={0.1}
        write={writeDashedBonds}
      />
      <SpectatorHydrationLayer nodes={spectators} timeRef={thermalTime} />

      {latticeBlocks.map((block) => (
        <ReactionLatticeBlock key={block.key} block={block} progressRef={latticeProgress} />
      ))}

      {scene.aggregates.map((node) => (
        <AggregateEffect key={node.track.key} track={node.track} proxy={node.proxy} />
      ))}
    </>
  )
}
