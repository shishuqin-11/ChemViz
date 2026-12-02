import { useEffect, useMemo } from 'react'
import { to } from '@/animation/tween'
import { create } from 'zustand'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { useSearchParams } from 'react-router-dom'
import * as THREE from 'three'
import MoleculeBuilder from '@/components/MoleculeBuilder'
import PickingLayer from '@/engine/PickingLayer'
import LatticeBuilder, { latticeMetaOf } from '@/engine/LatticeBuilder'
import AggregateEffect, { type AggregateProxy, type AggregateTrack } from '@/engine/aggregate'
import { LATTICE_PRESETS } from '@/engine/lattice'
import { phenomenonColorOf } from '@/engine/elements'
import { STAGE_BG, stageGlow } from '@/engine/stage'
import StageEnvironment from '@/engine/StageEnvironment'
import { reactionDataOf } from '@/catalog/reactionCatalog'
import waterJson from '@/data/water.json'
import type { MoleculeData } from '@/types/molecule'

/**
 * ChemViz · V2 引擎试验台（/engine）
 * ------------------------------------------------------------
 * 这里不接新教学内容，只把重构后的底层能力单独摆出来：
 *   分子  → InstancedMesh 原子批 + 实线棍 + 虚线键（离子键 / 配位键）
 *   晶格  → 重复原子成批 + LineSegments 虚线晶胞骨架（配位数与晶胞内容数直接读数）
 *   聚态  → 内置补间驱动的液滴 / 沉淀 / 气泡，无物理引擎
 * 三种模式共用同一张名称卡片（PickCard 读 usePickingStore），但悬停有两条通道：
 * 分子页由 InstancedMesh 的实例事件报命中，晶格 / 聚态页由 PickingLayer 的射线求交报命中——
 * 一个页面只挂一条，鼠标落在哪颗原子上就高亮哪颗、点击才固定卡片。
 *
 * 离散选项一律同步到 URL query：验证脚本用 navigate 就能定帧取证据，
 * 不依赖鼠标点击时序，也不会出现「截图里是 A 模式、结论写的是 B 模式」。
 */

const water = waterJson as unknown as MoleculeData

/**
 * 试验台专用的验证夹具，不进内容库：教材里讲配位键就用 NH₄⁺（N 出孤对、H⁺ 出空轨道），
 * 四条 N—H 键长都是 1.012 Å、正四面体，形成后与普通共价键没有区别——
 * 所以这个样本天生就是拿来检验「配位键走虚线、共价键走实线，但几何上不许露出差别」。
 */
const T = 0.5843 // 1.012 Å / √3，正四面体四个顶点的分量
const NH4_FIXTURE: MoleculeData = {
  schemaVersion: 2,
  id: 'nh4-lab',
  name: '铵根离子',
  formula: 'NH4+',
  units: 'angstrom',
  netCharge: 1,
  atomDefaults: { radius: 0.35 },
  bondDefaults: { radius: 0.09 },
  atoms: [
    { id: 'N1', element: 'N', label: '氮', position: [0, 0, 0], radius: 0.4, oxidationState: -3 },
    { id: 'H1', element: 'H', label: '氢', position: [T, T, T], radius: 0.28, oxidationState: +1 },
    { id: 'H2', element: 'H', label: '氢', position: [T, -T, -T], radius: 0.28, oxidationState: +1 },
    { id: 'H3', element: 'H', label: '氢', position: [-T, T, -T], radius: 0.28, oxidationState: +1 },
    { id: 'H4', element: 'H', label: '氢', position: [-T, -T, T], radius: 0.28, oxidationState: +1 },
  ],
  bonds: [
    { id: 'N1-H1', atoms: ['N1', 'H1'], order: 1, length: 1.012, type: 'covalent', style: 'solid' },
    { id: 'N1-H2', atoms: ['N1', 'H2'], order: 1, length: 1.012, type: 'covalent', style: 'solid' },
    { id: 'N1-H3', atoms: ['N1', 'H3'], order: 1, length: 1.012, type: 'covalent', style: 'solid' },
    { id: 'N1-H4', atoms: ['N1', 'H4'], order: 1, length: 1.012, type: 'coordinate', style: 'dashed' },
  ],
}

