/**
 * ChemViz · ReactionData schema v1 → v2 迁移
 * ------------------------------------------------------------
 * 用法：node scripts/upgrade-schema-v2.cjs [--dry]
 *
 * 做四类事，全部可重跑（幂等）：
 *   1) 机械项：schemaVersion 1→2（含 molecule 内层）、species.state 长名→短码
 *      （solid/liquid/gas/aqueous → s/l/g/aq，与目录层 State 和热化学方程式的 (s)(l)(g)(aq) 统一）、
 *      molecule.formula 里的 Unicode 下标归一成 ASCII；
 *   2) 键的类型与线型：按两端元素类别判定，非金属—非金属 = covalent/solid，
 *      金属—非金属 = ionic/dashed。判定表就在下面，不引入新文件；
 *   3) 内容项：macroscopic（宏观现象，反应物/生成物两段）与生成物 aggregation，
 *      逐条手写在 CONTENT 表里，集中一处便于内容组核对；
 *   4) 少数几条 state 更正：氢气燃烧、甲烷燃烧的产物水从 gas 改成 l——
 *      这两份文件的 thermochemicalEquation 本来就写 H₂O(l)、ΔH 也是液态水口径，
 *      物种相态却留成 gas，是 v1 的自相矛盾（新判据 K1 专门抓这个）。
 *
 * 字段插入位置遵守规范序：macroscopic 紧跟 description，aggregation 紧跟 state；
 * type/style 追加在键对象末尾（键内部没有字段序判据，A1 只核对顶层字段）。
 */
const fs = require('node:fs')
const path = require('node:path')

const DATA = path.join(__dirname, '..', 'src', 'data')
const DRY = process.argv.includes('--dry')

/** 教材口径下的活泼金属（本批数据里出现过的）；其余元素按非金属处理 */
const METAL = new Set(['Li', 'Na', 'Mg', 'Al', 'K', 'Ca', 'Fe', 'Cu', 'Zn', 'Ba', 'Ag'])

const STATE_CODE = { solid: 's', liquid: 'l', gas: 'g', aqueous: 'aq' }

