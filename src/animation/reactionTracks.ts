import * as THREE from 'three'
import type { Aggregation, ReactionData, ReactionSpecies } from '@/types/reaction'
import { BOND_COLOR, atomColorOf, phenomenonColorOf } from '@/engine/elements'

/**
 * ChemViz · 反应动画关键帧（方案 4.3 模块 2 ReactionAnimator 的数据层）
 * ------------------------------------------------------------
 * 把 reaction JSON 的「反应物 / 生成物 + instances 摆放」摊平成逐原子的关键帧轨道：
 * 每个原子在 6 个阶段分界点上各有一个世界坐标，GSAP Timeline 只负责按进度插值。
 * 阶段划分（方案六步流程压缩进用户约定的四段进度带）：
 *   0-20%  反应物靠近 → 20-35% 旧键拉伸 → 35-50% 旧键断裂、原子飞散
 *   50-70% 原子重组   → 70-80% 新键形成 → 80-100% 生成物分离
 *
 * 取景与避让：相机固定在 [0, 1.5, 11]、fov 45，焦点平面上的取景框大小由画幅比例算出
 * （SceneView 由 Canvas 实际尺寸传入）。JSON 里的 scenePosition 是按教学排布写的，
 * 个别反应会超出取景框或让两分子挨得过近，这里先整体等比缩放（保持分子内部几何不变），
 * 再逐阶段挑选不穿透、不出画的系数，因此下面的 approach / stretch / settle 都是自适应的。
 */

/** 分子内部坐标是埃，乘以该系数后才与实例摆放位置处于同一视觉量级 */
export const SCENE_SCALE = 1.25

/** 取景所需的相机参数：画幅比例由 Canvas 实际尺寸给出，不同窗口下取景框大小不同 */
export interface SceneView {
  cameraZ: number
  fovDeg: number
  aspect: number
}

export const DEFAULT_VIEW: SceneView = { cameraZ: 11, fovDeg: 45, aspect: 1.5 }

/** 原子球外缘到画面边缘保留的安全边距 */
const FRAME_PADDING = 0.35
/** 任意两颗原子球表面之间至少留出的间隙（场景单位），负值即互相穿透 */
const MIN_GAP = 0.08
/** 0% 时反应物相对自身质心的额外分离系数，20% 收到 1，形成可见的靠近位移 */
const APPROACH_SPREAD = 1.35
/** 旧键拉伸阶段原子相对自身质心的分离比例上限 */
const STRETCH_SPREAD = 0.18
/** 生成物刚成键时相对质心的收紧系数下限 */
const SETTLE_PULL = 0.7
/** 飞散球壳上相邻自由原子之间希望留出的间距 */
const SHELL_GAP = 0.5

/** 7 个关键帧在进度轴上的位置，与方案六步流程一一对应 */
export const PHASE_STOPS = [0, 0.2, 0.35, 0.5, 0.7, 0.8, 1] as const
export const PHASE_EASES = [
  'power1.inOut', // 反应物靠近
  'power2.out', // 旧键拉伸
  'power2.in', // 旧键断裂，原子飞散
  'power1.inOut', // 原子重组
  'none', // 新键形成：原子已就位，只有键在显影
  'power1.out', // 生成物分离
] as const
export const PHASE_LABELS = [
  '反应物靠近',
  '旧键拉伸',
  '旧键断裂 · 原子飞散',
  '原子重组',
  '新键形成',
  '生成物分离',
] as const

/**
 * 归一化播放头（0-1）落在第几个动画阶段：PHASE_STOPS 相邻两点构成的左开右闭区间。
 * 画布字幕与控制条共用这一个函数，两处才不会各算一套阶段号。
 */
export function phaseIndexOf(t: number) {
  const x = Math.min(1, Math.max(0, t))
  for (let i = PHASE_STOPS.length - 2; i >= 0; i -= 1) {
    if (x > PHASE_STOPS[i]) return i
  }
  return 0
}

export interface AtomTrack {
  /** `${物种id}:${实例id}:${原子id}` */
  key: string
  element: string
  /** 原子展示名（JSON 的 label，缺省由引擎按元素符号补） */
  atomLabel: string
  /** 所属物质的分子式，卡片次行用 */
  speciesFormula: string
  oxidation?: number
  charge?: number
  color: string
  radius: number
  /** 与 PHASE_STOPS 等长的世界坐标 */
  spots: THREE.Vector3[]
  /** 与 PHASE_STOPS 等长的不透明度；元素守恒的数据恒为 1 */
  opacity: number[]
  /** 水溶液中的自由离子：同一多原子离子共享 group，渲染时整体做热运动 */
  thermal?: {
    group: string
  }
  /** 旁观离子：渲染时只补充水合光晕，不参与反应配对，也不叠加常驻文字标签 */
  spectator?: boolean
}