type LabMode = 'molecule' | 'lattice' | 'aggregate'
type MoleculeFixture = 'water' | 'cuoh2' | 'fe2o3' | 'nh4'
type LatticeKey = keyof typeof LATTICE_PRESETS

const MODE_LABEL: Record<LabMode, string> = {
  molecule: '分子 · 实例化与虚线键',
  lattice: '晶格 · 超胞与骨架',
  aggregate: '聚态 · 液滴 / 沉淀 / 气泡',
}

/** 导出给验收脚本：夹具的键数 / 原子数由这张表本身回答，脚本里不抄第二份数字 */
export const FIXTURES: Record<MoleculeFixture, { title: string; data: () => MoleculeData | null; note: string }> = {
  water: {
    title: 'H2O · 两个共价键',
    data: () => water,
    note: '共价键走实心圆柱棍：一根键拆成对称两半，从原子端长到中点接上。',
  },
  cuoh2: {
    title: 'Cu(OH)2 · 离子键 + 共价键同框',
    data: () =>
      reactionDataOf('cuso4-naoh')?.products.find((s) => s.id === 'cu-oh2')?.molecule ?? null,
    note: 'Cu–O 是离子键（虚线），O–H 是共价键（实线），两种线型在同一批里各自走自己的通道。',
  },
  fe2o3: {
    title: 'Fe2O3 · 六个离子键',
    data: () =>
      reactionDataOf('al-fe2o3-thermite')?.reactants.find((s) => s.id === 'fe2o3')?.molecule ?? null,
    note: '活泼金属与非金属之间判为离子键，全部画虚线，用来验证「线型跟键型走」不是只对一个样本成立。',
  },
  nh4: {
    title: 'NH4+ · 配位键（N←H）',
    data: () => NH4_FIXTURE,
    note: '三条 N—H 共价键走实心棍，第四条 N←H 配位键走虚线：正四面体几何、键长 1.012 Å。',
  },
}

/** 超胞规格写成常量表：行内字面量每次渲染都是新数组，会让 LatticeBuilder 的 useMemo 白白重建整批格位 */
const CELL_PRESETS: Record<string, [number, number, number]> = {
  '1': [1, 1, 1],
  '2': [2, 2, 2],
  '3': [3, 3, 3],
  '4': [4, 4, 4],
  '6': [6, 6, 6],
  '8': [8, 8, 8],
}

/**
 * cells 也接受任意整数（1~16）：验收脚本要拿递增实例数量出「大晶胞卡不卡」的数字，
 * 而教学上真正会摆的只有前面几档，把 12、16 塞进选项条是给老师添乱。
 */
const cellsOf = (key: string): [number, number, number] => {
  const preset = CELL_PRESETS[key]
  if (preset) return preset
  const n = Math.round(Number(key))
  if (!Number.isFinite(n)) return CELL_PRESETS['2']
  const c = Math.min(16, Math.max(1, n))
  return [c, c, c]
}

/** 一个晶胞边长画成 3 个场景单位，与 LatticeBuilder 的缺省值一致 */
const LATTICE_SPAN = 3
/** 自转速度：12°/s 一圈 30 秒，够看清最密堆积方向，又不至于糊成一片 */
const LATTICE_SPIN_DEG_PER_SEC = 12

/**
 * 聚合演示用的三条轨道。anchor 是各形态的作用中心，count 与真实反应里该物种的原子数同量级，
 * 讲的是「同一批微粒聚成宏观形态」，不是凭空撒一把粒子。
 * 颜色不写十六进制：演示也走全局现象色表，气泡/液滴是教材的「无色」，沉淀按最常见的「白色絮状」。
 * 导出给验收脚本：三条轨道的 kind / count / radius / anchor 由这张表本身回答，脚本里不抄第二份数字。
 */
export const AGGREGATE_TRACKS: AggregateTrack[] = [
  {
    key: 'demo:gas',
    kind: 'gas',
    anchor: new THREE.Vector3(-4.6, -1.2, 0),
    color: phenomenonColorOf('无色'),
    count: 28,
    radius: 1.15,
  },
  {
    key: 'demo:liquid',
    kind: 'liquid',
    name: '水',
    anchor: new THREE.Vector3(0, 0.2, 0),
    color: phenomenonColorOf('无色'),
    count: 34,
    radius: 1.35,
  },
  {
    key: 'demo:precipitate',
    kind: 'precipitate',
    anchor: new THREE.Vector3(4.6, -0.4, 0),
    color: phenomenonColorOf('白色'),
    count: 40,
    radius: 1.25,
  },
]

