import type { SurfaceKind } from './materials'
import { atomColorOf } from './elements'

/**
 * ChemViz · 晶体晶格生成（纯几何，不含物理引擎）
 * ------------------------------------------------------------
 * 教材口径里晶体的关键量只有四个：晶胞类型、晶胞常数 a、配位数、一个晶胞里的微粒数。
 * 这里把它们写成可核对的数据，位置一律用分数坐标（0~1）表达，
 * 再按 n×n×n 个晶胞展开成原子团，交给 InstancedMesh 一批画完。
 *
 * 数值来源（可交叉核对）：
 *   Cu 面心立方最密堆积 a = 361.5 pm，r = 127.8 pm，面对角线上相切 ⇒ a = 2√2·r
 *   Na 体心立方堆积     a = 429.1 pm，r = 185.8 pm，体对角线上相切 ⇒ a = 4r/√3
 *   Po 简单立方堆积     a = 335.9 pm，r = a/2 = 168.0 pm，棱上相切
 *   NaCl 岩盐型         a = 564.0 pm，r(Na⁺) = 102 pm、r(Cl⁻) = 181 pm ⇒ a ≈ 2(r₊ + r₋)
 *                       半径比 102/181 = 0.56，落在 0.414~0.732 之间 ⇒ 配位数 6
 */

export type CellKind = 'simple-cubic' | 'body-centered-cubic' | 'face-centered-cubic' | 'rock-salt'

export interface LatticeSpecies {
  element: string
  /** 名称卡片上的展示名，如「Na⁺」 */
  label: string
  /** 离子半径 / 金属原子半径，单位 pm */
  radiusPm: number
  /** 离子所带电荷（带符号），金属单质为 0；取色走全局元素表 + 离子白名单，这里不写颜色 */
  charge?: number
}

export interface LatticeSpec {
  kind: CellKind
  title: string
  formula: string
  /** 晶胞常数 a，单位 pm */
  aPm: number
  surface: SurfaceKind
  species: LatticeSpecies[]
  /** 教材结论一句话，直接投在卡片上 */
  note: string
}

export interface LatticeAtom {
  key: string
  /** 场景坐标（已按 span 展开并把整块晶格居中） */
  position: [number, number, number]
  radius: number
  color: string
  label: string
  element: string
  charge: number
  /** 属于第几号晶胞的角 / 面心 / 体心 / 棱心，用于「一个晶胞里有几个微粒」的讲解 */
  site: 'corner' | 'face' | 'body' | 'edge'
}

export interface LatticeModel {
  atoms: LatticeAtom[]
  /** 晶胞棱边（实线骨架用的顶点对，场景坐标） */
  cellEdges: [[number, number, number], [number, number, number]][]
  /** 面心立方的面对角线：最密堆积方向就画在这里，别的内容留空 */
  faceDiagonals: [[number, number, number], [number, number, number]][]
  meta: {
    coordination: number
    /** 一个晶胞实际拥有的微粒数（按共享比例折算后） */
    perCell: number
    /** 由格位表反算出来的化学式单位数，必须与 perCell 相等 */
    perCellDerived: number
    /** 原子半径与 a 的几何关系，展示成公式 */
    relation: string
    cells: [number, number, number]
    aPm: number
  }
}

/** 立方体的 8 个角（分数坐标） */
const CORNERS: [number, number, number][] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
]

/** 6 个面心：每个面心被 2 个晶胞共用 */
const FACES: [number, number, number][] = [
  [0.5, 0.5, 0],
  [0.5, 0.5, 1],
  [0.5, 0, 0.5],
  [0.5, 1, 0.5],
  [0, 0.5, 0.5],
  [1, 0.5, 0.5],
]

const BODY: [number, number, number][] = [[0.5, 0.5, 0.5]]

/** 12 条棱的中点：每个棱心被 4 个晶胞共用 */
const EDGES: [number, number, number][] = [
  [0.5, 0, 0],
  [0.5, 1, 0],
  [0.5, 0, 1],
  [0.5, 1, 1],
  [0, 0.5, 0],
  [1, 0.5, 0],
  [0, 0.5, 1],
  [1, 0.5, 1],
  [0, 0, 0.5],
  [1, 0, 0.5],
  [0, 1, 0.5],
  [1, 1, 0.5],
]

/** 每个格位在一个晶胞里折算到的微粒数，用于自证「晶胞内容数」 */
const SHARE: Record<LatticeAtom['site'], number> = { corner: 1 / 8, face: 1 / 2, body: 1, edge: 1 / 4 }

