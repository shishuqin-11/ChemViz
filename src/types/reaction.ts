/**
 * ChemViz · 化学反应数据契约（ReactionData）
 * 一份 ReactionData 描述一个反应的：方程式、参与物结构、微观过程、知识点、能量变化。
 * 约定：所有跨字段引用都用字符串 id，便于 JSON 直接序列化与后续增删改。
 *   - 物种引用 speciesId，如 "h2o2"
 *   - 原子引用 `${speciesId}:${atomId}`，如 "h2o2:O1"
 *   - 化学键引用 `${speciesId}:${bondId}`，如 "h2o2:O1-O2"
 *   键 / 原子引用指向分子内的定义，实例个数由该物种的 coefficient 决定。
 */

import type { MoleculeData } from './molecule'

/** 反应分类，四种基本反应类型与氧化还原属于不同维度，允许并存 */
export type ReactionCategory =
  | 'combination' // 化合
  | 'decomposition' // 分解
  | 'displacement' // 置换
  | 'metathesis' // 复分解
  | 'redox' // 氧化还原
  | 'acid-base' // 中和 / 酸碱
  | 'precipitation' // 沉淀
  | 'other'

/** 适用学段，用于内容库按教学进度过滤 */
export type GradeLevel = 'junior' | 'senior' | 'both'

/**
 * 物质聚集状态，直接用方程式里的短码（schema v2 起与目录层 State 统一）：
 * s 固 · l 液 · g 气 · aq 水溶液。
 * v1 用的是 solid/liquid/gas/aqueous 长名，迁移由 scripts/upgrade-schema-v2.cjs 完成。
 */
export type MatterState = 's' | 'l' | 'g' | 'aq'

/**
 * 生成物在场景末端该聚成什么形态，交给引擎决定聚合动画。
 * gas 气泡逸出 · liquid 液滴汇聚 · precipitate 絮状沉淀下沉。
 * 只有这三种形态有对应的聚合表现：固相反应里析出的金属块、氧化物块不属于沉淀，
 * 也不该硬套这三个值，留空即可（判据 J2 会抓「该写没写」和「不该写却写」两个方向）。
 */
export type Aggregation = 'gas' | 'liquid' | 'precipitate'

/** 宏观现象，按反应物 / 生成物两段写，右栏与字幕都直接引用这里的原文 */
export interface MacroscopicObservation {
  reactants: string
  products: string
}

/** 微观过程步骤类型 */
export type StepType =
  | 'break' // 断键
  | 'form' // 成键
  | 'rearrange' // 原子重新排布 / 扩散逸出
  | 'ionize' // 电离 / 解离

/** 能量曲线上的点属性 */
export type EnergyPointKind = 'reactant' | 'transition' | 'intermediate' | 'product'

/** 知识点卡片用途分类，决定信息卡片的图标与配色 */
export type KnowledgeCategory =
  | 'concept' // 核心概念
  | 'law' // 规律 / 原理
  | 'classification' // 分类判断
  | 'experiment' // 实验操作与现象
  | 'safety' // 安全提示
  | 'pitfall' // 易错点
  | 'exam' // 考法
  | 'life' // 生活应用

/** 掌握层级，控制卡片在信息面板中的排序与强调程度 */
export type KnowledgeLevel = 'core' | 'important' | 'extension'

export type EnergyUnit = 'kJ/mol' | 'J/mol' | 'kcal/mol'

/** 反应条件，labels 会渲染在方程式箭头上下方 */
export interface ReactionConditions {
  labels: string[]
  catalyst?: string
  temperatureC?: number
  /** 温度区间或定性描述，如 "800~900 ℃"、"常温" */
  temperatureText?: string
  pressureKPa?: number
  solvent?: string
  concentration?: string
  /** 光照、通电等能量输入方式 */
  energyInput?: string
  /** 条件带来的额外限制或对比现象，如「改用氨水沉淀不溶解」 */
  note?: string
}