const AGGREGATE_CAPTIONS: Record<AggregateTrack['kind'], string> = {
  gas: '气泡：绕竖直轴旋着上浮 + 边升边胀 + 顶部淡出',
  liquid: '液滴：小液滴汇聚进低透明度水壳，水壳包住分子群并轻微呼吸',
  precipitate: '沉淀：同色半透明罩 + 粒子加速落到罩底堆成絮状 + 底部承影圆盘',
}

/**
 * 渲染统计走独立 store，而不是页面 state：
 * 逐帧写 React 状态会把整棵 Canvas 子树拖进重渲染，测到的帧率就成了自己干扰自己的结果。
 * census 是场景清单（实例批 / 线段的真实材质与属性）+ 已编译着色器清单，验收判据直接读它，
 * 不去够 R3F 的内部句柄——「源码里写了 InstancedMesh / onBeforeCompile」不等于
 * 「场景里真在按批渲染、补丁真进了 GPU 程序」。
 */
interface SceneEntry {
  /** 'instanced:<几何>:<材质>' / 'line:<材质>' / 'mesh:<几何>:<材质>' */
  tag: string
  count?: number
  visible: boolean
  transparent?: boolean
  /** 材质自己声明的程序缓存键：逐实例不透明度补丁靠它让全场景共用一份编译结果 */
  cacheKey?: string
  /** 几何上是否挂了 aOpacity 实例属性 */
  opacityAttribute?: boolean
  transmission?: number
  /** 折射率：DROPLET 写的是水的 1.33，读出来才知道那颗球真的按水珠在折 */
  ior?: number
  lineWidth?: number
  dashSize?: number
  gapSize?: number
  vertexColors?: boolean
  /** LineDashedMaterial 需要的 lineDistance 属性有没有 */
  lineDistance?: boolean
  colorItemSize?: number
  /** 几何顶点数：线段批就是 2×段数，用它反证「骨架真的按数据建出来了」 */
  vertices?: number
}

/** 交给 GPU 的程序清单：条数与复用次数，证明「一批共用一份程序」而不是每原子一份 */
interface ProgramEntry {
  cacheKey: string
  usedTimes: number
}

interface PerfSample {
  calls: number
  triangles: number
  instances: number
  fps: number
  pixelRatio: number
  drawingBuffer: [number, number]
  client: [number, number]
  scene: SceneEntry[]
  programs: ProgramEntry[]
  census: string
}

const EMPTY_SAMPLE: PerfSample = {
  calls: 0,
  triangles: 0,
  instances: 0,
  fps: 0,
  pixelRatio: 0,
  drawingBuffer: [0, 0],
  client: [0, 0],
  scene: [],
  programs: [],
  census: '{"scene":[],"programs":[]}',
}

const usePerfStore = create<PerfSample>(() => EMPTY_SAMPLE)

/**
 * 采样间隔按「帧」而不是「毫秒」：headless 用软件光栅，满 DPR 一帧要 150ms+，
 * 按秒计的节流会让读数迟迟不动；10 帧在真机是 0.16s，在软件光栅下也只要 1.5s。
 */
const SAMPLE_FRAMES = 10

/** three 的 Object3D 基类没有这些标记位，遍历时要按实际子类读，就得自己声明这层可选字段 */
type Renderable = THREE.Object3D & {
  isMesh?: boolean
  isLineSegments?: boolean
  isInstancedMesh?: boolean
  count?: number
  geometry?: THREE.BufferGeometry
  material?: THREE.Material | THREE.Material[]
}