export interface BondTrack {
  key: string
  color: string
  radius: number
  from: string
  to: string
  /**
   * 虚线键：离子键与配位键（判据 I3 要求线型跟键型一致）。
   * 它们不是一根棍，而是一批虚线段，渲染走 LineSegments + LineDashedMaterial，
   * 所以断键 / 成键时的「合拢度」体现在线段长度上，和实心棍同一套时间轴。
   */
  dashed: boolean
  /** 与 PHASE_STOPS 等长的不透明度 */
  opacity: number[]
  /**
   * 与 PHASE_STOPS 等长的「合拢度」：1 = 两半在键的中点接上成整根，0 = 两半各自缩回原子里。
   * 渲染时一根键拆成对称的两半，于是断键看到的是从中间撕开、成键看到的是从两端长到中间合拢，
   * 而不只是一根棍在变淡。
   */
  grow: number[]
}

/**
 * 某个生成物物种在末端聚成什么宏观形态，由 JSON 的 species.aggregation 决定。
 * gather / opacity 与 PHASE_STOPS 等长，因此和原子、化学键共用同一条 GSAP Timeline，
 * 拖进度条倒回去时气泡、液滴、沉淀也会按原路退回去。
 */
export interface AggregateTrack {
  key: string
  kind: Aggregation
  /** 物质名称，保留给调试与外部演示轨道使用 */
  name: string
  /** 该物种生成物团簇的世界坐标中心（含布局缩放） */
  anchor: THREE.Vector3
  color: string
  /** 粒子数：与参与聚合的原子数同量级 */
  count: number
  /** 团簇半径，特效的作用范围按它算 */
  radius: number
  gather: number[]
  opacity: number[]
}

/** 本反应实际采用的布局参数，全部由上面的约束反解出来，便于排查画面问题 */
export interface ReactionLayout {
  /** 把 JSON 原始摆位放进取景框所需的全局等比缩放 */
  scale: number
  /** 反应区中心：反应物质心与生成物质心的中点，也是飞散球壳的球心 */
  zone: THREE.Vector3
  /** 0% 反应物的分离系数（1 表示数据已贴边，只能原地开始） */
  approach: number
  /** 35% 断键拉伸比例 */
  stretch: number
  /** 飞散球壳半径 */
  shellRadius: number
  /** 70-80% 生成物收紧系数（1 表示不再收紧） */
  settle: number
  /** 静态背景旁观离子实例数 */
  spectatorCount: number
  /** 飞散途中的最坏穿透量，0 表示整段路两两都不重叠 */
  flight: number
}

export interface ReactionTracks {
  atoms: AtomTrack[]
  bonds: BondTrack[]
  aggregates: AggregateTrack[]
  layout: ReactionLayout
}

interface MolAtom {
  /** `${物种id}:${实例id}:${原子id}` */
  key: string
  element: string
  /** 展示名与所属物质，拾取卡片用 */
  atomLabel: string
  speciesFormula: string
  oxidation?: number
  charge?: number
  spectator?: boolean
  /** 相对团簇质心的位置（已乘 SCENE_SCALE，未乘布局缩放） */
  local: THREE.Vector3
  color: string
  radius: number
}

interface Mol {
  /** 团簇质心（scenePosition，未乘布局缩放） */
  home: THREE.Vector3
  /** 来自哪个物种，聚合特效按物种挂 */
  speciesId: string
  speciesName: string
  /** 实例身份，背景副本重写 key 时使用 */
  tag: string
  /** 旁观离子不参与反应配对，只作为静态背景显示 */
  spectator?: boolean
  aggregation?: Aggregation
  state?: ReactionSpecies['state']
  netCharge?: number
  /** species.color 的教材现象文案（如「蓝色」「红褐色」），只给聚合特效取色，不影响原子色 */
  macroColor?: string
  atoms: MolAtom[]
  bonds: {
    key: string
    from: string
    to: string
    color: string
    radius: number
    dashed: boolean
  }[]
}

interface Placed extends MolAtom {
  mol: number
}

const v3 = (p: number[] | undefined, fallback: [number, number, number] = [0, 0, 0]) =>
  p && p.length >= 3 ? new THREE.Vector3(p[0], p[1], p[2]) : new THREE.Vector3(...fallback)

const centroid = (points: THREE.Vector3[]) =>
  points.length
    ? points.reduce((acc, p) => acc.clone().add(p), new THREE.Vector3()).divideScalar(points.length)
    : new THREE.Vector3()

/** 团簇按给定圆心摆放后，所有原子的世界坐标与半径 */
function worldAtoms(mols: Mol[], homes: THREE.Vector3[]) {
  const out: { p: THREE.Vector3; radius: number }[] = []
  mols.forEach((m, i) => {
    for (const a of m.atoms) {
      out.push({ p: new THREE.Vector3().addVectors(homes[i], a.local), radius: a.radius })
    }
  })
  return out
}

/** 焦点平面（z=0）上半高 / 半宽的世界坐标尺寸 */
function frameOf(view: SceneView) {
  const halfHeight = view.cameraZ * Math.tan(THREE.MathUtils.degToRad(view.fovDeg) / 2)
  return { halfWidth: halfHeight * view.aspect, halfHeight }
}

