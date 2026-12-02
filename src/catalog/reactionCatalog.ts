import h2CombustionJson from '@/data/reaction_h2_o2.json'
import h2o2DecompositionJson from '@/data/reaction_template.json'
import feCombustionJson from '@/data/reaction_fe_o2.json'
import cCombustionJson from '@/data/reaction_c_o2.json'
import ch4CombustionJson from '@/data/reaction_ch4_o2.json'
import znAcidJson from '@/data/reaction_zn_h2so4.json'
import neutralizationJson from '@/data/reaction_hcl_naoh.json'
import caco3CalcinationJson from '@/data/reaction_caco3_calcination.json'
import fecl3NaohJson from '@/data/reaction_fecl3_naoh.json'
import thermiteJson from '@/data/reaction_al_fe2o3.json'
import feCuSo4Json from '@/data/reaction_fe_cuso4.json'
import cuso4NaohJson from '@/data/reaction_cuso4_naoh.json'
import waterElectrolysisJson from '@/data/reaction_water_electrolysis.json'
import carbonCuOJson from '@/data/reaction_carbon_cuo.json'
import caco3HClJson from '@/data/reaction_caco3_hcl.json'
import coFe2O3Json from '@/data/reaction_co_fe2o3.json'
import sodiumWaterJson from '@/data/reaction_na_h2o.json'
import aluminumNaohJson from '@/data/reaction_al_naoh.json'
import ironSteamJson from '@/data/reaction_fe_steam.json'
import copperNitricJson from '@/data/reaction_cu_dilute_hno3.json'
import acetateHydrolysisJson from '@/data/reaction_acetate_hydrolysis.json'
import haberProcessJson from '@/data/reaction_haber_process.json'
import copperSulfuricJson from '@/data/reaction_cu_conc_h2so4.json'
import thiosulfateAcidJson from '@/data/reaction_na2s2o3_h2so4.json'
import calciumHypochloriteJson from '@/data/reaction_caclo2_hcl.json'
import esterificationJson from '@/data/reaction_esterification.json'
import sulfurCombustionJson from '@/data/reaction_s_o2.json'
import magnesiumCombustionJson from '@/data/reaction_mg_o2.json'
import hydrogenCopperOxideJson from '@/data/reaction_h2_cuo.json'
import sulfurDioxideOxidationJson from '@/data/reaction_so2_o2.json'
import zincCopperSulfateJson from '@/data/reaction_zn_cuso4.json'
import magnesiumHydrochloricJson from '@/data/reaction_mg_hcl.json'
import sodiumCarbonateHydrochloricJson from '@/data/reaction_na2co3_hcl.json'
import calciumOxideWaterJson from '@/data/reaction_cao_h2o.json'
import sodiumBicarbonateHeatJson from '@/data/reaction_nahco3_heat.json'
import potassiumPermanganateHeatJson from '@/data/reaction_kmno4_heat.json'
import potassiumChlorateHeatJson from '@/data/reaction_kclo3_heat.json'
import nitricOxideOxidationJson from '@/data/reaction_no_o2.json'
import nitrogenDioxideWaterJson from '@/data/reaction_no2_h2o.json'
import ammoniaOxidationJson from '@/data/reaction_nh3_o2.json'
import type { ReactionData } from '@/types/reaction'

/**
 * ChemViz · 反应目录数据（首页列表与详情页共用）
 * ------------------------------------------------------------
 * 从布局原型里抽出：反应库里每条只存「化学式 + 计量数」，
 * 展示用的下标、分子量、方程式文本都由这里的纯函数实时生成，避免手抄出错。
 */

export type Grade = 'junior' | 'senior'
export type CatKey =
  | 'combination'
  | 'decomposition'
  | 'displacement'
  | 'metathesis'
  | 'redox'
  | 'ion-hydrolysis'
  | 'reversible'
export type State = 'g' | 'l' | 's' | 'aq' | 'ion'

export interface Species {
  /** SUBSTANCES 的键，ASCII 化学式，可直接算分子量 */
  f: string
  /** 化学计量数 */
  c?: number
  /** 方程式里的箭头标记 */
  m?: '↑' | '↓'
}

export interface Knowledge {
  title: string
  body: string
  tag: '概念' | '规律' | '实验' | '易错' | '考法' | '拓展'
}

export interface ProtoReaction {
  id: string
  name: string
  grade: Grade
  cats: CatKey[]
  typeLabel: string
  condition: string
  lhs: Species[]
  rhs: Species[]
  arrow?: '→' | '⇌'
  /** 场景分阶段标签，缺省用 DEFAULT_PHASES */
  phases?: string[]
  /** 目录摘要能量；展示与曲线以 ReactionData.energy 为真源 */
  heat?: { text: string; flow: 'exothermic' | 'endothermic' }
  knowledge?: Knowledge[]
  /** 已有结构化 JSON 数据的反应，右侧卡片会标注来源 */
  dataFile?: string
}

type CatalogReaction = ProtoReaction & { dataFile: string }