/** 逐条手写的宏观现象与聚合形态；键名是文件名（不含目录） */
const CONTENT = {
  'reaction_h2_o2.json': {
    macroscopic: {
      reactants: '无色气体：氢气与氧气（或空气）混合，点燃前必须验纯，氢气爆炸极限约 4%~75%（体积分数）',
      products: '燃烧时发出淡蓝色火焰，生成无色液滴——用干冷烧杯罩在火焰上方，内壁先起水雾、水雾聚成水珠；烧杯壁发烫，说明放出大量热',
    },
    aggregation: { h2o: 'liquid' },
    stateOverride: { h2o: 'l' },
  },
  'reaction_template.json': {
    macroscopic: {
      reactants: '无色溶液（过氧化氢溶液，俗称双氧水），常温不加催化剂也在缓慢放出气泡',
      products: '加入二氧化锰后迅速产生大量无色气泡，带火星的木条伸入复燃；锥形瓶壁发热，反应后瓶内残留无色液体，二氧化锰仍是黑色固体',
    },
    aggregation: { o2: 'gas' },
    extraFields: {
      wordEquation: '过氧化氢 →(二氧化锰) 水 + 氧气',
      thermochemicalEquation: '2H₂O₂(aq) = 2H₂O(l) + O₂(g)  ΔH = −204 kJ/mol（键能收支估算）',
    },
  },
  'reaction_fe_o2.json': {
    macroscopic: {
      reactants: '银白色光亮的细铁丝，绕成螺旋状、下端系一根火柴引燃，由上而下缓慢伸入盛满无色氧气的集气瓶',
      products: '剧烈燃烧、火星四射，放出大量热，生成黑色固体；瓶底要预先放少量水或铺一层细沙，防止高温熔融物溅落炸裂瓶底。铁丝在空气里只能红热，不燃烧',
    },
    aggregation: {},
  },
  'reaction_c_o2.json': {
    macroscopic: {
      reactants: '黑色固体木炭，先在空气中加热至红热，再伸入盛满无色氧气的集气瓶',
      products: '在氧气中剧烈燃烧、发出白光、放出热量，生成能使澄清石灰水变浑浊的无色气体；燃烧不充分时会有炭黑（浓烟）和一氧化碳',
    },
    aggregation: { co2: 'gas' },
  },
  'reaction_ch4_o2.json': {
    macroscopic: {
      reactants: '无色气体甲烷与无色氧气（或空气）混合，点燃前必须验纯，甲烷爆炸极限约 5%~15%',
      products: '安静燃烧、发出明亮的淡蓝色火焰，干冷烧杯内壁出现无色液滴，倒入澄清石灰水变浑浊（生成 CO₂），放出大量热',
    },
    aggregation: { co2: 'gas', h2o: 'liquid' },
    stateOverride: { h2o: 'l' },
  },
  'reaction_zn_h2so4.json': {
    macroscopic: {
      reactants: '银白色锌粒浸在无色稀硫酸中，常温下立即开始反应',
      products: '锌粒表面产生大量无色气泡并逐渐减少，气体靠近火焰能燃烧、发出淡蓝色火焰（点燃前验纯）；溶液始终无色，试管壁发热',
    },
    aggregation: { h2: 'gas' },
  },
  'reaction_hcl_naoh.json': {
    macroscopic: {
      reactants: '两侧都是无色溶液；向滴有酚酞的氢氧化钠溶液中逐滴加入稀盐酸，开始时溶液呈红色',
      products: '红色逐渐褪至无色，既没有沉淀也没有气泡，溶液温度升高（中和放热）；褪色只说明碱被消耗完，不等于恰好中和',
    },
    aggregation: {},
  },
  'reaction_fe_cuso4.json': {
    macroscopic: {
      reactants: '银白色铁钉（或用砂纸打磨过的铁丝）浸入蓝色的硫酸铜溶液',
      products: '铁钉表面覆盖一层紫红色固体，溶液由蓝色逐渐变成浅绿色，反应放热使溶液微温；取出洗净烘干，铁钉质量增加',
    },
    aggregation: {},
  },
  'reaction_caco3_calcination.json': {
    macroscopic: {
      reactants: '白色块状固体石灰石（大理石主要成分碳酸钙），高温煅烧',
      products: '块状固体逐渐变成白色粉末，放出能使澄清石灰水变浑浊的无色气体；生成的生石灰遇水剧烈放热、粉末结块',
    },
    aggregation: { co2: 'gas' },
  },
  'reaction_fecl3_naoh.json': {
    macroscopic: {
      reactants: '黄色的氯化铁溶液与无色的氢氧化钠溶液，两者都是澄清溶液',
      products: '混合后立即生成红褐色絮状沉淀，静置后沉淀聚团下沉，上层溶液黄色变浅至接近无色，试管壁微热',
    },
    aggregation: { 'fe-oh3': 'precipitate' },
  },
  'reaction_al_fe2o3.json': {
    macroscopic: {
      reactants: '银白色铝粉与红棕色氧化铁粉末干燥混合，上面铺少量氯酸钾，插入镁条引燃',
      products: '镁条燃烧引发后混合物剧烈反应、火星四射并放出大量热，纸漏斗下方接到一颗红热的铁珠，冷却后是银白色（表面发暗）的铁，残余白色固体',
    },
    aggregation: {},
  },
  // v2 之后新增的反应由内容脚本直接写就，这里补一条同样内容的条目，
  // 目的是让「重跑迁移」能复现它的 macroscopic / aggregation，而不是把手写文件覆盖成 v1 口径
  'reaction_cuso4_naoh.json': {
    macroscopic: {
      reactants: '蓝色澄清溶液（硫酸铜）与无色澄清溶液（氢氧化钠），两者混合前各自透明、无沉淀',
      products: '立即生成蓝色絮状沉淀，静置后沉淀聚团下沉、上层液体接近无色；试管壁微热，没有气体产生',
    },
    aggregation: { 'cu-oh2': 'precipitate' },
  },
}

/** 归一化学式：Unicode 下标转 ASCII 数字（Fe₃O₄ → Fe3O4） */
const SUB = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' }
const ascifyFormula = (s) => String(s).replace(/[₀-₉]/g, (c) => SUB[c])

function bondClass(elements) {
  const metals = elements.filter((e) => METAL.has(e)).length
  if (metals === 0) return { type: 'covalent', style: 'solid' }
  if (metals === elements.length) throw new Error('两端都是金属，本批数据不该出现金属—金属键：' + elements.join('-'))
  return { type: 'ionic', style: 'dashed' }
}

/** 按规范序重排物种对象：aggregation 紧跟 state */
function orderSpecies(sp, aggregation) {
  const out = {}
  for (const [k, v] of Object.entries(sp)) {
    out[k] = v
    if (k === 'state' && aggregation !== undefined) out.aggregation = aggregation
  }
  return out
}