/** 球心是否落在取景框内（透视：越靠近相机的位置，同一屏幕宽度对应的世界坐标越小） */
function inFrame(view: SceneView, list: { p: THREE.Vector3; radius: number }[]) {
  const { halfWidth, halfHeight } = frameOf(view)
  return list.every(({ p, radius }) => {
    const depth = (view.cameraZ - p.z) / view.cameraZ
    const room = (half: number) => half * depth - FRAME_PADDING - radius
    return Math.abs(p.x) <= room(halfWidth) && Math.abs(p.y) <= room(halfHeight)
  })
}

/** 任意两颗球之间的最小表面间隙 */
function minClearance(list: { p: THREE.Vector3; radius: number }[]) {
  let min = Infinity
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      min = Math.min(min, list[i].p.distanceTo(list[j].p) - list[i].radius - list[j].radius)
    }
  }
  return min
}

const spaced = (list: { p: THREE.Vector3; radius: number }[]) => minClearance(list) >= MIN_GAP

/** 从候选值里返回第一个满足约束的；都不满足时退回最后一个（最保守的）候选 */
function firstOk(candidates: number[], ok: (v: number) => boolean) {
  for (const v of candidates) if (ok(v)) return v
  return candidates[candidates.length - 1]
}

/** 团簇圆心按 pivot 为中心缩放 */
const pull = (mols: Mol[], pivot: THREE.Vector3, k: number) =>
  mols.map((m) => new THREE.Vector3().subVectors(m.home, pivot).multiplyScalar(k).add(pivot))

/** 单团簇绕自身质心缩放不会移动，改用反应区方向作为外扩圆心 */
function approachCenterOf(reactants: Mol[], products: Mol[]) {
  if (reactants.length !== 1) return centroid(reactants.map((m) => m.home))
  const home = reactants[0].home
  const center = new THREE.Vector3()
    .addVectors(home, centroid(products.map((m) => m.home)))
    .multiplyScalar(0.5)
  return center.distanceToSquared(home) < 1e-6
    ? home.clone().add(new THREE.Vector3(1, 0, 0))
    : center
}

/** 整个团簇连同内部几何一起等比缩放 */
function scaledMols(mols: Mol[], k: number): Mol[] {
  if (k === 1) return mols
  return mols.map((m) => ({
    home: m.home.clone().multiplyScalar(k),
    speciesId: m.speciesId,
    speciesName: m.speciesName,
    tag: m.tag,
    spectator: m.spectator,
    aggregation: m.aggregation,
    state: m.state,
    netCharge: m.netCharge,
    macroColor: m.macroColor,
    atoms: m.atoms.map((a) => ({ ...a, local: a.local.clone().multiplyScalar(k), radius: a.radius * k })),
    bonds: m.bonds.map((b) => ({ ...b, radius: b.radius * k })),
  }))
}

/** 旁观离子复制到反应区后侧外围，内部几何保持刚性，热运动由渲染层按离子群共享 */
function backgroundSpectators(
  sources: Mol[],
  view: SceneView,
  zone: THREE.Vector3,
  scale: number,
  occupied: { p: THREE.Vector3; radius: number }[],
) {
  const copies: Mol[] = []
  // 每种旁观离子只画 1 团结构示意，真实计量数由图例标注；同化学式不同物种 ID 也去重。
  const spectatorKey = (source: Mol) =>
    `${source.atoms[0]?.speciesFormula ?? source.speciesId}:${source.netCharge ?? 0}`
  const representativeSources = sources.filter(
    (source, index) => sources.findIndex((item) => spectatorKey(item) === spectatorKey(source)) === index,
  )
  representativeSources.forEach((source, sourceIndex) => {
    const tag = `bg-${sourceIndex}-0`
    const atomIdOf = (key: string) => key.split(':').pop() as string
    const keyOf = (atomId: string) => `${source.speciesId}:${tag}:${atomId}`
    const atoms = source.atoms.map((atom) => ({
      ...atom,
      key: keyOf(atomIdOf(atom.key)),
      local: atom.local.clone().multiplyScalar(scale),
      radius: atom.radius * scale,
    }))
    const keyMap = new Map(source.atoms.map((atom, index) => [atom.key, atoms[index].key]))
    const bonds = source.bonds.map((bond) => ({
      ...bond,
      key: `${source.speciesId}:${tag}:${atomIdOf(bond.key)}`,
      from: keyMap.get(bond.from) as string,
      to: keyMap.get(bond.to) as string,
      radius: bond.radius * scale,
    }))
    copies.push({
      home: new THREE.Vector3(),
      speciesId: source.speciesId,
      speciesName: source.speciesName,
      tag,
      spectator: true,
      state: source.state,
      netCharge: source.netCharge,
      atoms,
      bonds,
    })
  })
  if (!copies.length) return []

  const frame = frameOf(view)
  const directions = shellPoints(new THREE.Vector3(), copies.length, 1)
  const place = (k: number, depth: number, radial: number) => {
    copies.forEach((mol, index) => {
      const direction = directions[index]
      const back = Math.max(0.35, ...mol.atoms.map((atom) => atom.local.z + atom.radius + 0.35))
      mol.home.set(
        zone.x + direction.x * frame.halfWidth * radial * k,
        zone.y + direction.y * frame.halfHeight * radial * k,
        zone.z - back - depth * k - Math.abs(direction.z) * 0.8 * k,
      )
    })
    return worldAtoms(copies, copies.map((mol) => mol.home))
  }
  const clearanceBetween = (a: { p: THREE.Vector3; radius: number }[], b: { p: THREE.Vector3; radius: number }[]) => {
    let min = Infinity
    for (const left of a) for (const right of b) min = Math.min(min, left.p.distanceTo(right.p) - left.radius - right.radius)
    return min
  }
  let fallback: { k: number; depth: number; radial: number; score: number } | null = null
  for (const depth of [1.1, 1.8, 2.8, 4.2]) {
    for (const radial of [0.86, 0.72, 0.56]) {
      for (const k of ladder(1, 0.45, -0.05)) {
        const list = place(k, depth, radial)
        if (!inFrame(view, list)) continue
        const score = Math.min(minClearance(list), clearanceBetween(list, occupied))
        if (score >= MIN_GAP) {
          place(k, depth, radial)
          return copies
        }
        if (!fallback || score > fallback.score) fallback = { k, depth, radial, score }
      }
    }
  }
  if (fallback) place(fallback.k, fallback.depth, fallback.radial)
  return copies
}