export const CATALOG: Record<CatKey, { label: string; chip: string }> = {
  combination: { label: '化合', chip: 'bg-sky-500/15 text-sky-300 ring-sky-500/30' },
  decomposition: { label: '分解', chip: 'bg-cyan-500/15 text-cyan-300 ring-cyan-500/30' },
  displacement: { label: '置换', chip: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30' },
  metathesis: { label: '复分解', chip: 'bg-violet-500/15 text-violet-300 ring-violet-500/30' },
  redox: { label: '氧化还原', chip: 'bg-amber-500/15 text-amber-300 ring-amber-500/30' },
  'ion-hydrolysis': { label: '电离水解', chip: 'bg-fuchsia-500/15 text-fuchsia-300 ring-fuchsia-500/30' },
  reversible: { label: '可逆平衡', chip: 'bg-rose-500/15 text-rose-300 ring-rose-500/30' },
}

export const GRADE_LABEL: Record<Grade, string> = { junior: '初中', senior: '高中' }

export const STATE_META: Record<State, { label: string; dot: string }> = {
  g: { label: '气态', dot: 'bg-cyan-400' },
  l: { label: '液态', dot: 'bg-sky-400' },
  s: { label: '固态', dot: 'bg-slate-400' },
  aq: { label: '溶液', dot: 'bg-violet-400' },
  ion: { label: '离子', dot: 'bg-fuchsia-400' },
}

/** 相对原子质量，取教材常用值 */
const ATOMIC: Record<string, number> = {
  H: 1.008, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Na: 22.99, Mg: 24.305,
  Al: 26.982, S: 32.06, Cl: 35.45, K: 39.098, Ca: 40.078, Mn: 54.938, Fe: 55.845,
  Cu: 63.546, Zn: 65.38, Ba: 137.327, Ag: 107.868, I: 126.904,
}

export const SUBSTANCES: Record<string, { n: string; s: State; color?: string }> = {
  H2: { n: '氢气', s: 'g', color: '无色' },
  O2: { n: '氧气', s: 'g', color: '无色' },
  H2O: { n: '水', s: 'l', color: '无色' },
  H2O2: { n: '过氧化氢', s: 'aq', color: '无色' },
  Fe: { n: '铁', s: 's', color: '银白色（铁粉黑色）' },
  Fe3O4: { n: '四氧化三铁', s: 's', color: '黑色' },
  Fe2O3: { n: '氧化铁', s: 's', color: '红棕色' },
  FeCl3: { n: '氯化铁', s: 'aq', color: '黄色' },
  'Fe(OH)3': { n: '氢氧化铁', s: 's', color: '红褐色絮状' },
  FeSO4: { n: '硫酸亚铁', s: 'aq', color: '浅绿色' },
  CuO: { n: '氧化铜', s: 's', color: '黑色' },
  Cu: { n: '铜', s: 's', color: '紫红色' },
  CuSO4: { n: '硫酸铜', s: 'aq', color: '蓝色' },
  'Cu(OH)2': { n: '氢氧化铜', s: 's', color: '蓝色絮状' },
  'Cu(NO3)2': { n: '硝酸铜', s: 'aq', color: '蓝色' },
  C: { n: '木炭', s: 's', color: '黑色' },
  CH4: { n: '甲烷', s: 'g', color: '无色' },
  CO2: { n: '二氧化碳', s: 'g', color: '无色' },
  CO: { n: '一氧化碳', s: 'g', color: '无色' },
  Zn: { n: '锌粒', s: 's', color: '银白色' },
  H2SO4: { n: '稀硫酸', s: 'aq', color: '无色' },
  ZnSO4: { n: '硫酸锌', s: 'aq', color: '无色' },
  CaCO3: { n: '碳酸钙', s: 's', color: '白色' },
  CaO: { n: '氧化钙（生石灰）', s: 's', color: '白色' },
  HCl: { n: '稀盐酸', s: 'aq', color: '无色' },
  CaCl2: { n: '氯化钙', s: 'aq', color: '无色' },
  NaOH: { n: '氢氧化钠', s: 'aq', color: '无色' },
  NaCl: { n: '氯化钠', s: 'aq', color: '无色' },
  Na2SO4: { n: '硫酸钠', s: 'aq', color: '无色' },
  Na: { n: '金属钠', s: 's', color: '银白色' },
  Al: { n: '铝片', s: 's', color: '银白色' },
  Al2O3: { n: '氧化铝', s: 's', color: '白色' },
  NaAlO2: { n: '偏铝酸钠', s: 'aq', color: '无色' },
  HNO3: { n: '稀硝酸', s: 'aq', color: '无色' },
  NO: { n: '一氧化氮', s: 'g', color: '无色' },
  NO2: { n: '二氧化氮', s: 'g', color: '红棕色' },
  'Ca(ClO)2': { n: '次氯酸钙', s: 's', color: '白色' },
  HClO: { n: '次氯酸', s: 'aq', color: '无色' },
  Na2S2O3: { n: '硫代硫酸钠', s: 'aq', color: '无色' },
  S: { n: '硫', s: 's', color: '淡黄色' },
  SO2: { n: '二氧化硫', s: 'g', color: '无色' },
  N2: { n: '氮气', s: 'g', color: '无色' },
  NH3: { n: '氨气', s: 'g', color: '无色' },
  Mg: { n: '镁', s: 's', color: '银白色' },
  MgO: { n: '氧化镁', s: 's', color: '白色' },
  MgCl2: { n: '氯化镁', s: 'aq', color: '无色' },
  SO3: { n: '三氧化硫', s: 'g', color: '无色' },
  Na2CO3: { n: '碳酸钠', s: 'aq', color: '无色' },
  NaHCO3: { n: '碳酸氢钠', s: 's', color: '白色' },
  'Ca(OH)2': { n: '氢氧化钙', s: 's', color: '白色' },
  KMnO4: { n: '高锰酸钾', s: 's', color: '深紫色' },
  K2MnO4: { n: '锰酸钾', s: 's', color: '绿色' },
  MnO2: { n: '二氧化锰', s: 's', color: '黑色' },
  KClO3: { n: '氯酸钾', s: 's', color: '白色' },
  KCl: { n: '氯化钾', s: 's', color: '白色' },
  CH3COOH: { n: '乙酸', s: 'aq', color: '无色' },
  C2H5OH: { n: '乙醇', s: 'l', color: '无色' },
  CH3COOC2H5: { n: '乙酸乙酯', s: 'l', color: '无色油状' },
  'CH3COO-': { n: '醋酸根离子', s: 'ion' },
  'H+': { n: '氢离子', s: 'ion' },
  'OH-': { n: '氢氧根离子', s: 'ion' },
}

export const DEFAULT_PHASES = ['反应物', '断键', '原子重组', '成键', '生成物']

export const REACTIONS = [
  {
    id: 'h2-o2-combustion',
    name: '氢气在空气（氧气）中燃烧',
    grade: 'junior',
    cats: ['combination', 'redox'],
    typeLabel: '化合反应 · 氧化还原反应 · 放热',
    condition: '点燃',
    lhs: [{ f: 'H2', c: 2 }, { f: 'O2' }],
    rhs: [{ f: 'H2O', c: 2 }],
    phases: ['H₂、O₂ 分子', 'H—H 断裂', 'O=O 断裂', '形成 O—H', '2 个 H₂O'],
    heat: { text: 'ΔH = −571.6 kJ/mol（液态水）', flow: 'exothermic' },
    knowledge: [
      {
        tag: '考法',
        title: '化合反应与氧化还原反应',
        body: '「多变一」即化合反应，判断只看物质种数变化。本反应氢从 0 价升到 +1、氧从 0 价降到 −2，同时又是氧化还原反应——两套分类是不同维度。',
      },
      {
        tag: '规律',
        title: '断键吸热，成键放热',
        body: '断键吸收 2×436 + 496 = 1368 kJ，成键释放 4×463 = 1852 kJ，净放出 484 kJ（气态水）；水蒸气再液化放热 88 kJ，合计约 572 kJ。',
      },
      {
        tag: '易错',
        title: '点燃不是催化剂',
        body: '点燃提供活化能，使分子活化，它既不能降低活化能，也不能改变 ΔH 和生成物的量。现象只能说「烧杯内壁出现水雾」，不能直接说生成了水。',
      },
    ],
    dataFile: 'src/data/reaction_h2_o2.json',
  },
  {
    id: 'h2o2-decomposition',
    name: '过氧化氢分解制氧气',
    grade: 'junior',
    cats: ['decomposition', 'redox'],
    typeLabel: '分解反应 · 催化反应',
    condition: 'MnO₂ 催化',
    lhs: [{ f: 'H2O2', c: 2 }],
    rhs: [{ f: 'H2O', c: 2 }, { f: 'O2', m: '↑' }],
    phases: ['H₂O₂ 溶液', 'O—O 断裂', 'O—H 断裂', '形成 O=O', 'O₂ 逸出'],
    heat: { text: 'ΔH = −204 kJ（键能收支估算）', flow: 'exothermic' },
    knowledge: [
      {
        tag: '概念',
        title: '催化剂「一变二不变」',
        body: '催化剂改变速率，而本身的质量和化学性质在反应前后不变。不加 MnO₂ 时 H₂O₂ 也在分解，只是慢到看不见气泡。',
      },
      {
        tag: '概念',
        title: '为什么先断 O—O 键',
        body: 'O—O 键能只有 146 kJ/mol，远低于 O—H 的 463 kJ/mol，所以过氧骨架最脆弱，这也是 H₂O₂ 具备强氧化性的结构原因。',
      },
      {
        tag: '实验',
        title: '氧气的检验',
        body: '排水法收集一试管气体，伸入带火星的木条，木条复燃说明是氧气。加催化剂后气泡变快，但收集到的氧气体积不变。',
      },
    ],
    dataFile: 'src/data/reaction_template.json',
  },
  {
    id: 'water-electrolysis',
    name: '电解水',
    grade: 'junior',
    cats: ['decomposition', 'redox'],
    typeLabel: '分解反应',
    condition: '通电',
    lhs: [{ f: 'H2O', c: 2 }],
    rhs: [{ f: 'H2', c: 2, m: '↑' }, { f: 'O2', m: '↑' }],
    knowledge: [
      {
        tag: '实验',
        title: '正氧负氢、氢二氧一',
        body: '正极产生氧气、负极产生氢气，体积比约 1:2；氧气使带火星木条复燃，氢气能燃烧呈淡蓝色火焰。结论：水由氢、氧两种元素组成。',
      },
    ],
    dataFile: 'src/data/reaction_water_electrolysis.json',
  },
  {
    id: 'fe-o2-combustion',
    name: '铁丝在氧气中燃烧',
    grade: 'junior',
    cats: ['combination', 'redox'],
    typeLabel: '化合反应 · 氧化还原反应 · 放热',
    condition: '点燃',
    lhs: [{ f: 'Fe', c: 3 }, { f: 'O2', c: 2 }],
    rhs: [{ f: 'Fe3O4' }],
    phases: ['Fe、O₂ 分散', 'O=O 断裂', '电子转移', 'Fe₃O₄ 堆积', '黑色固体落下'],
    heat: { text: 'ΔH = −1118.4 kJ/mol（3 mol Fe）', flow: 'exothermic' },
    knowledge: [
      {
        tag: '实验',
        title: '「火星四射」的正确操作',
        body: '细铁丝绕成螺旋状、下端系一根火柴引燃，由上而下缓慢伸入集气瓶；瓶底放少量水或铺一层细沙，防止高温熔融物溅落炸裂瓶底。产物是黑色的 Fe₃O₄。',
      },
      {
        tag: '易错',
        title: '铁丝在空气中不能燃烧',
        body: '空气中氧气浓度不足，铁丝只能红热，纯氧中才剧烈燃烧、火星四射——现象与氧气浓度有关。也不要写成生成 Fe₂O₃ 或 FeO：3Fe + 2O₂ 点燃生成 Fe₃O₄。',
      },
    ],
    dataFile: 'src/data/reaction_fe_o2.json',
  },
  {
    id: 'c-o2-combustion',
    name: '木炭在氧气中燃烧',
    grade: 'junior',
    cats: ['combination', 'redox'],
    typeLabel: '化合反应 · 氧化还原反应 · 放热',
    condition: '点燃',
    lhs: [{ f: 'C' }, { f: 'O2' }],
    rhs: [{ f: 'CO2' }],
    phases: ['C、O₂ 混合', 'O=O 断裂', 'C—C 破坏', '形成 C=O', 'CO₂ 逸出'],
    heat: { text: 'ΔH = −393.5 kJ/mol（石墨）', flow: 'exothermic' },
    knowledge: [
      {
        tag: '规律',
        title: '氧气足与不足，产物不同',
        body: 'O₂ 充足时 C + O₂ → CO₂，不足时 2C + O₂ → 2CO；CO 还能继续燃烧，所以煤炉口常见蓝色火焰。含碳燃料燃烧不充分会产生炭黑（浓烟）或有毒的 CO。',
      },
      {
        tag: '考法',
        title: '固体单质为什么不画化学键',
        body: '铁、锌、木炭等固态单质在微观示意中用单个球体代表原子：金属晶体、原子晶体里的键是整块晶格，逐个画既不现实也无教学价值。配平只看原子种类与个数，反应前后不变即质量守恒。',
      },
    ],
    dataFile: 'src/data/reaction_c_o2.json',
  },
  {
    id: 'ch4-o2-combustion',
    name: '甲烷在氧气中燃烧',
    grade: 'junior',
    cats: ['redox'],
    typeLabel: '氧化反应（不属于四种基本反应类型）· 放热',
    condition: '点燃（验纯后）',
    lhs: [{ f: 'CH4' }, { f: 'O2', c: 2 }],
    rhs: [{ f: 'CO2' }, { f: 'H2O', c: 2 }],
    phases: ['CH₄ 正四面体', 'C—H 断裂', 'O=O 断裂', '形成 C=O 与 O—H', 'CO₂ 与 H₂O'],
    heat: { text: 'ΔH = −890.3 kJ/mol（液态水）', flow: 'exothermic' },
    knowledge: [
      {
        tag: '概念',
        title: '甲烷是正四面体，不是平面正方形',
        body: 'C 在中心，4 个 H 位于正四面体顶点，键角 109°28′。若 CH₄ 是平面正方形，二氯代物应有邻位、对位两种结构，而二氯甲烷实际只有一种，这是正四面体最有力的实验证据。',
      },
      {
        tag: '实验',
        title: '燃烧产物的检验与验纯',
        body: '干冷烧杯内壁出现水雾说明生成水，倒入澄清石灰水变浑浊说明生成 CO₂。甲烷在空气中的爆炸极限约 5%~15%，点燃任何可燃性气体前都必须验纯。',
      },
      {
        tag: '考法',
        title: '键能法与生成焓法为什么差 84 kJ',
        body: '键能法按断键 2644、成键 3450 估算得 −806 kJ，算的是气态水；生成焓法 [−393.5 + 2×(−285.8)] − (−74.8) = −890.3 kJ 对应液态水。两者相差约 88 kJ 是 2 mol 水的液化热，其余偏差来自键能是平均值。',
      },
    ],
    dataFile: 'src/data/reaction_ch4_o2.json',
  },
  {
    id: 'carbon-cuo',
    name: '木炭还原氧化铜',
    grade: 'junior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应',
    condition: '高温',
    lhs: [{ f: 'C' }, { f: 'CuO', c: 2 }],
    rhs: [{ f: 'Cu', c: 2 }, { f: 'CO2', m: '↑' }],
    dataFile: 'src/data/reaction_carbon_cuo.json',
  },
  {
    id: 'zn-h2so4-displacement',
    name: '锌与稀硫酸反应（实验室制氢气）',
    grade: 'junior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应 · 氧化还原反应',
    condition: '常温',
    lhs: [{ f: 'Zn' }, { f: 'H2SO4' }],
    rhs: [{ f: 'ZnSO4' }, { f: 'H2', m: '↑' }],
    phases: ['Zn、H⁺、SO₄²⁻', '硫酸电离', 'Zn 失电子', '形成 H—H', 'H₂ 逸出'],
    heat: { text: 'ΔH = −153.9 kJ/mol', flow: 'exothermic' },
    knowledge: [
      {
        tag: '实验',
        title: '制氢气为什么选锌与稀硫酸',
        body: '锌粒速率平稳、易于收集；镁太活泼、铁太慢。浓硫酸与硝酸有强氧化性，与锌反应生成 SO₂ 或 NO、NO₂ 而不是 H₂。可用排水法或向下排空气法收集，点燃前必须验纯。',
      },
      {
        tag: '规律',
        title: '离子方程式里谁是旁观者',
        body: '真正反应的是 Zn + 2H⁺ → Zn²⁺ + H₂↑，SO₄²⁻ 前后不变，是旁观离子。数据里把它标为 spectator，3D 场景两侧原样出现，对应「拆成离子、删去旁观者」这一步。',
      },
    ],
    dataFile: 'src/data/reaction_zn_h2so4.json',
  },
  {
    id: 'hcl-naoh-neutralization',
    name: '盐酸与氢氧化钠的中和反应',
    grade: 'junior',
    cats: ['metathesis'],
    typeLabel: '复分解反应 · 中和放热',
    condition: '常温（稀溶液，滴入酚酞）',
    lhs: [{ f: 'HCl' }, { f: 'NaOH' }],
    rhs: [{ f: 'NaCl' }, { f: 'H2O' }],
    phases: ['四种离子游离', '酸碱电离', '离子碰撞', 'H⁺ + OH⁻ 结合', 'NaCl 溶液 + H₂O'],
    heat: { text: '中和热 ΔH = −57.3 kJ/mol（1 mol 液态水）', flow: 'exothermic' },
    knowledge: [
      {
        tag: '概念',
        title: '中和反应的实质是 H⁺ + OH⁻ → H₂O',
        body: 'Na⁺ 与 Cl⁻ 在溶液中始终游离，反应前后没有变化。所以任何强酸与强碱的稀溶液中和，实质都是同一个离子方程式；改用 H₂SO₄ 与 KOH，只要生成 1 mol 液态水，中和热数值相同。',
      },
      {
        tag: '易错',
        title: '酚酞褪色不等于恰好中和',
        body: '向滴有酚酞的 NaOH 溶液中加稀盐酸，红色褪到无色只说明碱被消耗完，此时可能恰好中和，也可能酸已过量。要确认终点需补滴 NaOH 看是否复红，或用 pH 试纸测定。',
      },
      {
        tag: '实验',
        title: '中和热测定让碱稍过量',
        body: '用泡沫塑料保温杯减少散热，读取混合后的最高温度。为保证盐酸完全反应常让 NaOH 稍过量。强酸强碱稀溶液中和热约 57.3 kJ/mol；弱酸弱碱因电离吸热、浓溶液因稀释热都会偏离该值。',
      },
    ],
    dataFile: 'src/data/reaction_hcl_naoh.json',
  },
  {
    id: 'fe-cuso4',
    name: '铁与硫酸铜溶液（湿法炼铜）',
    grade: 'junior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应',
    condition: '常温',
    lhs: [{ f: 'Fe' }, { f: 'CuSO4' }],
    rhs: [{ f: 'FeSO4' }, { f: 'Cu' }],
    phases: ['Fe、Cu²⁺、SO₄²⁻', '硫酸铜电离', 'Fe 失 2e⁻', 'Cu²⁺ 得 2e⁻', '铜析出 + FeSO₄'],
    heat: { text: 'ΔH = −153.9 kJ/mol', flow: 'exothermic' },
    knowledge: [
      {
        tag: '考法',
        title: '铁只被氧化到 +2 价',
        body: '产物是浅绿色的 FeSO₄ 而不是 Fe³⁺：Cu²⁺ 氧化性不足，只有 Cl₂ 等才能把铁氧化到 +3。写成 Fe³⁺ 会让得失电子、电荷守恒同时错掉。',
      },
      {
        tag: '易错',
        title: '铜后面不标 ↓',
        body: '反应物铁本身就是固体，析出的铜附着在铁钉表面，按「反应物里没有、生成物里才出现」的规则不标 ↓；现象应说「表面覆盖一层紫红色固体」，不能说生成红色沉淀。',
      },
      {
        tag: '实验',
        title: '差量法：固体 +8 g、溶液 −8 g',
        body: '每溶解 1 mol Fe（56 g）析出 1 mol Cu（64 g），固体增重 8 g、溶液减重 8 g，同时转移 2 mol 电子。波尔多液不能用铁桶盛放，正是这个反应。',
      },
    ],
    dataFile: 'src/data/reaction_fe_cuso4.json',
  },
  {
    id: 'caco3-hcl',
    name: '大理石与稀盐酸反应',
    grade: 'junior',
    cats: ['metathesis'],
    typeLabel: '复分解反应',
    condition: '常温',
    lhs: [{ f: 'CaCO3' }, { f: 'HCl', c: 2 }],
    rhs: [{ f: 'CaCl2' }, { f: 'H2O' }, { f: 'CO2', m: '↑' }],
    dataFile: 'src/data/reaction_caco3_hcl.json',
  },
  {
    id: 'caco3-calcination',
    name: '高温煅烧石灰石（碳酸钙分解）',
    grade: 'junior',
    cats: ['decomposition'],
    typeLabel: '分解反应 · 吸热反应 · 非氧化还原',
    condition: '高温（石灰窑约 900 ℃）',
    lhs: [{ f: 'CaCO3' }],
    rhs: [{ f: 'CaO' }, { f: 'CO2', m: '↑' }],
    phases: ['CaCO₃ 晶格', 'C—O 断裂', 'CO₂ 单元成形', '形成 C=O', 'CaO + CO₂↑'],
    heat: { text: 'ΔH = +177.8 kJ/mol（吸热）', flow: 'endothermic' },
    knowledge: [
      {
        tag: '概念',
        title: '分解反应「一变多」',
        body: '判断只看物质种数变化。反应前后 Ca 恒为 +2、C 恒为 +4、O 恒为 −2，没有化合价升降，所以它虽是分解反应却不属于氧化还原反应。',
      },
      {
        tag: '规律',
        title: '吸热反应的能量曲线',
        body: '生成物总能量高于反应物，曲线终点比起点高。ΔH = 生成焓相减：−635.6 + (−393.511) − (−1206.87) = +177.8 kJ/mol，必须持续供热才能进行。',
      },
      {
        tag: '易错',
        title: '↑ 标在哪、条件写什么',
        body: '反应物全是固体而生成物出现气体，CO₂ 才标 ↑；条件是「高温」，不是「点燃」也不是催化剂。密闭窑内 CO₂ 排不走时反应会停止甚至逆转。',
      },
    ],
    dataFile: 'src/data/reaction_caco3_calcination.json',
  },
  {
    id: 'cuso4-naoh',
    name: '硫酸铜溶液与氢氧化钠溶液',
    grade: 'junior',
    cats: ['metathesis'],
    typeLabel: '复分解反应 · 沉淀生成',
    condition: '常温',
    lhs: [{ f: 'CuSO4' }, { f: 'NaOH', c: 2 }],
    rhs: [{ f: 'Cu(OH)2', m: '↓' }, { f: 'Na2SO4' }],
    phases: ['四种离子游离', '电离出 Cu²⁺/OH⁻', '离子靠近', 'Cu²⁺ + 2OH⁻ 结合', '蓝色絮状沉淀 + Na₂SO₄ 溶液'],
    heat: { text: 'ΔH = −167.3 kJ/mol（放热）', flow: 'exothermic' },
    knowledge: [
      {
        tag: '实验',
        title: '蓝色絮状沉淀，不是「蓝色氢氧化铜」',
        body: '现象只能说颜色和状态：滴入 NaOH 立即出现蓝色絮状沉淀，振荡不消失，静置后聚团下沉、上层清液接近无色。「生成蓝色的氢氧化铜」把结论混进了现象，是扣分写法。',
      },
      {
        tag: '概念',
        title: '旁观离子让沉淀反应变成一类反应',
        body: 'CuSO₄ 与 NaOH 都完全电离，真正被消耗的只有 1 个 Cu²⁺ 和 2 个 OH⁻；Na⁺、SO₄²⁻ 反应前后种类与数目都不变。删去旁观离子得 Cu²⁺ + 2OH⁻ → Cu(OH)₂↓，改用 CuCl₂ 与 KOH 也是同一个离子方程式。',
      },
      {
        tag: '易错',
        title: '系数 2 来自电荷守恒，铜仍是 +2',
        body: 'Cu²⁺ 带 2 个单位正电荷，需要 2 个 OH⁻ 才电中性，所以 NaOH 前配 2、化学式写成 Cu(OH)₂。全程没有化合价变化（Cu +2、S +6、O −2、H +1、Na +1），它是复分解而不是置换，别和「铁置换铜」搞混。',
      },
      {
        tag: '拓展',
        title: '新制氢氧化铜悬浊液就靠这条反应',
        body: '高中检验醛基用的新制 Cu(OH)₂，正是 CuSO₄ 溶液与过量 NaOH 溶液现配现用；与乙醛共热出现砖红色 Cu₂O。久置会聚沉失活，工业上则用石灰乳制波尔多液。',
      },
    ],
    dataFile: 'src/data/reaction_cuso4_naoh.json',
  },
  {
    id: 'fecl3-naoh-precipitation',
    name: '氯化铁溶液与氢氧化钠溶液（氢氧化铁沉淀）',
    grade: 'senior',
    cats: ['metathesis'],
    typeLabel: '复分解反应 · 离子反应 · 沉淀生成',
    condition: '常温（稀溶液）',
    lhs: [{ f: 'FeCl3' }, { f: 'NaOH', c: 3 }],
    rhs: [{ f: 'Fe(OH)3', m: '↓' }, { f: 'NaCl', c: 3 }],
    phases: ['六种离子游离', '电离出 Fe³⁺/OH⁻', '离子碰撞', 'Fe³⁺ + 3OH⁻ 结合', '红褐色沉淀 + NaCl 溶液'],
    heat: { text: 'ΔH ≈ −85 kJ/mol（估算，放热）', flow: 'exothermic' },
    knowledge: [
      {
        tag: '概念',
        title: '离子反应的实质',
        body: '真正被消耗的只有 1 个 Fe³⁺ 与 3 个 OH⁻，Na⁺、Cl⁻ 反应前后完全相同，是旁观离子。删去旁观离子就得到离子方程式 Fe³⁺ + 3OH⁻ → Fe(OH)₃↓。',
      },
      {
        tag: '易错',
        title: '离子方程式的三守恒检查',
        body: '电荷：左边 +3 + 3×(−1) = 0，右边 0，守恒；原子：Fe 1、O 3、H 3 两边相等。漏写 ↓、把 Fe(OH)₃ 拆成离子、或误写成 Fe²⁺ 都是常见扣分点。',
      },
      {
        tag: '实验',
        title: '沉淀与胶体的一线之差',
        body: '向沸水滴加饱和 FeCl₃ 溶液得到红褐色 Fe(OH)₃ 胶体（透明、有丁达尔效应）；直接与 NaOH 溶液混合得到的是沉淀（静置分层）。两者的写法与现象不能混用。',
      },
    ],
    dataFile: 'src/data/reaction_fecl3_naoh.json',
  },
  {
    id: 'co-fe2o3',
    name: '一氧化碳还原氧化铁（炼铁原理）',
    grade: 'junior',
    cats: ['redox'],
    typeLabel: '氧化还原反应（不属于四种基本反应类型）',
    condition: '高温',
    lhs: [{ f: 'Fe2O3' }, { f: 'CO', c: 3 }],
    rhs: [{ f: 'Fe', c: 2 }, { f: 'CO2', c: 3 }],
    dataFile: 'src/data/reaction_co_fe2o3.json',
  },
  {
    id: 'na-h2o',
    name: '钠与水的反应',
    grade: 'senior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应 · 氧化还原反应',
    condition: '常温（滴入酚酞）',
    lhs: [{ f: 'Na', c: 2 }, { f: 'H2O', c: 2 }],
    rhs: [{ f: 'NaOH', c: 2 }, { f: 'H2', m: '↑' }],
    knowledge: [
      {
        tag: '实验',
        title: '浮、熔、游、响、红',
        body: '钠浮于水面（密度小于水）、熔成闪亮小球（熔点低、反应放热）、四处游动并发出嘶嘶声（生成氢气），滴入酚酞后溶液变红（生成 NaOH）。',
      },
    ],
    dataFile: 'src/data/reaction_na_h2o.json',
  },
  {
    id: 'al-naoh',
    name: '铝与氢氧化钠溶液反应',
    grade: 'senior',
    cats: ['redox'],
    typeLabel: '氧化还原反应（不属于四种基本反应类型）',
    condition: '常温',
    lhs: [{ f: 'Al', c: 2 }, { f: 'NaOH', c: 2 }, { f: 'H2O', c: 2 }],
    rhs: [{ f: 'NaAlO2', c: 2 }, { f: 'H2', c: 3, m: '↑' }],
    dataFile: 'src/data/reaction_al_naoh.json',
  },
  {
    id: 'al-fe2o3-thermite',
    name: '铝热反应（铝还原氧化铁）',
    grade: 'senior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应 · 氧化还原反应（放热极剧烈）',
    condition: '高温（镁条 + KClO₃ 引发）',
    lhs: [{ f: 'Al', c: 2 }, { f: 'Fe2O3' }],
    rhs: [{ f: 'Al2O3' }, { f: 'Fe', c: 2 }],
    phases: ['铝粉 + Fe₂O₃', '破膜引发', '电子转移 6e⁻', '生成 Al₂O₃', '铁水熔落'],
    heat: { text: 'ΔH = −851.5 kJ/mol', flow: 'exothermic' },
    knowledge: [
      {
        tag: '概念',
        title: '既是置换也是氧化还原',
        body: '单质铝置换出单质铁，符合置换反应定义；Al 由 0 升到 +3、Fe 由 +3 降到 0。2 mol Al 失去 6 mol 电子，1 mol Fe₂O₃ 中 2 mol Fe³⁺ 恰好得到 6 mol 电子，得失电子守恒即配平依据。',
      },
      {
        tag: '规律',
        title: '851.5 kJ 从哪里来',
        body: '铝对氧的亲和力远大于铁：ΔH = −1675.7 − (−824.2) = −851.5 kJ/mol。放出的热量足以把铁熔化（Fe 熔点 1535 ℃），所以纸漏斗下接到的是一颗红热的铁。',
      },
      {
        tag: '易错',
        title: '「高温」是条件，不是催化剂',
        body: '镁条与 KClO₃ 是引发剂、反应后被消耗，不能称催化剂；引发后停止供热反应仍自行进行到底，说明它是放热反应。常温下不反应只说明能垒高，不说明 ΔG > 0。',
      },
    ],
    dataFile: 'src/data/reaction_al_fe2o3.json',
  },
  {
    id: 'fe-steam',
    name: '铁与水蒸气反应',
    grade: 'senior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应 · 氧化还原反应',
    condition: '高温（水蒸气）',
    lhs: [{ f: 'Fe', c: 3 }, { f: 'H2O', c: 4 }],
    rhs: [{ f: 'Fe3O4' }, { f: 'H2', c: 4, m: '↑' }],
    dataFile: 'src/data/reaction_fe_steam.json',
  },
  {
    id: 'cu-conc-h2so4',
    name: '铜与浓硫酸反应',
    grade: 'senior',
    cats: ['redox'],
    typeLabel: '氧化还原反应',
    condition: '加热（△）',
    lhs: [{ f: 'Cu' }, { f: 'H2SO4', c: 2 }],
    rhs: [{ f: 'CuSO4' }, { f: 'SO2', m: '↑' }, { f: 'H2O', c: 2 }],
    dataFile: 'src/data/reaction_cu_conc_h2so4.json',
  },
  {
    id: 'cu-dilute-hno3',
    name: '铜与稀硝酸反应',
    grade: 'senior',
    cats: ['redox'],
    typeLabel: '氧化还原反应',
    condition: '常温',
    lhs: [{ f: 'Cu', c: 3 }, { f: 'HNO3', c: 8 }],
    rhs: [{ f: 'Cu(NO3)2', c: 3 }, { f: 'NO', c: 2, m: '↑' }, { f: 'H2O', c: 4 }],
    dataFile: 'src/data/reaction_cu_dilute_hno3.json',
  },
  {
    id: 'caclo2-hcl',
    name: '次氯酸钙与稀盐酸',
    grade: 'senior',
    cats: ['metathesis'],
    typeLabel: '复分解反应（强酸制弱酸）',
    condition: '常温',
    lhs: [{ f: 'Ca(ClO)2' }, { f: 'HCl', c: 2 }],
    rhs: [{ f: 'CaCl2' }, { f: 'HClO', c: 2 }],
    dataFile: 'src/data/reaction_caclo2_hcl.json',
  },
  {
    id: 'na2s2o3-h2so4',
    name: '硫代硫酸钠与稀硫酸',
    grade: 'senior',
    cats: ['redox'],
    typeLabel: '氧化还原反应（硫元素歧化）',
    condition: '常温（记录浑浊时间）',
    lhs: [{ f: 'Na2S2O3' }, { f: 'H2SO4' }],
    rhs: [{ f: 'Na2SO4' }, { f: 'S', m: '↓' }, { f: 'SO2', m: '↑' }, { f: 'H2O' }],
    dataFile: 'src/data/reaction_na2s2o3_h2so4.json',
  },
  {
    id: 'haber-process',
    name: '工业合成氨',
    grade: 'senior',
    cats: ['combination', 'redox', 'reversible'],
    typeLabel: '化合反应 · 可逆反应',
    condition: '高温、高压、催化剂',
    lhs: [{ f: 'N2' }, { f: 'H2', c: 3 }],
    rhs: [{ f: 'NH3', c: 2 }],
    arrow: '⇌',
    dataFile: 'src/data/reaction_haber_process.json',
  },
  {
    id: 'acetate-hydrolysis',
    name: '醋酸电离与醋酸钠水解',
    grade: 'senior',
    cats: ['ion-hydrolysis', 'reversible'],
    typeLabel: '电离 · 水解',
    condition: '常温（水溶液）',
    lhs: [{ f: 'CH3COOH' }],
    rhs: [{ f: 'CH3COO-' }, { f: 'H+' }],
    arrow: '⇌',
    knowledge: [
      {
        tag: '规律',
        title: '弱电解质的电离与盐类水解',
        body: '0.1 mol/L 醋酸 pH 约为 3，说明只部分电离；同浓度醋酸钠溶液 pH 约为 8~9，滴入酚酞呈浅红色，加热后红色加深，因为水解吸热、升温促进水解。',
      },
    ],
    dataFile: 'src/data/reaction_acetate_hydrolysis.json',
  },
  {
    id: 'esterification',
    name: '乙酸乙酯的制取（酯化反应）',
    grade: 'senior',
    cats: ['reversible'],
    typeLabel: '取代反应（酯化）· 可逆反应',
    condition: '浓硫酸、加热',
    lhs: [{ f: 'CH3COOH' }, { f: 'C2H5OH' }],
    rhs: [{ f: 'CH3COOC2H5' }, { f: 'H2O' }],
    arrow: '⇌',
    dataFile: 'src/data/reaction_esterification.json',
  },
  {
    id: 's-o2-combustion',
    name: '硫在氧气中燃烧',
    grade: 'junior',
    cats: ['combination', 'redox'],
    typeLabel: '化合反应 · 氧化还原反应 · 放热',
    condition: '点燃',
    lhs: [{ f: 'S' }, { f: 'O2' }],
    rhs: [{ f: 'SO2' }],
    dataFile: 'src/data/reaction_s_o2.json',
  },
  {
    id: 'mg-o2-combustion',
    name: '镁在氧气中燃烧',
    grade: 'junior',
    cats: ['combination', 'redox'],
    typeLabel: '化合反应 · 氧化还原反应 · 放热',
    condition: '点燃',
    lhs: [{ f: 'Mg', c: 2 }, { f: 'O2' }],
    rhs: [{ f: 'MgO', c: 2 }],
    dataFile: 'src/data/reaction_mg_o2.json',
  },
  {
    id: 'h2-cuo-reduction',
    name: '氢气还原氧化铜',
    grade: 'junior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应 · 氧化还原反应 · 放热',
    condition: '加热',
    lhs: [{ f: 'H2' }, { f: 'CuO' }],
    rhs: [{ f: 'Cu' }, { f: 'H2O' }],
    dataFile: 'src/data/reaction_h2_cuo.json',
  },
  {
    id: 'so2-oxidation',
    name: '二氧化硫催化氧化',
    grade: 'senior',
    cats: ['combination', 'redox', 'reversible'],
    typeLabel: '化合反应 · 可逆反应 · 氧化还原',
    condition: 'V₂O₅ 催化、加热',
    lhs: [{ f: 'SO2', c: 2 }, { f: 'O2' }],
    rhs: [{ f: 'SO3', c: 2 }],
    arrow: '⇌',
    dataFile: 'src/data/reaction_so2_o2.json',
  },
  {
    id: 'zn-cuso4',
    name: '锌置换硫酸铜',
    grade: 'junior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应 · 氧化还原反应',
    condition: '常温',
    lhs: [{ f: 'Zn' }, { f: 'CuSO4' }],
    rhs: [{ f: 'ZnSO4' }, { f: 'Cu' }],
    dataFile: 'src/data/reaction_zn_cuso4.json',
  },
  {
    id: 'mg-hcl',
    name: '镁与稀盐酸反应',
    grade: 'junior',
    cats: ['displacement', 'redox'],
    typeLabel: '置换反应 · 氧化还原反应 · 放热',
    condition: '常温、稀盐酸',
    lhs: [{ f: 'Mg' }, { f: 'HCl', c: 2 }],
    rhs: [{ f: 'MgCl2' }, { f: 'H2', m: '↑' }],
    dataFile: 'src/data/reaction_mg_hcl.json',
  },
  {
    id: 'na2co3-hcl',
    name: '碳酸钠与稀盐酸反应',
    grade: 'junior',
    cats: ['metathesis'],
    typeLabel: '复分解反应 · 离子反应',
    condition: '常温、稀盐酸',
    lhs: [{ f: 'Na2CO3' }, { f: 'HCl', c: 2 }],
    rhs: [{ f: 'NaCl', c: 2 }, { f: 'H2O' }, { f: 'CO2', m: '↑' }],
    dataFile: 'src/data/reaction_na2co3_hcl.json',
  },
  {
    id: 'cao-water',
    name: '生石灰与水反应',
    grade: 'junior',
    cats: ['combination'],
    typeLabel: '化合反应 · 放热反应',
    condition: '常温、少量水',
    lhs: [{ f: 'CaO' }, { f: 'H2O' }],
    rhs: [{ f: 'Ca(OH)2' }],
    dataFile: 'src/data/reaction_cao_h2o.json',
  },
  {
    id: 'nahco3-decomposition',
    name: '碳酸氢钠受热分解',
    grade: 'junior',
    cats: ['decomposition'],
    typeLabel: '分解反应 · 吸热反应',
    condition: '加热',
    lhs: [{ f: 'NaHCO3', c: 2 }],
    rhs: [{ f: 'Na2CO3' }, { f: 'H2O' }, { f: 'CO2' }],
    dataFile: 'src/data/reaction_nahco3_heat.json',
  },
  {
    id: 'kmno4-decomposition',
    name: '高锰酸钾受热制氧气',
    grade: 'junior',
    cats: ['decomposition', 'redox'],
    typeLabel: '分解反应 · 氧化还原反应',
    condition: '加热',
    lhs: [{ f: 'KMnO4', c: 2 }],
    rhs: [{ f: 'K2MnO4' }, { f: 'MnO2' }, { f: 'O2', m: '↑' }],
    dataFile: 'src/data/reaction_kmno4_heat.json',
  },
  {
    id: 'kclo3-decomposition',
    name: '氯酸钾受热制氧气',
    grade: 'junior',
    cats: ['decomposition', 'redox'],
    typeLabel: '分解反应 · 催化反应 · 氧化还原',
    condition: 'MnO₂ 催化、加热',
    lhs: [{ f: 'KClO3', c: 2 }],
    rhs: [{ f: 'KCl', c: 2 }, { f: 'O2', c: 3, m: '↑' }],
    dataFile: 'src/data/reaction_kclo3_heat.json',
  },
  {
    id: 'no-oxidation',
    name: '一氧化氮氧化',
    grade: 'senior',
    cats: ['combination', 'redox'],
    typeLabel: '化合反应 · 氧化还原反应 · 放热',
    condition: '常温',
    lhs: [{ f: 'NO', c: 2 }, { f: 'O2' }],
    rhs: [{ f: 'NO2', c: 2 }],
    dataFile: 'src/data/reaction_no_o2.json',
  },
  {
    id: 'no2-water',
    name: '二氧化氮与水反应',
    grade: 'senior',
    cats: ['redox'],
    typeLabel: '歧化反应 · 氧化还原反应 · 离子反应',
    condition: '常温',
    lhs: [{ f: 'NO2', c: 3 }, { f: 'H2O' }],
    rhs: [{ f: 'HNO3', c: 2 }, { f: 'NO' }],
    dataFile: 'src/data/reaction_no2_h2o.json',
  },
  {
    id: 'nh3-catalytic-oxidation',
    name: '氨的催化氧化',
    grade: 'senior',
    cats: ['redox'],
    typeLabel: '催化氧化 · 氧化还原反应 · 放热',
    condition: 'Pt 催化、加热',
    lhs: [{ f: 'NH3', c: 4 }, { f: 'O2', c: 5 }],
    rhs: [{ f: 'NO', c: 4 }, { f: 'H2O', c: 6 }],
    dataFile: 'src/data/reaction_nh3_o2.json',
  },
] satisfies CatalogReaction[]

/**
 * 已产出 JSON 的反应：id 与 reaction_*.json 里的 id 字段一一对应。
 * JSON 导入会把字面量拓宽成 string，只能在加载边界做一次断言。
 */
export const REACTION_DATA: Record<(typeof REACTIONS)[number]['id'], ReactionData> = {
  'h2-o2-combustion': h2CombustionJson as unknown as ReactionData,
  'h2o2-decomposition': h2o2DecompositionJson as unknown as ReactionData,
  'fe-o2-combustion': feCombustionJson as unknown as ReactionData,
  'c-o2-combustion': cCombustionJson as unknown as ReactionData,
  'ch4-o2-combustion': ch4CombustionJson as unknown as ReactionData,
  'zn-h2so4-displacement': znAcidJson as unknown as ReactionData,
  'hcl-naoh-neutralization': neutralizationJson as unknown as ReactionData,
  'caco3-calcination': caco3CalcinationJson as unknown as ReactionData,
  'fecl3-naoh-precipitation': fecl3NaohJson as unknown as ReactionData,
  'al-fe2o3-thermite': thermiteJson as unknown as ReactionData,
  'fe-cuso4': feCuSo4Json as unknown as ReactionData,
  'cuso4-naoh': cuso4NaohJson as unknown as ReactionData,
  'water-electrolysis': waterElectrolysisJson as unknown as ReactionData,
  'carbon-cuo': carbonCuOJson as unknown as ReactionData,
  'caco3-hcl': caco3HClJson as unknown as ReactionData,
  'co-fe2o3': coFe2O3Json as unknown as ReactionData,
  'na-h2o': sodiumWaterJson as unknown as ReactionData,
  'al-naoh': aluminumNaohJson as unknown as ReactionData,
  'fe-steam': ironSteamJson as unknown as ReactionData,
  'cu-dilute-hno3': copperNitricJson as unknown as ReactionData,
  'acetate-hydrolysis': acetateHydrolysisJson as unknown as ReactionData,
  'haber-process': haberProcessJson as unknown as ReactionData,
  'cu-conc-h2so4': copperSulfuricJson as unknown as ReactionData,
  'na2s2o3-h2so4': thiosulfateAcidJson as unknown as ReactionData,
  'caclo2-hcl': calciumHypochloriteJson as unknown as ReactionData,
  'esterification': esterificationJson as unknown as ReactionData,
  's-o2-combustion': sulfurCombustionJson as unknown as ReactionData,
  'mg-o2-combustion': magnesiumCombustionJson as unknown as ReactionData,
  'h2-cuo-reduction': hydrogenCopperOxideJson as unknown as ReactionData,
  'so2-oxidation': sulfurDioxideOxidationJson as unknown as ReactionData,
  'zn-cuso4': zincCopperSulfateJson as unknown as ReactionData,
  'mg-hcl': magnesiumHydrochloricJson as unknown as ReactionData,
  'na2co3-hcl': sodiumCarbonateHydrochloricJson as unknown as ReactionData,
  'cao-water': calciumOxideWaterJson as unknown as ReactionData,
  'nahco3-decomposition': sodiumBicarbonateHeatJson as unknown as ReactionData,
  'kmno4-decomposition': potassiumPermanganateHeatJson as unknown as ReactionData,
  'kclo3-decomposition': potassiumChlorateHeatJson as unknown as ReactionData,
  'no-oxidation': nitricOxideOxidationJson as unknown as ReactionData,
  'no2-water': nitrogenDioxideWaterJson as unknown as ReactionData,
  'nh3-catalytic-oxidation': ammoniaOxidationJson as unknown as ReactionData,
}

const SUB_DIGIT: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
}
const SUPER_DIGIT: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
}
const subscripts = (run: string) => [...run].map((d) => SUB_DIGIT[d]).join('')