/** 各晶胞类型用哪些格位放第几种粒子；顺序与 species 数组一一对应 */
const SITE_PLAN: Record<CellKind, { site: LatticeAtom['site']; points: [number, number, number][] }[][]> = {
  // 简单立方：只有 8 个角，1 个微粒 / 晶胞
  'simple-cubic': [[{ site: 'corner', points: CORNERS }]],
  // 体心立方：角 + 体心，2 个微粒 / 晶胞
  'body-centered-cubic': [[{ site: 'corner', points: CORNERS }, { site: 'body', points: BODY }]],
  // 面心立方：角 + 6 个面心，4 个微粒 / 晶胞
  'face-centered-cubic': [[{ site: 'corner', points: CORNERS }, { site: 'face', points: FACES }]],
  // 岩盐型：Cl⁻ 做面心立方最密堆积，Na⁺ 填满所有八面体空隙（棱心 + 体心）
  'rock-salt': [
    [{ site: 'corner', points: CORNERS }, { site: 'face', points: FACES }],
    [{ site: 'edge', points: EDGES }, { site: 'body', points: BODY }],
  ],
}

/** 配位数与晶胞内容数：教材结论，写在数据里而不是靠画面猜 */
const FACTS: Record<CellKind, { coordination: number; perCell: number; relation: string }> = {
  'simple-cubic': { coordination: 6, perCell: 1, relation: 'a = 2r' },
  'body-centered-cubic': { coordination: 8, perCell: 2, relation: 'a = 4r / √3' },
  'face-centered-cubic': { coordination: 12, perCell: 4, relation: 'a = 2√2 r（面对角线相切）' },
  'rock-salt': { coordination: 6, perCell: 4, relation: 'a = 2(r₊ + r₋)，半径比 0.56 → 配位数 6' },
}

const round = (v: number) => Math.round(v * 1e4) / 1e4

/**
 * 展开 n×n×n 个晶胞。
 * 相邻晶胞的角 / 面心 / 棱心是同一个格位，必须去重：不去重会画出一堆完全重叠的球，
 * 既浪费实例数，也会让「一个晶胞里有几个微粒」的计数失去意义。
 */
export function buildLattice(
  spec: LatticeSpec,
  cells: [number, number, number] = [1, 1, 1],
  span = 3,
): LatticeModel {
  const [nx, ny, nz] = cells
  /** pm → 场景单位：把一个晶胞边长固定画成 span，原子半径按同一比例换算 */
  const unitsPerPm = span / spec.aPm
  const atoms: LatticeAtom[] = []
  const seen = new Set<number>()
  const strideY = ny * 2 + 1
  const strideZ = nz * 2 + 1
  const gridId = (x: number, y: number, z: number) => (x * strideY + y) * strideZ + z

  const plan = SITE_PLAN[spec.kind]
  plan.forEach((groups, speciesIndex) => {
    const s = spec.species[speciesIndex]
    if (!s) return
    const color = atomColorOf(s.element, s.charge)
    const radius = s.radiusPm * unitsPerPm
    for (const group of groups) {
      for (const point of group.points) {
        for (let i = 0; i < nx; i += 1) {
          for (let j = 0; j < ny; j += 1) {
            for (let k = 0; k < nz; k += 1) {
              const ix = Math.round((point[0] + i) * 2)
              const iy = Math.round((point[1] + j) * 2)
              const iz = Math.round((point[2] + k) * 2)
              const id = gridId(ix, iy, iz)
              if (seen.has(id)) continue
              seen.add(id)
              const fx = (point[0] + i) / nx - 0.5
              const fy = (point[1] + j) / ny - 0.5
              const fz = (point[2] + k) / nz - 0.5
              const pos: [number, number, number] = [fx * span * nx, fy * span * ny, fz * span * nz]
              atoms.push({
                key: `${spec.kind}:${s.element}:${round(pos[0])}|${round(pos[1])}|${round(pos[2])}`,
                position: pos,
                radius,
                color,
                label: s.label,
                element: s.element,
                charge: s.charge ?? 0,
                site: group.site,
              })
            }
          }
        }
      }
    }
  })

  const cellEdges: LatticeModel['cellEdges'] = []
  const faceDiagonals: LatticeModel['faceDiagonals'] = []

  // 骨架按整个超胞画：内部共用的棱只画一次，靠同一套去重键处理
  const edgeSeen = new Set<string>()
  const toScene = (gx: number, gy: number, gz: number): [number, number, number] => [
    (gx / nx - 0.5) * span * nx,
    (gy / ny - 0.5) * span * ny,
    (gz / nz - 0.5) * span * nz,
  ]
  const pushEdge = (
    a: [number, number, number],
    b: [number, number, number],
    bucket = cellEdges,
  ) => {
    const key = [...a, ...b].map((v) => round(v)).join(',')
    const alt = [...b, ...a].map((v) => round(v)).join(',')
    if (edgeSeen.has(key) || edgeSeen.has(alt)) return
    edgeSeen.add(key)
    bucket.push([a, b])
  }

  const faceDiag: [[number, number, number], [number, number, number]][] = []
  for (const f of FACES) {
    const zero = f.findIndex((v) => v === 0)
    const one = f.findIndex((v) => v === 1)
    if (zero < 0 || one < 0) continue
    const a = f.map((_, i) => (i === zero || i === one ? 0 : 0.5)) as [number, number, number]
    const b = f.map((_, i) => (i === zero || i === one ? 1 : 0.5)) as [number, number, number]
    const c = f.map((_, i) => (i === zero || i === one ? 1 : 0.5)) as [number, number, number]
    const d = f.map((_, i) => (i === zero || i === one ? 0 : 0.5)) as [number, number, number]
    faceDiag.push([a, b], [c, d])
  }

  for (let i = 0; i < nx; i += 1) for (let j = 0; j <= ny; j += 1) for (let k = 0; k <= nz; k += 1) {
    cellEdges.push([toScene(i, j, k), toScene(i + 1, j, k)])
  }
  for (let i = 0; i <= nx; i += 1) for (let j = 0; j < ny; j += 1) for (let k = 0; k <= nz; k += 1) {
    cellEdges.push([toScene(i, j, k), toScene(i, j + 1, k)])
  }
  for (let i = 0; i <= nx; i += 1) for (let j = 0; j <= ny; j += 1) for (let k = 0; k < nz; k += 1) {
    cellEdges.push([toScene(i, j, k), toScene(i, j, k + 1)])
  }

  if (spec.kind === 'face-centered-cubic') {
    for (let i = 0; i < nx; i += 1) for (let j = 0; j < ny; j += 1) for (let k = 0; k < nz; k += 1) {
      for (const [a, b] of faceDiag) pushEdge(toScene(a[0] + i, a[1] + j, a[2] + k), toScene(b[0] + i, b[1] + j, b[2] + k), faceDiagonals)
    }
  }

  const facts = FACTS[spec.kind]
  /**
   * 用格位共享比例把「一个晶胞含几个化学式单位」反算出来，和 FACTS 里的教材结论对一下。
   * 对不上就是格位表写错了（比如把棱心当角用），比让人盯着画面数球可靠。
   */
  const particlesPerCell = plan.reduce(
    (total, groups) =>
      total + groups.reduce((sum, g) => sum + g.points.length * SHARE[g.site], 0),
    0,
  )
  return {
    atoms,
    cellEdges,
    faceDiagonals,
    meta: {
      coordination: facts.coordination,
      perCell: facts.perCell,
      perCellDerived: Math.round((particlesPerCell / plan.length) * 100) / 100,
      relation: facts.relation,
      cells,
      aPm: spec.aPm,
    },
  }
}