/** 物种 + instances → 若干个带局部原子坐标的团簇（未做取景缩放） */
function toMolecules(list: ReactionSpecies[]): Mol[] {
  const out: Mol[] = []
  for (const s of list) {
    const instanced = s.instances?.length ? s.instances : null
    const count = instanced?.length ?? Math.max(1, s.coefficient)
    const base = v3(s.scenePosition)
    const reach = Math.max(
      ...s.molecule.atoms.map(
        (a) =>
          v3(a.position).length() * SCENE_SCALE +
          (a.radius ?? s.molecule.atomDefaults?.radius ?? 0.35) * SCENE_SCALE,
      ),
    )

    for (let i = 0; i < count; i += 1) {
      const inst = instanced?.[i]
      const rot = inst?.rotationDeg ?? [0, i * 14, 0]
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(
          THREE.MathUtils.degToRad(rot[0]),
          THREE.MathUtils.degToRad(rot[1]),
          THREE.MathUtils.degToRad(rot[2]),
        ),
      )
      const tag = inst?.id ?? `${i}`
      const keyOf = (atomId: string) => `${s.id}:${tag}:${atomId}`
      const atoms: MolAtom[] = s.molecule.atoms.map((a) => ({
        key: keyOf(a.id),
        element: a.element,
        // label 是 JSON 里可选的中文名；没写就留给渲染层按元素符号兜底，这里不造数据
        atomLabel: a.label ?? '',
        speciesFormula: s.molecule.formula,
        oxidation: a.oxidationState,
        charge: a.charge,
        spectator: s.spectator,
        local: v3(a.position).multiplyScalar(SCENE_SCALE).applyQuaternion(q),
        color: atomColorOf(a.element, a.charge),
        radius: (a.radius ?? s.molecule.atomDefaults?.radius ?? 0.35) * SCENE_SCALE,
      }))

      out.push({
        home: instanced
          ? v3(inst?.position)
          : base.clone().setX(base.x + (i - (count - 1) / 2) * (reach * 2 + 0.4)),
        speciesId: s.id,
        speciesName: s.molecule.name,
        tag,
        spectator: s.spectator,
        aggregation: s.aggregation,
        state: s.state,
        netCharge: s.molecule.netCharge,
        macroColor: s.color,
        atoms,
        bonds: s.molecule.bonds.map((b) => ({
          key: `${s.id}:${tag}:${b.id}`,
          from: keyOf(b.atoms[0]),
          to: keyOf(b.atoms[1]),
          color: BOND_COLOR,
          radius: (b.radius ?? s.molecule.bondDefaults?.radius ?? 0.09) * SCENE_SCALE,
          dashed: b.style === 'dashed' || b.type === 'ionic' || b.type === 'coordinate',
        })),
      })
    }
  }
  return out
}

/**
 * 全局等比缩放系数：只负责把画面塞进取景框（含 0% 的外扩摆位），不管原子间距。
 * 等比缩放同时缩小距离和球半径，间距是否紧凑完全由 JSON 决定，缩开采不了也收不拢；
 * 把间距也写成缩放的条件会让搜索无解、一路缩到最小候选，因此数据层面的拥挤交给内容组修。
 */
function layoutScale(view: SceneView, reactants: Mol[], products: Mol[]) {
  const ok = (k: number) => {
    const r = scaledMols(reactants, k)
    const p = scaledMols(products, k)
    const homesR = r.map((m) => m.home)
    const spreadR = pull(r, approachCenterOf(r, p), APPROACH_SPREAD)
    const stretched = (mols: Mol[], homes: THREE.Vector3[]) =>
      mols.flatMap((m, i) => m.atoms.map((a) => ({
        p: new THREE.Vector3().addVectors(homes[i], a.local.clone().multiplyScalar(1 + STRETCH_SPREAD)),
        radius: a.radius,
      })))
    return (
      inFrame(view, [...worldAtoms(r, homesR), ...worldAtoms(p, p.map((m) => m.home))]) &&
      // 0% 的外扩摆位也要出得了画，否则 approach 只能退化成 1，靠近阶段原地不动
      inFrame(view, worldAtoms(r, spreadR)) &&
      // 旧键拉伸会放大原子到团簇质心的距离；只检查原始摆位会让窄画幅在 35% 附近出画
      inFrame(view, stretched(r, homesR))
    )
  }
  let k = 1
  for (let i = 0; i < 32 && !ok(k); i += 1) k *= 0.94
  return k
}