const geometryTag = (obj: THREE.Object3D) => {
  const o = obj as Renderable
  const geometry = o.geometry
  const material = o.material
  const single = Array.isArray(material) ? material[0] : material
  const kind = o.isInstancedMesh ? 'instanced' : o.isLineSegments ? 'line' : 'mesh'
  const entry: SceneEntry = {
    tag: `${kind}:${geometry?.type ?? 'none'}:${single?.type ?? 'none'}`,
    visible: o.visible,
    count: o.isInstancedMesh ? o.count : undefined,
  }
  if (single) {
    entry.transparent = single.transparent
    entry.cacheKey = (single.customProgramCacheKey?.() ?? '').slice(0, 48)
    entry.transmission = (single as THREE.MeshPhysicalMaterial).transmission ?? 0
    entry.ior = (single as THREE.MeshPhysicalMaterial).ior
    entry.dashSize = (single as THREE.LineDashedMaterial).dashSize
    entry.gapSize = (single as THREE.LineDashedMaterial).gapSize
    entry.vertexColors = single.vertexColors
    entry.lineWidth = (single as THREE.LineBasicMaterial).linewidth
  }
  if (geometry) {
    entry.opacityAttribute = !!geometry.getAttribute('aOpacity')
    entry.lineDistance = !!geometry.getAttribute('lineDistance')
    entry.colorItemSize = geometry.getAttribute('color')?.itemSize
    entry.vertices = geometry.getAttribute('position')?.count
  }
  return entry
}

function PerfProbe() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const acc = useMemo(() => ({ frames: 0, seconds: 0 }), [])

  useFrame((_, delta) => {
    acc.frames += 1
    acc.seconds += delta
    if (acc.frames < SAMPLE_FRAMES) return
    const entries: SceneEntry[] = []
    let instances = 0
    scene.traverse((obj) => {
      const o = obj as Renderable
      if (!o.isMesh && !o.isLineSegments) return
      entries.push(geometryTag(obj))
      if (o.isInstancedMesh) instances += o.count ?? 0
    })
    const canvas = gl.domElement
    const programs: ProgramEntry[] = (gl.info.programs ?? []).map((p) => ({
      // three 0.181 不在 program 上留最终 GLSL 源码（fragmentShader 只是个短占位），
      // 所以这里只报「场景一共编译了几份程序、每份被用了多少次」：逐实例补丁的源码级证据
      // 由验收脚本直接调用 materials.ts 的 onBeforeCompile 拿，效果级证据由像素比对拿。
      cacheKey: String(p.cacheKey).split(',')[0],
      usedTimes: p.usedTimes,
    }))
    usePerfStore.setState({
      calls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      instances,
      fps: Math.round(acc.frames / Math.max(1e-3, acc.seconds)),
      pixelRatio: gl.getPixelRatio(),
      drawingBuffer: [canvas.width, canvas.height],
      client: [canvas.clientWidth, canvas.clientHeight],
      scene: entries,
      programs,
      census: JSON.stringify({ scene: entries, programs }),
    })
    acc.frames = 0
    acc.seconds = 0
  })
  return null
}

/** 聚态进度：补间只写每个 proxy 的两个标量，粒子位置是它们的纯函数，来回拖都落在同一帧 */
function useAggregateProxies(gather: number, opacity: number) {
  const proxies = useMemo<AggregateProxy[]>(
    () => AGGREGATE_TRACKS.map(() => ({ gather: 0, opacity: 0 })),
    [],
  )
  useEffect(() => {
    const tweens = proxies.map((p) =>
      to(p, { gather, opacity, duration: 0.6, ease: 'power2.inOut', overwrite: 'auto' }),
    )
    return () => tweens.forEach((t) => t.kill())
  }, [gather, opacity, proxies])
  return proxies
}

function LatticeReadout({ preset, cells }: { preset: LatticeKey; cells: [number, number, number] }) {
  const spec = LATTICE_PRESETS[preset]
  const meta = useMemo(() => latticeMetaOf(spec, cells, LATTICE_SPAN), [spec, cells])
  const consistent = Math.abs(meta.perCell - meta.perCellDerived) < 1e-6
  return (
    <div className="space-y-1 font-mono text-[11px] leading-relaxed text-slate-400">
      <p>
        晶胞常数 <span className="text-slate-200">a = {meta.aPm} pm</span> · 配位数{' '}
        <span data-chem="lattice-coordination" className="text-cyan-300">
          {meta.coordination}
        </span>
      </p>
      <p>
        教材晶胞内容数{' '}
        <span data-chem="lattice-percell" className="text-cyan-300">
          {meta.perCell}
        </span>{' '}
        · 格位反算{' '}
        <span data-chem="lattice-percell-derived" className="text-cyan-300">
          {meta.perCellDerived}
        </span>
      </p>
      <p data-chem="lattice-check" className={consistent ? 'text-emerald-300' : 'text-rose-400'}>
        {consistent ? '格位表与教材结论一致' : '格位表与教材结论不符，检查 SITE_PLAN'}
      </p>
      <p>{meta.relation}</p>
      <p className="text-slate-500">{spec.note}</p>
    </div>
  )
}