/** 四套教材常备晶格：金属晶体三种堆积 + 离子晶体 NaCl */
export const LATTICE_PRESETS: Record<string, LatticeSpec> = {
  'cu-fcc': {
    kind: 'face-centered-cubic',
    title: '金属铜 · 面心立方最密堆积',
    formula: 'Cu',
    aPm: 361.5,
    surface: 'metal',
    species: [{ element: 'Cu', label: 'Cu 原子', radiusPm: 127.8 }],
    note: '配位数 12，一个晶胞含 4 个铜原子；面对角线上原子相切，所以 a = 2√2 r。',
  },
  'fe-bcc': {
    kind: 'body-centered-cubic',
    title: '金属铁 · 体心立方堆积',
    formula: 'Fe',
    aPm: 286.65,
    surface: 'metal',
    species: [{ element: 'Fe', label: 'Fe 原子', radiusPm: 123.9 }],
    note: '常温 α-Fe 为体心立方堆积，配位数 8，一个晶胞含 2 个铁原子；体对角线上原子相切，所以 a = 4r / √3。',
  },
  'al-fcc': {
    kind: 'face-centered-cubic',
    title: '金属铝 · 面心立方最密堆积',
    formula: 'Al',
    aPm: 404.95,
    surface: 'metal',
    species: [{ element: 'Al', label: 'Al 原子', radiusPm: 143.2 }],
    note: '铝为面心立方最密堆积，配位数 12，一个晶胞含 4 个铝原子；面对角线上原子相切，所以 a = 2√2 r。',
  },
  'na-bcc': {
    kind: 'body-centered-cubic',
    title: '金属钠 · 体心立方堆积',
    formula: 'Na',
    aPm: 429.1,
    surface: 'metal',
    species: [{ element: 'Na', label: 'Na 原子', radiusPm: 185.8 }],
    note: '配位数 8，一个晶胞含 2 个钠原子；体对角线上相切，所以 a = 4r / √3。',
  },
  'po-sc': {
    kind: 'simple-cubic',
    title: '金属钋 · 简单立方堆积',
    formula: 'Po',
    aPm: 335.9,
    surface: 'metal',
    species: [{ element: 'Po', label: 'Po 原子', radiusPm: 168 }],
    note: '配位数 6，一个晶胞只含 1 个原子，空间利用率最低（52%），教材里唯一的简单立方金属。',
  },
  'nacl': {
    kind: 'rock-salt',
    title: '氯化钠 · 岩盐型离子晶体',
    formula: 'NaCl',
    aPm: 564,
    surface: 'atom',
    species: [
      { element: 'Cl', label: 'Cl⁻', radiusPm: 181, charge: -1 },
      { element: 'Na', label: 'Na⁺', radiusPm: 102, charge: +1 },
    ],
    note: 'Cl⁻ 做面心立方最密堆积，Na⁺ 填满全部八面体空隙；两种离子配位数都是 6，一个晶胞含 4 个 Na⁺ 与 4 个 Cl⁻。',
  },
}