/** 黄金角球面分布：飞散后的自由原子彼此尽量等距 */
function shellPoints(center: THREE.Vector3, n: number, radius: number) {
  const golden = Math.PI * (3 - Math.sqrt(5))
  return Array.from({ length: n }, (_, i) => {
    const y = n === 1 ? 0 : 1 - (i / (n - 1)) * 2
    const r = Math.sqrt(Math.max(0, 1 - y * y))
    const theta = golden * i
    return new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r)
      .multiplyScalar(radius)
      .add(center)
  })
}

/**
 * 飞散球壳：先按原子半径撑到互不重叠，再按取景框收回来。
 * 返回的点数与参与飞散的原子数一致，每个自由原子各占一个格位。
 */
function freeShell(view: SceneView, center: THREE.Vector3, n: number, maxRadius: number) {
  const asList = (pts: THREE.Vector3[]) => pts.map((p) => ({ p, radius: maxRadius }))
  let radius = 1.2 + 0.35 * Math.sqrt(n)
  for (let i = 0; i < 24 && !(n < 2 || minClearance(asList(shellPoints(center, n, radius))) >= SHELL_GAP); i += 1) {
    radius *= 1.1
  }
  for (let i = 0; i < 24 && !inFrame(view, asList(shellPoints(center, n, radius))); i += 1) radius *= 0.92
  return { pts: shellPoints(center, n, radius), radius }
}

const OPAQUE = [1, 1, 1, 1, 1, 1, 1]
/** 旁观离子全程不动，内部化学键也不参与断键/成键 */
const STATIC_BOND = { opacity: OPAQUE, grow: OPAQUE }
/** 旧键：0-35% 整根跟着原子被拉长，35-50% 从中段撕开（两半各自缩回原子）并同时淡出 */
const BOND_BREAK = { opacity: [1, 1, 1, 0, 0, 0, 0], grow: [1, 1, 1, 0, 0, 0, 0] }
/** 新键：70-80% 从两端原子向中点生长、一路淡入，80% 正好接成整根 */
const BOND_FORM = { opacity: [0, 0, 0, 0, 0, 1, 1], grow: [0, 0, 0, 0, 0, 1, 1] }
const FADE_OUT = [1, 1, 1, 1, 0, 0, 0]
const FADE_IN = [0, 0, 0, 0, 0, 1, 1]
/** 聚合发生在成键前后：70% 才起头，80% 见形，100% 完全聚成宏观形态 */
const AGGREGATE_GATHER = [0, 0, 0, 0, 0, 0.2, 1]
const AGGREGATE_OPACITY = [0, 0, 0, 0, 0, 0.35, 1]

/** 从激进到保守的候选值阶梯，末位一定是最保守的兜底值 */
function ladder(from: number, to: number, step: number) {
  const out: number[] = []
  for (let i = 0; i < 40; i += 1) {
    const v = Number((from + step * i).toFixed(4))
    if (step > 0 ? v > to : v < to) break
    out.push(v)
  }
  if (out[out.length - 1] !== to) out.push(to)
  return out
}

/** 一颗原子在「断键 → 飞散 → 重组」这段路上的三个锚点 */
interface Flight {
  /** 35% 拉伸后的位置，飞行的起点 */
  from: THREE.Vector3
  /** 70% 刚成键的位置；配不上对、就地淡出的原子与 from 相同 */
  to: THREE.Vector3
  radius: number
}

/**
 * 两颗球沿直线同步飞行时的最近中心距离（解析解）。
 * 同一时间 t 下 A(t)-B(t) = P + t·Q，最小值就是 P 在 Q 上的垂足（夹到 [0,1]）。
 * 用采样会漏掉「正好在两个采样点之间对穿」的情况，而两球恰好就是这样擦肩而过。
 * 因为同一段路上所有原子共用一条 GSAP 缓动曲线，路径参数与进度单调对应，所以这个下界就是实际最近距离。
 */
function closestApproach(a0: THREE.Vector3, a1: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3) {
  const p = new THREE.Vector3().subVectors(a0, b0)
  const q = new THREE.Vector3().subVectors(a1, a0).sub(new THREE.Vector3().subVectors(b1, b0))
  const speed = q.lengthSq()
  const t = speed < 1e-9 ? 0 : Math.min(1, Math.max(0, -p.dot(q) / speed))
  return p.addScaledVector(q, t).length()
}

const norm = (v: THREE.Vector3) => (v.lengthSq() < 1e-6 ? v.set(0, 1, 0) : v.normalize())