/** ASCII 化学式 -> 带下标的展示式；离子电荷保持上标符号 */
export function prettyFormula(f: string) {
  const charged = f.match(/^(.*?)([+-])(\d*)$/)
  if (!charged) return f.replace(/\d+/g, subscripts)
  const [, body, sign, magnitude] = charged
  const charge = magnitude === '1' ? '' : magnitude.replace(/\d+/g, (run) => [...run].map((d) => SUPER_DIGIT[d]).join(''))
  return `${body.replace(/\d+/g, subscripts)}${charge}${sign === '+' ? '⁺' : '⁻'}`
}

function parseCounts(src: string, target: Record<string, number>) {
  const re = /([A-Z][a-z]?)(\d*)|\(([^()]*)\)(\d*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    if (m[1]) {
      target[m[1]] = (target[m[1]] ?? 0) + (m[2] ? Number(m[2]) : 1)
    } else {
      const inner: Record<string, number> = {}
      parseCounts(m[3], inner)
      const mul = m[4] ? Number(m[4]) : 1
      for (const [el, n] of Object.entries(inner)) target[el] = (target[el] ?? 0) + n * mul
    }
  }
}

/** 由化学式实时计算相对分子质量，避免逐条手抄出错 */
export function molecularMass(f: string) {
  const counts: Record<string, number> = {}
  parseCounts(f.replace(/[⁺⁻]/g, '').replace(/-$/, ''), counts)
  const masses = Object.keys(counts).map((el) => ATOMIC[el])
  if (masses.some((x) => x === undefined)) return NaN
  return masses.reduce((t, x, i) => t + (x ?? 0) * Object.values(counts)[i], 0)
}