/** 同一个分子在多实例物种里的单次摆放，用于编排反应物 / 生成物的空间布局 */
export interface SpeciesInstance {
  /** 实例 id，供动画步骤引用 */
  id: string
  /** 分子质心位置，单位与 molecule.units 一致（埃），渲染时与内部坐标一起乘 scale */
  position: number[]
  /** 欧拉角 [x, y, z]，单位度，按 THREE.Euler 的 XYZ 顺序 */
  rotationDeg?: number[]
}

/** 块状金属在反应场景里的晶格表示；preset 的晶胞常数与原子半径由引擎预设表统一给出 */
export interface SpeciesLattice {
  preset: string
  cells?: [number, number, number]
  span?: number
}

/** 参与反应的某种物质：分子结构 + 计量数 + 宏观特征 */
export interface ReactionSpecies {
  /** 本反应内唯一的物种 id，供 process / knowledge / energy 引用 */
  id: string
  /** 化学计量数，同时决定 3D 场景中该分子的实例个数 */
  coefficient: number
  state: MatterState
  /** 生成物末端的聚合形态；仅溶液/气相里真的聚成气泡、液滴、沉淀时才有值 */
  aggregation?: Aggregation
  /** 宏观颜色，如 "#ffffff" 或 "淡黄色" */
  color?: string
  /** 宏观现象描述，如 "产生大量气泡" */
  phenomena?: string
  /** 检验 / 鉴别方法，如 "使带火星木条复燃" */
  testMethod?: string
  molecule: MoleculeData
  /** 该物种团簇的整体摆放位置（单位同 molecule.units）；有 instances 时以 instances 为准 */
  scenePosition?: number[]
  /** 逐个实例的摆放，个数应等于 coefficient */
  instances?: SpeciesInstance[]
  /** 旁观离子：反应前后种类与数目都不变，只用于展示「谁没参与反应」 */
  spectator?: boolean
  /** 水中实际完全电离，但画面按分子结构示意展示；必须同时给出 molecule.modelBoundary */
  ionizesInWater?: boolean
  /** 块状金属的晶格展示；只用于 state=s、单原子、无键的金属单质 */
  lattice?: SpeciesLattice
}

/** 反应过程中的一个微观步骤，按 index 顺序播放 */
export interface ReactionStep {
  id: string
  index: number
  type: StepType
  title: string
  /** 断键 / 成键的叙述文字，直接投在时间轴字幕上 */
  description: string
  /** 本步骤涉及的化学键，如 ["h2o2:O1-O2"] */
  bondRefs?: string[]
  /** 本步骤涉及的原子，用于局部高亮 */
  atomRefs?: string[]
  /** 播放时长（毫秒） */
  durationMs: number
  /** 本步骤吸收（正）或释放（负）的能量，单位同 EnergyProfile */
  energyDelta?: number
}

export interface ReactionProcess {
  /** 一句话概述：断键 → 原子重组 → 成键 */
  summary: string
  steps: ReactionStep[]
}

/** 能量曲线上的采样点 */
export interface EnergyPoint {
  /** 反应进程 0~1，与 process.steps 的时间轴对齐，可做播放头联动 */
  progress: number
  /** 相对反应物的能量值 */
  energy: number
  label: string
  kind: EnergyPointKind
}

/** 一条完整的能量曲线，用于对比有无催化剂两条路径 */
export interface EnergyCurve {
  id: string
  label: string
  /** 同一反应多条曲线时，默认展示哪一条 */
  isDefault?: boolean
  points: EnergyPoint[]
}

/** 键能收支明细，一行一种键 */
export interface BondLedgerEntry {
  /** 被断裂 / 形成的键 */
  bondRef: string
  /** 展示名，如 "O—H" */
  label: string
  role: 'break' | 'form'
  /** 按方程式计量数折算后的键的个数 */
  count: number
  /** 断裂 1 mol 该键吸收的能量 */
  bondEnergy: number
}

export interface EnergyQuantity {
  value: number
  unit: EnergyUnit
  /** 数值基准，如 "1 mol 反应进度（2 mol H₂O₂ 分解）" */
  basis: string
  note?: string
}