/** 飞行的期望方向：朝目的地走；就地淡出的原子（to == from）沿离开反应区的方向散开 */
const travelOf = (f: Flight, zone: THREE.Vector3) => {
  const dir = new THREE.Vector3().subVectors(f.to, f.from)
  return dir.lengthSq() >= 1e-6 ? norm(dir) : norm(new THREE.Vector3().subVectors(f.from, zone))
}

/**
 * 球壳格位分配：先按期望方向就近取格，再反复交换两人所用格位，直到途中最不穿透。
 * 只改「谁用哪一格」，点集本身不变，所以 50% 那一帧的间距始终是 freeShell 算出来的结果。
 * 起点给了三种（行进方向 / 径向方向 / 原序），因为多 molecule 生成物里几股人流往往要在同一区域交汇，
 * 单一贪心容易陷在「两球对穿」的局部最优里。
 */
function assignSlots(flights: Flight[], zone: THREE.Vector3, pts: THREE.Vector3[]) {
  /** 给定格位分配后，全程最坏的一处穿透量（0 = 一路走过来谁也不碰谁） */
  const cost = (slots: number[]) => {
    let worst = 0
    for (let i = 0; i < slots.length; i += 1) {
      for (let j = i + 1; j < slots.length; j += 1) {
        const a = flights[i]
        const b = flights[j]
        const free = [pts[slots[i]], pts[slots[j]]]
        const radii = a.radius + b.radius
        worst = Math.max(
          worst,
          radii - closestApproach(a.from, free[0], b.from, free[1]),
          radii - closestApproach(free[0], a.to, free[1], b.to),
        )
      }
    }
    return worst
  }

  const greedy = (wants: THREE.Vector3[]) => {
    const grid = pts.map((p) => norm(new THREE.Vector3().subVectors(p, zone)))
    const pairs: { atom: number; slot: number; miss: number }[] = []
    wants.forEach((d, i) => grid.forEach((g, j) => pairs.push({ atom: i, slot: j, miss: 1 - d.dot(g) })))
    pairs.sort((x, y) => x.miss - y.miss)

    const slots = Array<number>(flights.length).fill(-1)
    const taken = new Set<number>()
    for (const { atom, slot } of pairs) {
      if (slots[atom] >= 0 || taken.has(slot)) continue
      slots[atom] = slot
      taken.add(slot)
    }
    return slots
  }

  const refine = (input: number[]) => {
    let slots = input
    let worst = cost(slots)
    let improved = true
    while (improved && worst > 0) {
      improved = false
      for (let i = 0; i < slots.length; i += 1) {
        for (let j = i + 1; j < slots.length; j += 1) {
          const trial = slots.slice()
          const t = trial[i]
          trial[i] = trial[j]
          trial[j] = t
          const next = cost(trial)
          if (next < worst - 1e-4) {
            slots = trial
            worst = next
            improved = true
          }
        }
      }
    }
    return { slots, worst }
  }

  const starts = [
    greedy(flights.map((f) => travelOf(f, zone))),
    greedy(flights.map((f) => norm(new THREE.Vector3().subVectors(f.from, zone)))),
    flights.map((_, i) => i % pts.length),
  ]
  return starts.map(refine).reduce((a, b) => (b.worst < a.worst ? b : a))
}

/**
 * 飞散用的球壳：先按原子半径撑到互不重叠、再按取景框收回来定基准半径，
 * 然后以基准半径为中心试几档大小 —— 半径决定飞多远，太小会让几股人流挤在同一处，
 * 太大又收不回生成物位置，因此按「途中最不穿透」来选。
 */
function freeFlight(
  view: SceneView,
  center: THREE.Vector3,
  flights: Flight[],
  n: number,
  maxRadius: number,
) {
  const base = freeShell(view, center, n, maxRadius)
  const candidates: { pts: THREE.Vector3[]; radius: number }[] = []
  for (const k of [1, 1.2, 0.75]) {
    const radius = base.radius * k
    const pts = shellPoints(center, n, radius)
    const list = pts.map((p) => ({ p, radius: maxRadius }))
    if (n > 1 && minClearance(list) < SHELL_GAP) continue
    if (!inFrame(view, list)) continue
    candidates.push({ pts, radius })
  }
  const pool = candidates.length ? candidates : [{ pts: base.pts, radius: base.radius }]
  const picks = pool.map((c) => ({ ...c, ...assignSlots(flights, center, c.pts) }))
  return picks.reduce((a, b) => (b.worst < a.worst ? b : a))
}

/** AtomTrack 的身份字段：一颗球从反应物飞到生成物，展示名与电荷都跟着数据走，不在渲染层现编 */
const identityOf = (a: MolAtom) => ({
  key: a.key,
  element: a.element,
  atomLabel: a.atomLabel,
  speciesFormula: a.speciesFormula,
  oxidation: a.oxidation,
  charge: a.charge,
  color: a.color,
  radius: a.radius,
})

const thermalMotionOf = (m: Mol): AtomTrack['thermal'] =>
  m.state === 'aq' && m.netCharge
    ? { group: `${m.speciesId}:${m.tag}` }
    : undefined