export function termText(s: Species) {
  return `${s.c && s.c > 1 ? s.c : ''}${prettyFormula(s.f)}${s.m ?? ''}`
}

export function equationText(r: ProtoReaction) {
  const join = (list: Species[]) => list.map(termText).join(' + ')
  return `${join(r.lhs)} ${r.arrow ?? '→'} ${join(r.rhs)}`
}

/** 按 id 取反应；未知 id 返回 undefined */
export const findReaction = (id?: string) => REACTIONS.find((r) => r.id === id)

/** 左栏筛选：学段 + 反应类型 */
export const filterReactions = (grade: Grade | 'all', cat: CatKey | 'all') =>
  REACTIONS.filter(
    (r: ProtoReaction) => (grade === 'all' || r.grade === grade) && (cat === 'all' || r.cats.includes(cat)),
  )

export const phasesOf = (r: ProtoReaction) => r.phases ?? DEFAULT_PHASES
export const knowledgeOf = (r: ProtoReaction) => r.knowledge ?? []

/** 目录 id → ReactionData；未知 id 返回 null */
export const reactionDataOf = (id?: string) =>
  id && Object.prototype.hasOwnProperty.call(REACTION_DATA, id)
    ? REACTION_DATA[id as keyof typeof REACTION_DATA]
    : null