function PerfReadout() {
  const sample = usePerfStore()
  const tally = useMemo(() => {
    const map = new Map<string, number>()
    for (const e of sample.scene) {
      const suffix = e.count !== undefined ? ` ×${e.count}` : ''
      map.set(e.tag + suffix, (map.get(e.tag + suffix) ?? 0) + 1)
    }
    return [...map.entries()]
  }, [sample.scene])

  return (
    <div className="space-y-2">
      {/* 验收脚本读这一份：场景清单必须来自渲染中的对象本身，而不是源码里写了什么 */}
      <div data-chem="scene-census" hidden>
        {sample.census}
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-slate-400">
        <span>
          draw call <b data-chem="perf-calls" className="text-cyan-300">{sample.calls}</b>
        </span>
        <span>
          实例数 <b data-chem="perf-instances" className="text-cyan-300">{sample.instances}</b>
        </span>
        <span>
          三角面 <b data-chem="perf-triangles" className="text-slate-300">{sample.triangles}</b>
        </span>
        <span>
          fps <b data-chem="perf-fps" className="text-emerald-300">{sample.fps}</b>
        </span>
        <span>
          dpr <b data-chem="perf-dpr" className="text-cyan-300">{sample.pixelRatio}</b>
        </span>
        <span>
          帧缓冲 <b data-chem="perf-buffer">{sample.drawingBuffer.join('×')}</b>
        </span>
        <span>
          CSS 画幅 <b data-chem="perf-client">{sample.client.join('×')}</b>
        </span>
        <span>
          设备像素比 <b data-chem="perf-window-dpr">{Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1}</b>
        </span>
      </div>
      <ul className="space-y-0.5 font-mono text-[10px] leading-snug text-slate-500">
        {tally.map((t) => (
          <li key={t[0]}>{t[0]}</li>
        ))}
      </ul>
    </div>
  )
}

interface SliderProps {
  label: string
  /** 验证脚本读数值用的稳定标识，别用会改字的中文文案 */
  probe: string
  value: number
  onChange: (v: number) => void
  hint?: string
}

function Slider({ label, probe, value, onChange, hint }: SliderProps) {
  return (
    <label className="block space-y-1">
      <span className="flex items-center justify-between font-mono text-[11px] text-slate-400">
        <span>{label}</span>
        <span data-chem={probe} className="text-cyan-300">
          {value.toFixed(2)}
        </span>
      </span>
      <input
        type="range"
        data-chem={`${probe}-input`}
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-cyan-400"
      />
      {hint ? <span className="block text-[10px] leading-snug text-slate-500">{hint}</span> : null}
    </label>
  )
}

function Choice<T extends string>({
  label,
  probe,
  value,
  options,
  onChange,
}: {
  label: string
  probe: string
  value: T
  options: { key: T; text: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div className="space-y-1">
      <p className="font-mono text-[11px] text-slate-500">{label}</p>
      <div className="flex flex-wrap gap-1.5" data-chem={probe}>
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            data-chem={`option-${o.key}`}
            onClick={() => onChange(o.key)}
            className={`rounded-md border px-2 py-1 text-[11px] transition ${
              value === o.key
                ? 'border-cyan-500/70 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-600'
            }`}
          >
            {o.text}
          </button>
        ))}
      </div>
    </div>
  )
}