/** 能量变化：反应热 + 活化能 + 能量曲线 + 键能收支 */
export interface EnergyProfile {
  flow: 'exothermic' | 'endothermic'
  /** 反应热 ΔH，放热为负 */
  reactionHeat: EnergyQuantity
  activationEnergy: {
    /** 无催化剂时正反应活化能 */
    uncatalyzed: EnergyQuantity
    /** 使用催化剂后的正反应活化能 */
    catalyzed?: EnergyQuantity
    /** 逆反应活化能，用于讲 ΔH = Ea(正) − Ea(逆) */
    reverse?: EnergyQuantity
  }
  curves: EnergyCurve[]
  bondLedger?: BondLedgerEntry[]
  /** 宏观热现象，如 "锥形瓶壁发烫" */
  observation?: string
  /** 数值来源或口径说明，便于内容审核 */
  source?: string
}

/** 知识点标注，一条对应一张信息卡片 */
/**
 * 动画阶段标识，与引擎 PHASE_STOPS 划出的六段一一对应（顺序即播放顺序）：
 * approach 0-20% · stretch 20-35% · break 35-50% · rearrange 50-70% · form 70-80% · separate 80-100%
 */
export type AnimationPhase =
  | 'approach' // 反应物靠近
  | 'stretch' // 旧键拉伸
  | 'break' // 旧键断裂、原子飞散
  | 'rearrange' // 原子重组
  | 'form' // 新键生长
  | 'separate' // 生成物分离

/**
 * 播放到某阶段时在场景上弹出的一句话旁白。
 * 讲解的完整口径仍写在同一条 knowledge 的 body 里，气泡只负责「此刻该注意什么」，
 * 所以正文要短（建议 ≤ 40 字），并且必须与本文件的 energy / bondLedger 数值一致。
 */
export interface KnowledgeBubble {
  phase: AnimationPhase
  text: string
}

export interface KnowledgeNote {
  id: string
  title: string
  /** 卡片正文，可含换行 */
  body: string
  category: KnowledgeCategory
  level: KnowledgeLevel
  /** 关联学段；缺省表示两个学段都展示 */
  grade?: GradeLevel
  /** 卡片被选中时，3D 场景要高亮什么 */
  anchor?: {
    speciesId?: string
    bondRefs?: string[]
    atomRefs?: string[]
    stepId?: string
  }
  /** 本卡片在哪些动画阶段开口说话；缺省时前端用通用的「断键吸热 / 成键放热」兜底 */
  bubbles?: KnowledgeBubble[]
  /** 关联的其他知识点 id，用于卡片间的跳转 */
  relatedIds?: string[]
}

/** 一个化学反应的完整数据 */
export interface ReactionData {
  schemaVersion: number
  id: string
  name: string
  /** 反应方程式，下标与箭头用 Unicode 字符，如 "2H₂O₂ → 2H₂O + O₂↑" */
  equation: string
  /** 初中口径的文字表达式，如 "氢气 + 氧气 →(点燃) 水" */
  wordEquation?: string
  /** 高中口径的热化学方程式，需标注聚集状态与 ΔH */
  thermochemicalEquation?: string
  /**
   * 离子方程式，仅溶液中的复分解 / 氧化还原反应需要。
   * 可选字段，规范位置固定在 wordEquation 之后（verify-reaction-data.cjs 的 A1 按此核对顺序）；
   * 固相与非水相反应（如 CaCO₃ 高温分解、铝热反应）教材口径下没有离子方程式，不要编造，
   * 判据 G2 会同时抓「该写却漏写」和「不该写却硬写」两个方向。
   */
  ionicEquation?: string
  description: string
  /**
   * 宏观现象（schema v2 起必填）。规范位置固定在 description 之后，
   * verify-reaction-data.cjs 的 A1 按 reference 文件的字段序核对，A6 再查两段都不许留空。
   * 写的是「眼睛看得见的」：颜色、气泡、沉淀、液滴、放热——不含微观解释。
   */
  macroscopic: MacroscopicObservation
  categories: ReactionCategory[]
  grade: GradeLevel
  tags?: string[]
  conditions: ReactionConditions
  reversible: boolean
  reactants: ReactionSpecies[]
  products: ReactionSpecies[]
  process: ReactionProcess
  knowledge: KnowledgeNote[]
  energy: EnergyProfile
}