/**
 * 反应数据 → 逐原子 / 逐化学键的关键帧轨道。
 * 原子按「元素 + 出现顺序」在反应物与生成物之间配对，配对成功的一路只有一颗球，
 * 从反应物位置插值飞到生成物位置——这正是「化学反应中原子种类与数目不变」的可视化。
 * view 描述当前画布取景，画幅越宽，同一份 scenePosition 需要的整体缩放越小。
 */
export function buildTracks(reaction: ReactionData, view: SceneView = DEFAULT_VIEW): ReactionTracks {
  const rawRAll = toMolecules(reaction.reactants)
  const rawPAll = toMolecules(reaction.products)
  const rawR = rawRAll.filter((mol) => !mol.spectator)
  const rawP = rawPAll.filter((mol) => !mol.spectator)
  const spectatorSources = rawRAll.filter((mol) => mol.spectator)
  const k = layoutScale(view, rawR, rawP)
  const reactants = scaledMols(rawR, k)
  const products = scaledMols(rawP, k)

  const cR = centroid(reactants.map((m) => m.home))
  const cP = centroid(products.map((m) => m.home))
  const zone = new THREE.Vector3().addVectors(cR, cP).multiplyScalar(0.5)

  // 0% 把反应物沿反应区方向外扩，20% 收回数据里的原始摆位 = 可见的靠近
  const approachCenter = approachCenterOf(reactants, products)
  const approach = firstOk(
    ladder(APPROACH_SPREAD, 1, -0.05),
    (s) => inFrame(view, worldAtoms(reactants, pull(reactants, approachCenter, s))),
  )
  const homesSpread = pull(reactants, approachCenter, approach)
  const homesR = reactants.map((m) => m.home)

  // 35% 旧键拉伸：每个原子沿自身质心方向再多挪一点，但不能挤到邻居
  const stretchedAtoms = (s: number) =>
    reactants.flatMap((m, i) =>
      m.atoms.map((a) => ({
        p: new THREE.Vector3().addVectors(homesR[i], a.local.clone().multiplyScalar(1 + s)),
        radius: a.radius,
      })),
    )
  const stretch = firstOk(ladder(STRETCH_SPREAD, 0, -0.02), (s) => spaced(stretchedAtoms(s)))

  const rList: Placed[] = reactants.flatMap((m, mi) => m.atoms.map((a) => ({ ...a, mol: mi })))
  const pList: Placed[] = products.flatMap((m, mi) => m.atoms.map((a) => ({ ...a, mol: mi })))
  const maxRadius = Math.max(0.2, ...rList.map((a) => a.radius), ...pList.map((a) => a.radius))

  // 70-80% 生成物先收紧成一团（刚成键的样子），80-100% 再散到 JSON 的生成物摆位。
  // 收紧绕的是反应区中心而非生成物质心：后者对单团簇生成物（C / Fe 燃烧）等于原地不动。
  const homesP = products.map((m) => m.home)
  const settle = firstOk(
    ladder(SETTLE_PULL, 1, 0.05),
    (s) => spaced(worldAtoms(products, pull(products, zone, s))),
  )
  const homesSettled = pull(products, zone, settle)

  // 同元素按出现顺序两两配对
  const pairOf = new Map<number, number>()
  const usedP = new Set<number>()
  for (const element of [...new Set(rList.map((a) => a.element))]) {
    const rs = rList.map((a, i) => ({ a, i })).filter(({ a }) => a.element === element)
    const ps = pList.map((a, i) => ({ a, i })).filter(({ a }) => a.element === element)
    for (let n = 0; n < Math.min(rs.length, ps.length); n += 1) {
      pairOf.set(rs[n].i, ps[n].i)
      usedP.add(ps[n].i)
    }
  }

  // 飞行路线：35% 拉伸位 → 50% 球壳自由位 → 70% 刚成键位，用它来挑「谁用球壳上哪一格」
  const flights: Flight[] = rList.map((a, i) => {
    const from = new THREE.Vector3().addVectors(
      homesR[a.mol],
      a.local.clone().multiplyScalar(1 + stretch),
    )
    const partner = pairOf.get(i)
    return {
      from,
      to:
        partner === undefined
          ? from.clone()
          : new THREE.Vector3().addVectors(homesSettled[pList[partner].mol], pList[partner].local),
      radius: a.radius,
    }
  })
  const shell = freeFlight(view, zone, flights, flights.length, maxRadius)

  const atoms: AtomTrack[] = rList.map((a, i) => {
    const local = a.local
    const spot = shell.pts[shell.slots[i]]
    const spots = [
      new THREE.Vector3().addVectors(homesSpread[a.mol], local),
      new THREE.Vector3().addVectors(homesR[a.mol], local),
      new THREE.Vector3()
        .addVectors(homesR[a.mol], local.clone().multiplyScalar(1 + stretch))
        .clone(),
      spot,
    ]
    const partner = pairOf.get(i)
    if (partner === undefined) {
      // 数据不守恒时的兜底：这颗球就地淡出，不影响其余原子的配对
      return {
        ...identityOf(a),
        spots: [...spots, spot, spot, spot],
        opacity: FADE_OUT,
      }
    }
    const p = pList[partner]
    const settled = new THREE.Vector3().addVectors(homesSettled[p.mol], p.local)
    const final = new THREE.Vector3().addVectors(homesP[p.mol], p.local)
    return {
      ...identityOf(a),
      // 颜色与展示名跟到生成物那一侧：这颗球飞完全程，中途不改名
      color: p.color,
      atomLabel: p.atomLabel || a.atomLabel,
      speciesFormula: p.speciesFormula,
      oxidation: p.oxidation ?? a.oxidation,
      charge: p.charge ?? a.charge,
      // 半径沿用反应物侧取值：同一颗球飞完全程，尺寸不在中途跳变
      radius: a.radius,
      spots: [...spots, settled, settled, final],
      opacity: OPAQUE,
      thermal: thermalMotionOf(products[p.mol]),
    }
  })

  // 生成物里多出来的原子（配不上对）在成键阶段淡入
  for (let i = 0; i < pList.length; i += 1) {
    if (usedP.has(i)) continue
    const p = pList[i]
    const settled = new THREE.Vector3().addVectors(homesSettled[p.mol], p.local)
    const final = new THREE.Vector3().addVectors(homesP[p.mol], p.local)
    atoms.push({
      ...identityOf(p),
      spots: [final, final, final, settled, settled, settled, final],
      opacity: FADE_IN,
      thermal: thermalMotionOf(products[p.mol]),
    })
  }

  const activeSpots = atoms.flatMap((track) => track.spots.map((p) => ({ p, radius: track.radius })))
  const spectatorMols = backgroundSpectators(spectatorSources, view, zone, k, activeSpots)
  for (const mol of spectatorMols) {
    for (const atom of mol.atoms) {
      const position = new THREE.Vector3().addVectors(mol.home, atom.local)
      atoms.push({
        ...identityOf(atom),
        spots: Array.from({ length: PHASE_STOPS.length }, () => position.clone()),
        opacity: OPAQUE,
        thermal: thermalMotionOf(mol),
        spectator: mol.spectator,
      })
    }
  }

  // 生成物原子 key → 轨道 key：配对上的用反应物那颗球，多出来的用自己的新轨道
  const trackKeyOfProduct = new Map<string, string>()
  rList.forEach((a, i) => {
    const partner = pairOf.get(i)
    if (partner !== undefined) trackKeyOfProduct.set(pList[partner].key, a.key)
  })
  for (const p of pList) if (!trackKeyOfProduct.has(p.key)) trackKeyOfProduct.set(p.key, p.key)

  const bonds: BondTrack[] = [
    ...reactants.flatMap((m) =>
      m.bonds.map((b) => ({
        key: b.key,
        color: b.color,
        radius: b.radius,
        from: b.from,
        to: b.to,
        dashed: b.dashed,
        ...BOND_BREAK,
      })),
    ),
    ...products.flatMap((m) =>
      m.bonds.map((b) => ({
        key: b.key,
        color: b.color,
        radius: b.radius,
        from: trackKeyOfProduct.get(b.from) ?? b.from,
        to: trackKeyOfProduct.get(b.to) ?? b.to,
        dashed: b.dashed,
        ...BOND_FORM,
      })),
    ),
    ...spectatorMols.flatMap((m) => m.bonds.map((b) => ({ ...b, ...STATIC_BOND }))),
  ]

  // 按物种挂聚合特效：JSON 里写了 aggregation 的生成物才有，没写就什么都不加
  const molIndexes = new Map<string, number[]>()
  products.forEach((m, i) => {
    if (!m.aggregation) return
    const list = molIndexes.get(m.speciesId)
    if (list) list.push(i)
    else molIndexes.set(m.speciesId, [i])
  })

  const aggregates: AggregateTrack[] = []
  for (const [speciesId, indexes] of molIndexes) {
    const points: { p: THREE.Vector3; radius: number }[] = []
    for (const mi of indexes) {
      for (const a of products[mi].atoms) {
        points.push({ p: new THREE.Vector3().addVectors(homesP[mi], a.local), radius: a.radius })
      }
    }
    if (!points.length) continue
    const center = centroid(points.map((x) => x.p))
    const head = products[indexes[0]]
    aggregates.push({
      key: `${speciesId}:aggregate`,
      kind: head.aggregation as Aggregation,
      name: head.speciesName,
      anchor: center,
      // 特效色只看教材现象文案：沉淀「蓝色」是 Cu(OH)₂ 这个物种的性质，不是铜元素的性质
      color: phenomenonColorOf(head.macroColor),
      // 粒子数与这一团原子同量级，少于 5 颗看不出「一群」
      count: Math.max(5, points.length),
      radius: Math.max(0.5, ...points.map(({ p, radius }) => p.distanceTo(center) + radius)),
      gather: AGGREGATE_GATHER,
      opacity: AGGREGATE_OPACITY,
    })
  }

  const tracks: ReactionTracks = {
    atoms,
    bonds,
    aggregates,
    layout: {
      scale: k,
      zone,
      approach,
      stretch,
      shellRadius: shell.radius,
      settle,
      spectatorCount: spectatorMols.length,
      flight: shell.worst,
    },
  }
  return tracks
}