function LabScene({
  mode,
  fixture,
  preset,
  cells,
  assemble,
  spinning,
  gather,
  aggregatesOn,
}: {
  mode: LabMode
  fixture: MoleculeFixture
  preset: LatticeKey
  cells: [number, number, number]
  assemble: number
  spinning: boolean
  gather: number
  aggregatesOn: boolean
}) {
  const proxies = useAggregateProxies(gather, aggregatesOn ? 1 : 0)
  const molecule = mode === 'molecule' ? FIXTURES[fixture].data() : null

  return (
    <>
      <StageEnvironment />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[6, 9, 6]}
        intensity={1.5}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-normalBias={0.02}
      />
      {/* 侧向补光：金属晶格的镜面反射需要第二个方向才看得出晶面取向 */}
      <directionalLight position={[-5, 2, -4]} intensity={0.45} />

      {mode === 'molecule' && molecule ? (
        <MoleculeBuilder data={molecule} scale={1.6} />
      ) : null}

      {mode === 'lattice' ? (
        <LatticeBuilder
          spec={LATTICE_PRESETS[preset]}
          cells={cells}
          span={LATTICE_SPAN}
          assemble={assemble}
          spinDegPerSec={spinning ? LATTICE_SPIN_DEG_PER_SEC : 0}
        />
      ) : null}

      {mode === 'aggregate'
        ? AGGREGATE_TRACKS.map((track, i) => (
            <AggregateEffect key={track.key} track={track} proxy={proxies[i]} enabled={aggregatesOn} />
          ))
        : null}

      {/* 地面只用来承接投影：纯阴影材质在纸面底色上不会画出地平线 */}
      <mesh receiveShadow position={[0, -4.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[24, 24]} />
        <shadowMaterial transparent opacity={0.2} depthWrite={false} />
      </mesh>

      {/* 拾取层只服务晶格 / 聚态：分子页的悬停由 MoleculeBuilder 的实例事件自己报，两套并存会抢同一颗原子 */}
      {mode === 'molecule' ? null : <PickingLayer />}
      <PerfProbe />
      <OrbitControls enableDamping dampingFactor={0.08} minDistance={4} maxDistance={22} makeDefault />
    </>
  )
}

