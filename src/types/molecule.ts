/**
 * ChemViz · 分子结构数据契约
 * 与 src/data/water.json 一一对应，反应数据里的反应物 / 生成物直接复用本结构。
 */

/** 长度单位：angstrom = 埃（分子内部几何），scene = 场景单位（摆放位置） */
export type LengthUnit = 'angstrom' | 'scene'

/**
 * 分子结构的缺省渲染参数。
 * 这里只有尺寸，没有颜色：配色唯一真源是 src/engine/elements.ts 的全局元素表，
 * 数据里再写一份颜色就会出现「同一元素三种色」和「改了全局表画面不动」。
 */
export interface RenderDefaults {
  radius?: number
}

export interface MoleculeAtom {
  /** 分子内唯一 id，如 O1、H2；bonds 与反应步骤都用它引用原子 */
  id: string
  /** 元素符号，如 H、O、Cu；渲染取色只认它 + charge */
  element: string
  /** 中文名，用于信息卡片与悬浮提示 */
  label?: string
  /** 坐标 [x, y, z]，单位见 MoleculeData.units */
  position: number[]
  radius?: number
  /** 氧化数，用于氧化还原反应的高亮与化合价标注 */
  oxidationState?: number
  /** 离子所带电荷数（带符号），中性原子为 0；仅离子物种需要，带电时先查物种配色白名单 */
  charge?: number
}

/** 键的类型与线型：取值集合由 verify-reaction-data.cjs 的 I1 判据守住，不许自造 */
export type BondType = 'covalent' | 'ionic' | 'coordinate'
export type BondStyle = 'solid' | 'dashed'

export interface MoleculeBond {
  /** 建议用两端原子 id 命名，如 "O1-H1"，反应侧以 `${物种id}:${键id}` 引用 */
  id: string
  /** 两端原子 id，[起点, 终点] */
  atoms: string[]
  /** 键级：1 单键、2 双键、3 三键 */
  order?: number
  /**
   * 键的类型（schema v2 起与 style 成对必填）：
   * covalent 共价键 · ionic 离子键（活泼金属与非金属之间，画成虚线表示静电结合）·
   * coordinate 配位键（一方孤对、一方空轨道）。
   * 判据 I2 按两端元素类别卡这条：两个都是非金属只能 covalent/coordinate，
   * 一金属一非金属只能 ionic——想标 covalent 就得先证明它不是离子化合物。
   */
  type?: BondType
  /** 渲染线型：covalent 用实线，ionic / coordinate 用虚线（判据 I3 卡这个对应关系） */
  style?: BondStyle
  /** 键长（埃），用于校验坐标是否自洽与键能表匹配 */
  length?: number
  radius?: number
}

export interface MoleculeData {
  schemaVersion?: number
  id: string
  name: string
  /** 分子式，下标用普通数字，如 H2O2 */
  formula: string
  description?: string
  units?: LengthUnit
  /** 特征键角，用于把分子摆正与口径统一的说明文字 */
  bondAngleDegrees?: number
  /** 物种所带净电荷（离子为 +n / −n，中性为 0），用于校验原子 charge 之和 */
  netCharge?: number
  /** 结构示意的模型边界；用于强酸等在水中实际以离子存在的物种，必须随画面显示 */
  modelBoundary?: string
  resonance?: {
    label: string
    forms: string[]
    note: string
  }
  atomDefaults?: RenderDefaults
  bondDefaults?: RenderDefaults
  atoms: MoleculeAtom[]
  bonds: MoleculeBond[]
}