/**
 * 规范字段序：与 reaction_h2_o2.json 一致，macroscopic 紧跟 description，
 * ionicEquation 只在溶液相反应里出现、固定插在 wordEquation 之后（判据 A1 按这个顺序核对）。
 * 逐文件手写顺序迟早会漂（template 的 wordEquation 就掉到了文件末尾），所以一次排齐。
 */
const TOP_ORDER = [
  'schemaVersion', 'id', 'name', 'equation', 'wordEquation', 'ionicEquation',
  'thermochemicalEquation', 'description', 'macroscopic', 'categories', 'grade',
  'tags', 'conditions', 'reversible', 'reactants', 'products', 'process', 'knowledge', 'energy',
]
function orderTop(data, macroscopic) {
  const src = { ...data, macroscopic }
  const out = {}
  for (const k of TOP_ORDER) if (k in src) out[k] = src[k]
  const extra = Object.keys(src).filter((k) => !TOP_ORDER.includes(k))
  if (extra.length) throw new Error(`${data.id} 有规范外的顶层字段：${extra.join(',')}`)
  return out
}

const files = fs.readdirSync(DATA).filter((x) => /^reaction_.*\.json$/.test(x))
const report = []
for (const f of files) {
  const full = path.join(DATA, f)
  const raw = fs.readFileSync(full, 'utf8')
  const data = JSON.parse(raw)
  const spec = CONTENT[f]
  if (!spec) throw new Error(`${f} 没有 CONTENT 条目——迁移会漏掉它的宏观现象，先补表再跑`)

  data.schemaVersion = 2
  for (const key of ['reactants', 'products']) {
    for (const sp of data[key]) {
      if (STATE_CODE[sp.state]) sp.state = STATE_CODE[sp.state]
      else if (!['s', 'l', 'g', 'aq'].includes(sp.state)) throw new Error(`${f}/${sp.id} 相态无法识别：${sp.state}`)
      if (spec.stateOverride && spec.stateOverride[sp.id]) sp.state = spec.stateOverride[sp.id]
      const molecule = sp.molecule
      molecule.schemaVersion = 2
      if (typeof molecule.formula === 'string') {
        const fixed = ascifyFormula(molecule.formula)
        if (fixed !== molecule.formula) report.push(`  ${f} · ${sp.id}：formula ${molecule.formula} → ${fixed}`)
        molecule.formula = fixed
      }
      for (const b of molecule.bonds || []) {
        const els = b.atoms.map((id) => {
          const a = molecule.atoms.find((x) => x.id === id)
          if (!a) throw new Error(`${f}/${sp.id} 键 ${b.id} 指向不存在的原子 ${id}`)
          return a.element
        })
        const { type, style } = bondClass(els)
        b.type = type
        b.style = style
      }
    }
  }

  data.macroscopic = spec.macroscopic
  if (spec.extraFields) {
    for (const [k, v] of Object.entries(spec.extraFields)) if (data[k] === undefined) data[k] = v
  }
  for (const key of ['reactants', 'products']) {
    for (const sp of data[key]) {
      const agg = spec.aggregation[sp.id]
      if (agg !== undefined) sp.aggregation = agg
      else delete sp.aggregation
    }
  }

  const next = JSON.stringify(
    orderTop(
      {
        ...data,
        reactants: data.reactants.map((sp) => orderSpecies(sp, spec.aggregation[sp.id])),
        products: data.products.map((sp) => orderSpecies(sp, spec.aggregation[sp.id])),
      },
      spec.macroscopic,
    ),
    null,
    2,
  ) + '\n'

  const bondTally = {}
  for (const key of ['reactants', 'products'])
    for (const sp of next ? JSON.parse(next)[key] : [])
      for (const b of sp.molecule.bonds || []) bondTally[b.type] = (bondTally[b.type] || 0) + 1

  report.push(
    `  ${f.padEnd(32)} schemaVersion 2 · macroscopic 已写 · aggregation ${Object.keys(spec.aggregation).length} 处 · 键类型 ${Object.entries(bondTally).map(([k, v]) => `${k}×${v}`).join(' ') || '无键'}`,
  )
  if (!DRY && next !== raw) fs.writeFileSync(full, next, 'utf8')
}

console.log(`${DRY ? '【试运行，未写盘】' : '已写盘'} schema v2 迁移：${files.length} 个文件`)
console.log(report.join('\n'))