export default function EngineLabPage() {
  const [params, setParams] = useSearchParams()
  const mode = (params.get('mode') as LabMode) || 'molecule'
  const fixture = (params.get('fixture') as MoleculeFixture) || 'water'
  const presetParam = params.get('preset')
  const preset = (presetParam && presetParam in LATTICE_PRESETS ? presetParam : 'cu-fcc') as LatticeKey
  const cellsKey = params.get('cells') || '2'

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    next.set(key, value)
    setParams(next, { replace: true })
  }

  /**
   * 滑杆与开关也一律走 URL：验收脚本 navigate 一次就落进确定状态，
   * 不用先等 hydration 再点控件，也不会出现「截图是 A、断言写的是 B」。
   */
  const num = (key: string, fallback: number) => {
    const raw = params.get(key)
    // 参数缺失时 Number(null) 是 0，会把「组装进度」悄悄当成 0：必须先分清没给值和给了 0
    if (raw === null || raw === '') return fallback
    const v = Number(raw)
    return Number.isFinite(v) ? v : fallback
  }
  const flag = (key: string, fallback: boolean) => {
    const v = params.get(key)
    return v === null ? fallback : v !== '0'
  }
  const assemble = Math.min(1, Math.max(0, num('assemble', 1)))
  const gather = Math.min(1, Math.max(0, num('gather', 1)))
  const spinning = flag('spin', true)
  const aggregatesOn = flag('fx', true)

  const cells = cellsOf(cellsKey)

  return (
    <div
      data-chem="engine-lab"
      data-chem-mode={mode}
      className="flex h-screen flex-col gap-3 bg-slate-950 p-3 lg:flex-row lg:p-4"
    >
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-800" style={{ background: STAGE_BG }}>
        <div className="pointer-events-none absolute inset-0" style={{ background: stageGlow() }} />
        <Canvas
          shadows
          dpr={[1, Number.POSITIVE_INFINITY]}
          camera={{ position: [0, 1.4, 12], fov: 45 }}
          className="absolute inset-0"
        >
          <color attach="background" args={[STAGE_BG]} />
          <LabScene
            mode={mode}
            fixture={fixture}
            preset={preset}
            cells={cells}
            assemble={assemble}
            spinning={spinning}
            gather={gather}
            aggregatesOn={aggregatesOn}
          />
        </Canvas>

        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-2">
          <p className="font-mono text-[11px] text-slate-300">ChemViz · V2 引擎试验台</p>
          <p className="mt-0.5 font-mono text-[11px] text-cyan-300/80">{MODE_LABEL[mode]}</p>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
          <p className="truncate rounded-full border border-slate-800 bg-slate-900/80 px-4 py-1.5 text-center font-mono text-[11px] text-slate-400">
            {mode === 'aggregate'
              ? AGGREGATE_TRACKS.map((t) => AGGREGATE_CAPTIONS[t.kind]).join(' | ')
              : '拖动旋转 / 滚轮缩放 / 右键平移，鼠标悬停原子看名称卡片'}
          </p>
        </div>
      </div>

      <aside className="flex w-full shrink-0 flex-col gap-4 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/60 p-4 lg:w-80">
        <Choice
          label="能力开关"
          probe="choice-mode"
          value={mode}
          onChange={(v) => setParam('mode', v)}
          options={(Object.keys(MODE_LABEL) as LabMode[]).map((k) => ({ key: k, text: MODE_LABEL[k] }))}
        />

        {mode === 'molecule' ? (
          <>
            <Choice
              label="分子样本"
              probe="choice-fixture"
              value={fixture}
              onChange={(v) => setParam('fixture', v)}
              options={(Object.keys(FIXTURES) as MoleculeFixture[]).map((k) => ({
                key: k,
                text: FIXTURES[k].title,
              }))}
            />
            <p className="text-[11px] leading-relaxed text-slate-500">{FIXTURES[fixture].note}</p>
          </>
        ) : null}

        {mode === 'lattice' ? (
          <>
            <Choice
              label="晶格类型"
              probe="choice-preset"
              value={preset}
              onChange={(v) => setParam('preset', v)}
              options={Object.keys(LATTICE_PRESETS).map((k) => {
                const s = LATTICE_PRESETS[k as LatticeKey]
                return { key: k as LatticeKey, text: `${s.formula} · ${s.title.split(' · ')[1]}` }
              })}
            />
            <Choice
              label="超胞"
              probe="choice-cells"
              value={cellsKey}
              onChange={(v) => setParam('cells', v)}
              options={Object.keys(CELL_PRESETS).map((k) => ({ key: k, text: `${k}×${k}×${k}` }))}
            />
            <Slider
              label="组装进度"
              probe="slider-assemble"
              value={assemble}
              onChange={(v) => setParam('assemble', String(v))}
              hint="0 = 散成球壳，1 = 回到严格格位；补间只写这一个标量。"
            />
            <label className="flex items-center gap-2 text-[11px] text-slate-400">
              <input
                type="checkbox"
                data-chem="toggle-spin"
                checked={spinning}
                onChange={(e) => setParam('spin', e.target.checked ? '1' : '0')}
                className="accent-cyan-400"
              />
              整团自转 {LATTICE_SPIN_DEG_PER_SEC}°/s
            </label>
            <LatticeReadout preset={preset} cells={cells} />
          </>
        ) : null}

        {mode === 'aggregate' ? (
          <>
            <Slider
              label="聚合进度"
              probe="slider-gather"
              value={gather}
              onChange={(v) => setParam('gather', String(v))}
              hint="拖动可反复来回：位置是进度的确定函数，没有物理积分，倒回去还是同一帧。"
            />
            <label className="flex items-center gap-2 text-[11px] text-slate-400">
              <input
                type="checkbox"
                data-chem="toggle-aggregate"
                checked={aggregatesOn}
                onChange={(e) => setParam('fx', e.target.checked ? '1' : '0')}
                className="accent-cyan-400"
              />
              启用聚合特效（A/B 对照）
            </label>
            <div className="space-y-1 text-[11px] leading-relaxed text-slate-500">
              {AGGREGATE_TRACKS.map((t) => (
                <p key={t.key}>{AGGREGATE_CAPTIONS[t.kind]}</p>
              ))}
              <p>三种形态各用一批 InstancedMesh 粒子，液滴额外一颗折射球、沉淀额外一层半透明罩。</p>
            </div>
          </>
        ) : null}

        <div className="mt-auto space-y-2 border-t border-slate-800 pt-3">
          <PerfReadout />
          <p className="text-[10px] leading-snug text-slate-600">
            每 {SAMPLE_FRAMES} 帧采样一次。实例化后 draw call 与批数同阶，与实例个数无关。
          </p>
        </div>
      </aside>
    </div>
  )
}
