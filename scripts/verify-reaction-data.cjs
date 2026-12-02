/**
 * ChemViz · 反应 JSON 数据复核（含阳性对照）
 * ------------------------------------------------------------
 * 用法：node scripts/verify-reaction-data.cjs [reaction_xxx.json]
 *   · 带文件名时，额外把这个文件当「指定复核对象」跑一遍全套判据，
 *     并生成只依赖它自身结构的阳性对照（R1~R8）；
 *   · 判据全部走「解析 JSON + 重跑引擎」，不做字符串搜索式断言；
 *   · 每条判据都配一个故意改坏的夹具（M1~M14 跑 CaCO₃、N1~N5 跑 Fe+CuSO₄），
 *     夹具不变红就说明这把尺子什么都没量；
 *   · 若 scripts/evidence/measured-aspects.json 存在（浏览器验收脚本落盘的实测画幅），
 *     这些真实长宽比会被逐个塞进引擎取景复核，而不是只跑一组假想画幅；
 *   · 结论同时写入 scripts/evidence/<日期>-data-audit.json，供复核时对照。
 * 依赖：仓库自带的 esbuild（把 reactionTracks.ts 与 engine/elements.ts 打成 Node 可执行的 CJS 缓存）。
 *   金属性判据刻意读引擎那份 isMetalElement，不在脚本里手抄第二张元素表——
 *   键的类型标得对不对，要和画它的那套代码用同一个答案。
 */
const fs = require('node:fs')
const path = require('node:path')
const THREE = require('three')

const ROOT = path.join(__dirname, '..')
const CACHE = path.join(ROOT, 'node_modules', '.cache', 'chemviz')
const SRC = path.join(ROOT, 'src', 'animation', 'reactionTracks.ts')
const BUNDLE = path.join(CACHE, 'reaction-tracks.cjs')
const SRC_ELEMENTS = path.join(ROOT, 'src', 'engine', 'elements.ts')
const BUNDLE_ELEMENTS = path.join(CACHE, 'engine-elements.cjs')
const SRC_HINTS = path.join(ROOT, 'src', 'animation', 'phaseHints.ts')
const BUNDLE_HINTS = path.join(CACHE, 'phase-hints.cjs')
const SRC_LATTICE = path.join(ROOT, 'src', 'engine', 'lattice.ts')
const BUNDLE_LATTICE = path.join(CACHE, 'lattice.cjs')
const SRC_CATALOG = path.join(ROOT, 'src', 'catalog', 'reactionCatalog.ts')
const BUNDLE_CATALOG = path.join(CACHE, 'reaction-catalog.cjs')

const bundleIfStale = (src, outfile) => {
  if (fs.existsSync(outfile) && fs.statSync(outfile).mtimeMs >= fs.statSync(src).mtimeMs) return
  fs.mkdirSync(CACHE, { recursive: true })
  require('esbuild').buildSync({
    entryPoints: [src],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    outfile,
    alias: { '@': path.join(ROOT, 'src') },
    logLevel: 'error',
  })
}
bundleIfStale(SRC, BUNDLE)
bundleIfStale(SRC_ELEMENTS, BUNDLE_ELEMENTS)
bundleIfStale(SRC_HINTS, BUNDLE_HINTS)
bundleIfStale(SRC_LATTICE, BUNDLE_LATTICE)
fs.rmSync(BUNDLE_CATALOG, { force: true })
bundleIfStale(SRC_CATALOG, BUNDLE_CATALOG)
const { buildTracks, PHASE_STOPS, SCENE_SCALE } = require(BUNDLE)
const { isMetalElement, atomColorOf, phenomenonColorOf, speciesColorKey, SPECIES_COLOR_KEYS } = require(BUNDLE_ELEMENTS)
const { stepAt } = require(BUNDLE_HINTS)
const { LATTICE_PRESETS, buildLattice } = require(BUNDLE_LATTICE)


const DATA = path.join(ROOT, 'src', 'data')
const EVIDENCE = path.join(ROOT, 'scripts', 'evidence')
/** 浏览器实测出来的画布长宽比：有多少个真实画幅，就把它们逐个塞进引擎复核 */
const MEASURED_FILE = path.join(EVIDENCE, 'measured-aspects.json')
const MEASURED = fs.existsSync(MEASURED_FILE) ? JSON.parse(fs.readFileSync(MEASURED_FILE, 'utf8')) : null
const load = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'))
const clone = (o) => JSON.parse(JSON.stringify(o))
const today = () => new Date().toISOString().slice(0, 10)
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const fmt = (o) => Object.entries(o).sort().map(([k, v]) => k + v).join(' ')
/** 上标数字（¹²³ 与 ⁰-₉ 两套码位）→ 数值，用来解析离子电荷 */
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 }
/** unicode 下标 → ASCII 数字，让 molecule.formula 能在 equation 文本里被认出来 */
const ascify = (s) => String(s).replace(/[₀-₉]/g, (c) => String(SUB[c]))
/** 去掉电荷写法只留元素骨架：Unicode 上标电荷与 ASCII 的 Fe+2 / SO4-2 / Cl-1 两种口径都覆盖 */
const stripCharge = (s) => String(s).replace(/[¹²³⁴⁵⁶⁷⁸⁹⁰]*[⁺⁻]/g, '').replace(/[-+]\d*$/, '')
/** 只有溶液相反应才写的可选顶层字段；规范位置插在 wordEquation 之后，见 CANON */
const OPTIONAL_TOP_FIELDS = ['ionicEquation']

/* ---------- 化学式解析 ---------- */
const SUB = { '₀': 0, '₁': 1, '₂': 2, '₃': 3, '₄': 4, '₅': 5, '₆': 6, '₇': 7, '₈': 8, '₉': 9 }
const ELEMENTS = new Set(['H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca',
  'Mn', 'Fe', 'Cu', 'Zn', 'Ba', 'Ag', 'I', 'Br', 'Pb', 'Hg', 'Np'])

/** 'Fe(OH)₃' / 'CuSO₄·5H₂O' → { Fe:1, O:3, H:3 } */
function parseFormula(src) {
  let i = 0
  const readNum = () => {
    let s = ''
    while (i < src.length && /[\d₀-₉]/.test(src[i])) { s += src[i]; i += 1 }
    if (!s) return 1
    const n = Number([...s].map((c) => SUB[c] ?? c).join(''))
    if (!Number.isFinite(n) || n <= 0) throw new Error('非法计量数：' + s)
    return n
  }
  const group = () => {
    const acc = {}
    while (i < src.length) {
      const c = src[i]
      if (c === '(') {
        i += 1
        const inner = group()
        const n = readNum()
        for (const [e, k] of Object.entries(inner)) acc[e] = (acc[e] || 0) + k * n
      } else if (c === ')') {
        i += 1
        return acc
      } else if (c === '·' || c === '•') {
        i += 1
        const n = readNum()
        const rest = group()
        for (const [e, k] of Object.entries(rest)) acc[e] = (acc[e] || 0) + k * n
      } else if (/[A-Z]/.test(c)) {
        const m = src.slice(i).match(/^[A-Z][a-z]?/)
        i += m[0].length
        if (!ELEMENTS.has(m[0])) throw new Error('未知元素：' + m[0])
        acc[m[0]] = (acc[m[0]] || 0) + readNum()
      } else {
        throw new Error(`无法解析「${src.slice(i, i + 10)}」（原式 ${src}）`)
      }
    }
    return acc
  }
  return group()
}

/** 一侧：'FeCl₃ + 3NaOH' → { Fe:1, Cl:3, Na:3, O:3, H:3 } */
function parseSide(side) {
  const acc = {}
  for (const term of side.split('+').map((s) => s.trim()).filter(Boolean)) {
    const head = term.match(/^(\d+)/)
    const coef = head ? parseInt(head[1], 10) : 1
    const body = term.replace(/^\d+/, '').replace(/[↑↓]/g, '').replace(/\((?:s|l|g|aq)\)/g, '')
    for (const [e, n] of Object.entries(parseFormula(stripCharge(body)))) acc[e] = (acc[e] || 0) + n * coef
  }
  return acc
}

function parseEquation(eq) {
  const sides = eq.split(/[→=⇌]/)
  if (sides.length !== 2) throw new Error('方程式没有两侧：' + eq)
  return { left: parseSide(sides[0]), right: parseSide(sides[1]) }
}

/**
 * 离子方程式一侧：'Fe + 2H⁺' → { atoms:{Fe:1,H:2}, charge:2, terms:[{body,per,coef,charge}] }
 * 项之间用半角 '+' 分隔，电荷用的是 Unicode 上标 ⁺/⁻，所以 split('+') 不会把电荷当分隔符。
 */
function parseIonicSide(side) {
  const atoms = {}
  let charge = 0
  const terms = []
  for (const raw of side.split('+').map((s) => s.trim()).filter(Boolean)) {
    let t = raw.replace(/[↑↓]/g, '').replace(/\((?:s|l|g|aq)\)/g, '').trim()
    const cHead = t.match(/^(\d+)/)
    const coef = cHead ? Number(cHead[1]) : 1
    if (cHead) t = t.slice(cHead[1].length)
    const q = t.match(/([¹²³⁴⁵⁶⁷⁸⁹⁰]*)([⁺⁻])$/)
    let n = 0
    if (q) {
      const digits = [...q[1]].map((c) => SUP[c] ?? '').join('')
      n = (digits ? Number(digits) : 1) * (q[2] === '⁺' ? 1 : -1)
      t = t.slice(0, t.length - q[0].length)
    }
    const per = parseFormula(t)
    for (const [e, k] of Object.entries(per)) atoms[e] = (atoms[e] || 0) + k * coef
    charge += n * coef
    terms.push({ body: ascify(t), per, coef, charge: n })
  }
  return { atoms, charge, terms }
}

function parseIonic(eq) {
  const sides = String(eq).split(/[→=⇌]/)
  if (sides.length !== 2) throw new Error('离子方程式没有两侧：' + eq)
  return { left: parseIonicSide(sides[0]), right: parseIonicSide(sides[1]) }
}

/** 支持 + − × 与括号的小求值器（不走 eval）；× 必须先绑定，否则 2×(−230) 会被拆成两步减 */
function evalAddSub(src) {
  let i = 0
  const peek = () => src[i]
  function sum() {
    let v = factor()
    while (peek() === '+' || peek() === '-') {
      const op = src[i++]
      const r = factor()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  function factor() {
    let v = term()
    while (peek() === '*') {
      i += 1
      v *= term()
    }
    return v
  }
  function term() {
    let sign = 1
    while (peek() === '+' || peek() === '-') { sign = src[i++] === '+' ? sign : -sign }
    if (peek() === '(') {
      i += 1
      const v = sum()
      if (src[i++] !== ')') throw new Error('括号不配对')
      return sign * v
    }
    const m = src.slice(i).match(/^\d+(?:\.\d+)?/)
    if (!m) throw new Error('无法解析：' + src.slice(i, i + 12))
    i += m[0].length
    return sign * parseFloat(m[0])
  }
  try {
    const v = sum()
    return i === src.length ? v : NaN
  } catch {
    return NaN
  }
}

/** 从 note 里摘「算式 = 结果 kJ」的核算链；返回 { expr, claimed } 或 null。
 * 真正的生成焓核算链至少有两处加减（反应物一侧、生成物一侧），
 * 而 note 里顺带写的换算（如「2 × 44 = 88 kJ」是 2 mol 水的液化热）只有一步乘法，
 * 不排除它就会被当成 ΔH 的核算链，把 E3 冤枉成对不上。 */
function extractChain(note) {
  if (!note) return null
  const re = /([+(−)\-\d.\s×*]{6,}?)\s*=\s*([+−-]?\d+(?:\.\d+)?)\s*(?:≈\s*[+−-]?\d+(?:\.\d+)?)?\s*kJ/g
  let best = null
  for (const m of note.matchAll(re)) {
    const expr = m[1].replace(/−/g, '-').replace(/[（）]/g, (c) => (c === '（' ? '(' : ')')).replace(/[×*]/g, '*').replace(/\s+/g, '')
    if (!/^[\d.()+*-]+$/.test(expr)) continue
    if ((expr.match(/[+-]/g) || []).length < 2) continue
    const claimed = parseFloat(m[2].replace(/−/g, '-'))
    const value = evalAddSub(expr)
    if (!Number.isFinite(value)) continue
    if (!best || Math.abs(value - claimed) < Math.abs(best.value - best.claimed)) best = { expr, claimed, value }
  }
  return best
}

/* ---------- 判据 ---------- */
function checks(target, ref) {
  const out = []
  const add = (id, name, pass, detail) => out.push({ id, name, pass, detail })
  const species = [...target.reactants, ...target.products]
  const ionKey = (s) => `${stripCharge(ascify(String(s.molecule.formula)))}|${s.molecule.netCharge ?? 0}`

  /* A. 格式与几何 */
  // 规范字段序 = h2_o2 的必备字段 + 插在 wordEquation 之后的可选字段（ionicEquation 只有溶液相反应才写）
  const CANON = (() => {
    const k = Object.keys(ref)
    const i = k.indexOf('wordEquation') + 1
    return [...k.slice(0, i), ...OPTIONAL_TOP_FIELDS, ...k.slice(i)]
  })()
  const missingTop = CANON.filter((k) => !OPTIONAL_TOP_FIELDS.includes(k) && !(k in target))
  const extraTop = Object.keys(target).filter((k) => !CANON.includes(k))
  const pos = Object.keys(target).map((k) => CANON.indexOf(k)).filter((v) => v >= 0)
  const outOfOrder = pos.some((v, i) => i > 0 && v < pos[i - 1])
  const shownOptional = OPTIONAL_TOP_FIELDS.filter((k) => k in target)
  const keyOk = missingTop.length === 0 && extraTop.length === 0 && !outOfOrder
  add('A1', `顶层字段符合规范字段序（${CANON.length - OPTIONAL_TOP_FIELDS.length} 个必备字段齐全，可选字段只允许 ${OPTIONAL_TOP_FIELDS.join('/')} 且位置固定）`, keyOk,
    keyOk ? `${Object.keys(target).length} 个字段${shownOptional.length ? '（含 ' + shownOptional.join(',') + '，在 wordEquation 之后）' : '（无可选字段）'}`
      : `缺 [${missingTop.join(',')}] 多 [${extraTop.join(',')}] 顺序${outOfOrder ? '错（' + Object.keys(target).join(',') + '）' : '对'}`)

  const REQUIRED = ['id', 'coefficient', 'state', 'instances', 'molecule']
  const shapeBad = []
  for (const s of species) {
    for (const k of REQUIRED) if (!(k in s)) shapeBad.push(`${s.id}.${k}`)
    for (const inst of s.instances || []) {
      if (!Array.isArray(inst.position) || inst.position.some((v) => !Number.isFinite(v))) shapeBad.push(`${s.id}:${inst.id}.position`)
      if (!Array.isArray(inst.rotationDeg) || inst.rotationDeg.length !== 3) shapeBad.push(`${s.id}:${inst.id}.rotationDeg`)
    }
    for (const a of s.molecule.atoms) {
      if (!Array.isArray(a.position) || a.position.some((v) => !Number.isFinite(v))) shapeBad.push(`${s.id}:${a.id}.position`)
      if (!Number.isFinite(a.radius) || a.radius <= 0) shapeBad.push(`${s.id}:${a.id}.radius`)
    }
    const ids = new Set(s.molecule.atoms.map((a) => a.id))
    for (const b of s.molecule.bonds || []) {
      for (const end of b.atoms) if (!ids.has(end)) shapeBad.push(`${s.id} 键 ${b.id} 引用了不存在的原子 ${end}`)
    }
  }
  add('A2', '物种/实例/原子字段齐全且坐标有限', shapeBad.length === 0,
    shapeBad.length ? shapeBad.slice(0, 6).join(' , ') : `${species.length} 物种 · ${species.reduce((n, s) => n + s.molecule.atoms.length, 0)} 个原子模板 · ${species.reduce((n, s) => n + s.instances.length, 0)} 个实例`)

  const lenBad = []
  for (const s of species) {
    const byId = Object.fromEntries(s.molecule.atoms.map((a) => [a.id, a.position]))
    for (const b of s.molecule.bonds || []) {
      const [p, q] = b.atoms.map((id) => byId[id])
      if (!p || !q) continue
      const real = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
      if (Math.abs(real - b.length) > 0.01) lenBad.push(`${s.id}/${b.id}: 声明 ${b.length} 实测 ${real.toFixed(3)}`)
    }
  }
  const bondTotal = species.reduce((n, s) => n + (s.molecule.bonds || []).length, 0)
  add('A3', '每条键的 length 等于两端原子实际距离（±0.01 Å）', lenBad.length === 0, lenBad.length ? lenBad.slice(0, 4).join(' | ') : `${bondTotal} 条键全部对上`)

  /* A4：molecule.formula 自己也要与 atom 列表一致（教材口径的化学式不能和几何脱节） */
  const formulaBad = []
  for (const s of species) {
    const geom = {}
    for (const a of s.molecule.atoms) geom[a.element] = (geom[a.element] || 0) + 1
    // 离子式的两种写法都要能读：上标电荷 Fe³⁺ / SO₄²⁻，以及 ASCII 写法 Fe+3 / SO4-2 / H+
    // 电荷本身不是计量信息，交给 D1 的净电荷判据管
    const bare = String(s.molecule.formula)
      .replace(/[¹²³⁴⁵⁶⁷⁸⁹\u2070-\u2079]*[⁺⁻]/g, '')
      .replace(/[-+]\d*$/, '')
    let parsed
    try { parsed = parseFormula(bare) } catch (err) { formulaBad.push(`${s.id}: ${err.message}`); continue }
    const d = diff(geom, parsed)
    if (d.length) formulaBad.push(`${bare}: 化学式[${fmt(parsed)}] vs 原子表[${fmt(geom)}] ${d.join(' ')}`)
  }
  add('A4', '每个物种的 formula 与 molecule.atoms 逐元素相等', formulaBad.length === 0,
    formulaBad.length ? formulaBad.slice(0, 3).join(' | ') : species.map((s) => s.molecule.formula).join(' '))

  /* B. 配平：两个独立证人 */
  let fromEq = { left: {}, right: {} }
  let eqParseErr = null
  try { fromEq = parseEquation(target.equation) } catch (err) { eqParseErr = 'equation 解析失败：' + err.message }
  const fromSpecies = { left: {}, right: {} }
  for (const [side, key] of [['reactants', 'left'], ['products', 'right']]) {
    for (const s of target[side]) {
      const per = {}
      for (const a of s.molecule.atoms) per[a.element] = (per[a.element] || 0) + 1
      for (const [el, n] of Object.entries(per)) fromSpecies[key][el] = (fromSpecies[key][el] || 0) + n * s.coefficient
    }
  }
  const eqBadSide = diff(fromEq.left, fromEq.right)
  const spBadSide = diff(fromSpecies.left, fromSpecies.right)
  const crossL = diff(fromEq.left, fromSpecies.left)
  const crossR = diff(fromEq.right, fromSpecies.right)
  add('B1', `方程式文本两侧守恒：${fmt(fromEq.left)} = ${fmt(fromEq.right)}`, eqBadSide.length === 0 && Object.keys(fromEq.left).length > 0,
    eqParseErr || (eqBadSide.length ? '不守恒 ' + eqBadSide.join(' ') : '从 equation 解析（含括号基团与↑↓）'))
  add('B2', `实例×计量数守恒：${fmt(fromSpecies.left)} = ${fmt(fromSpecies.right)}`, spBadSide.length === 0,
    spBadSide.length ? '不守恒 ' + spBadSide.join(' ') : '从 molecule.atoms 逐颗统计')
  add('B3', '文本口径与几何口径互洽（左右各自相等）', crossL.length + crossR.length === 0,
    crossL.length || crossR.length ? '不一致 左[' + crossL.join(' ') + '] 右[' + crossR.join(' ') + ']' : '两套算法给出同一组数')

  /* C. 坐标错开 */
  const intra = []
  for (const s of species) {
    const at = s.molecule.atoms
    for (let i = 0; i < at.length; i += 1)
      for (let j = i + 1; j < at.length; j += 1)
        intra.push({ pair: `${s.id} ${at[i].id}-${at[j].id}`, d: Math.hypot(...at[i].position.map((v, k) => v - at[j].position[k])) })
  }
  const clash = intra.filter((x) => !(x.d >= 0.5))
  const minIntra = intra.length ? Math.min(...intra.map((x) => x.d)) : NaN
  add('C1', `团簇内原子最近距离 ${Number.isFinite(minIntra) ? minIntra.toFixed(3) : '—'} ≥ 0.5 Å（没有两颗球钉在一起）`, clash.length === 0,
    clash.length ? clash.slice(0, 4).map((x) => `${x.pair}=${x.d.toFixed(3)}`).join(' | ') : `${intra.length} 对间距全部检查`)

  const near = []
  let minOrigin = Infinity
  let originCount = 0
  for (const side of ['reactants', 'products']) {
    const origins = target[side].flatMap((s) => (s.instances || []).map((i) => ({ k: `${s.id}:${i.id}`, p: i.position })))
    originCount += origins.length
    for (let i = 0; i < origins.length; i += 1)
      for (let j = i + 1; j < origins.length; j += 1) {
        const d = Math.hypot(origins[i].p[0] - origins[j].p[0], origins[i].p[1] - origins[j].p[1], origins[i].p[2] - origins[j].p[2])
        minOrigin = Math.min(minOrigin, d)
        if (d < 1.0) near.push(`${side} ${origins[i].k}/${origins[j].k}=${d.toFixed(2)}`)
      }
  }
  add('C2', `同侧实例原点两两相距 ${originCount > 1 ? minOrigin.toFixed(2) : '—'} ≥ 1.0（位置错开）`, near.length === 0,
    near.length ? near.slice(0, 4).join(' | ') : `${originCount} 个实例原点`)

  let minInstanceGap = Infinity
  let instanceGapPair = ''
  let instanceSphereCount = 0
  for (const side of ['reactants', 'products']) {
    const instances = []
    for (const s of target[side]) {
      if (s.spectator) continue
      for (const inst of s.instances) {
        const center = new THREE.Vector3(...inst.position)
        const spheres = []
        if (s.lattice) {
          const cfg = s.lattice
          const preset = LATTICE_PRESETS[cfg.preset]
          if (preset) {
            const model = buildLattice(preset, cfg.cells ?? [2, 2, 2], cfg.span ?? 1)
            for (const a of model.atoms) spheres.push({
              key: `${s.id}:${inst.id}:lattice:${a.key}`,
              p: new THREE.Vector3(...a.position).add(center),
              r: a.radius,
            })
          }
        } else {
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
            ...inst.rotationDeg.map((deg) => THREE.MathUtils.degToRad(deg)),
          ))
          for (const a of s.molecule.atoms) spheres.push({
            key: `${s.id}:${inst.id}:${a.id}`,
            p: new THREE.Vector3(...a.position).multiplyScalar(SCENE_SCALE).applyQuaternion(q).add(center),
            r: (a.radius ?? s.molecule.atomDefaults?.radius ?? 0.35) * SCENE_SCALE,
          })
        }
        let boundRadius = 0
        for (const sphere of spheres) boundRadius = Math.max(boundRadius, sphere.p.distanceTo(center) + sphere.r)
        instances.push({ id: `${s.id}:${inst.id}`, spheres, center, radius: boundRadius })
        instanceSphereCount += spheres.length
      }
    }
    for (let i = 0; i < instances.length; i += 1) {
      for (let j = i + 1; j < instances.length; j += 1) {
        if (instances[i].center.distanceTo(instances[j].center) - instances[i].radius - instances[j].radius >= minInstanceGap) continue
        for (const a of instances[i].spheres) {
          for (const b of instances[j].spheres) {
            const gap = a.p.distanceTo(b.p) - a.r - b.r
            if (gap < minInstanceGap) {
              minInstanceGap = gap
              instanceGapPair = `${side} ${a.key} / ${b.key}`
            }
          }
        }
      }
    }
  }
  add('C2b', `同侧活动实例真实球面最小间隙 ${Number.isFinite(minInstanceGap) ? minInstanceGap.toFixed(3) : '—'} ≥ 0.080（分子与晶格都按引擎坐标核）`, minInstanceGap >= 0.08 - 1e-9,
    Number.isFinite(minInstanceGap) ? `${instanceGapPair}；共 ${instanceSphereCount} 个渲染球` : '没有跨实例球对')

  /* D. 教材口径 */
  const oxBad = []
  for (const s of species) {
    const sum = s.molecule.atoms.reduce((n, a) => n + (a.oxidationState || 0), 0)
    const net = s.molecule.netCharge ?? 0
    if (Math.abs(sum - net) > 1e-9) oxBad.push(`${s.molecule.formula}: 化合价代数和 ${sum} ≠ 净电荷 ${net}`)
  }
  add('D1', '每个物种的化合价代数和等于净电荷', oxBad.length === 0,
    oxBad.length ? oxBad.join(' | ') : species.map((s) => `${s.molecule.formula}=${s.molecule.atoms.reduce((n, a) => n + (a.oxidationState || 0), 0)}/${s.molecule.netCharge ?? 0}`).join(' '))

  const oxidationByElement = (side) => {
    const values = {}
    for (const s of side) for (const a of s.molecule.atoms) {
      if (!values[a.element]) values[a.element] = new Set()
      values[a.element].add(a.oxidationState ?? 0)
    }
    return values
  }
  const leftOx = oxidationByElement(target.reactants)
  const rightOx = oxidationByElement(target.products)
  const changedOxidation = [...new Set([...Object.keys(leftOx), ...Object.keys(rightOx)])]
    .filter((element) => [...(leftOx[element] || [])].sort().join(',') !== [...(rightOx[element] || [])].sort().join(','))
  const claimsRedox = target.categories.includes('redox')
  const redoxBad = claimsRedox && !changedOxidation.length
    ? ['标成 redox，但所有元素在反应两侧的氧化数集合完全相同']
    : !claimsRedox && changedOxidation.length
      ? [`有氧化数变化 [${changedOxidation.join(', ')}]，却没标 redox`]
      : []
  add('D3', 'redox 分类与原子氧化数变化互洽', redoxBad.length === 0,
    redoxBad.length ? redoxBad.join(' | ') : changedOxidation.length ? `检出氧化数变化：${changedOxidation.join(', ')}` : '两侧氧化数不变，正确归入非氧化还原反应')

  /* D2 教材规则：↑/↓ 只在「反应物里没有、生成物里才出现」时标——
     反应物无气体 → 生成的气体标 ↑；反应物无固体（溶液里的反应）→ 生成的不溶固体标 ↓。
     v1 版拿 'g'/'s' 跟数据里的 'gas'/'solid' 比，want 恒为 null，这条判据空转过；
     schema v2 起词表就是短码 s/l/g/aq，与目录层 State 同一份，比较不再跨口径。 */
  const sideTerms = (side) => side.split('+').map((t) => t.trim()).filter(Boolean).map((t) => ({
    mark: (t.match(/[↑↓]$/) || [])[0] ?? null,
    body: ascify(t.replace(/[↑↓]/g, '').replace(/^\d+/, '').replace(/\((?:s|l|g|aq)\)/g, '').replace(/\s+/g, '')),
  }))
  const eqSides = String(target.equation).split(/[→=⇌]/)
  const rightMarks = Object.fromEntries(sideTerms(eqSides[1] ?? '').map((t) => [t.body, t.mark]))
  const hasGasR = target.reactants.some((s) => s.state === 'g')
  const hasSolidR = target.reactants.some((s) => s.state === 's')
  const arrowBad = []
  for (const s of target.products) {
    const name = `${s.molecule.formula}(${s.state})`
    const want = s.state === 'g' && !hasGasR ? '↑' : s.state === 's' && !hasSolidR ? '↓' : null
    const got = rightMarks[ascify(String(s.molecule.formula))]
    if (want && got === undefined) arrowBad.push(`${name} 该标 ${want}，但方程式右侧找不到这一项（写法与 molecule.formula 对不上）`)
    else if (want && got !== want) arrowBad.push(`${name} 该标 ${want}，实际标 ${got ?? '无'}`)
    else if (!want && got) arrowBad.push(`${name} 标了 ${got}，但反应物里已有${got === '↑' ? '气体' : '固体'}，按教材规则不该标`)
  }
  add('D2', '生成物相态与 ↑/↓ 一致（反应物已有同类物质时不标，标了也算错）', arrowBad.length === 0,
    arrowBad.length ? arrowBad.join(' | ')
      : `${target.products.map((p) => `${ascify(p.molecule.formula)}(${p.state}${rightMarks[ascify(String(p.molecule.formula))] ? '→' + rightMarks[ascify(String(p.molecule.formula))] : ''})`).join(' ')} · 反应物有气=${hasGasR} 有固=${hasSolidR} · equation="${target.equation}"`)

  /* G. 离子方程式：有它就得对，该有它就不能缺，不该有它就不许编。
     「算不算离子反应」看数据里是否真的出现自由离子（净电荷非 0 的物种）或有旁观离子——
     只看 state==='aq' 会把 H₂O₂(aq) 这种以分子形式溶存在的弱电解质也算成离子反应。 */
  const hasIonSpecies = species.some((s) => (s.molecule.netCharge ?? 0) !== 0)
  const hasIonizingSchematic = species.some((s) => s.ionizesInWater === true)
  const needsIonic = species.some((s) => s.spectator === true) || hasIonSpecies || hasIonizingSchematic
  if (!target.ionicEquation) {
    add('G1', '离子方程式两侧质量守恒、电荷守恒、不夹带旁观离子', needsIonic === false,
      needsIonic ? '该反应有水溶液物种（或旁观离子）却没写 ionicEquation' : '没有 ionicEquation：固相/非水相反应按教材口径不写离子方程式，也不编造')
  } else {
    let ion = null
    let ionErr = null
    try {
      ion = parseIonic(target.ionicEquation)
    } catch (err) {
      ionErr = err.message
    }
    const massBad = ion ? diff(ion.left.atoms, ion.right.atoms) : [ionErr]
    const chargeBad = ion && ion.left.charge !== ion.right.charge ? [`电荷 左 ${ion.left.charge} ↔ 右 ${ion.right.charge}`] : []
    const leaked = []
    if (ion) {
      for (const s of species.filter((x) => x.spectator === true)) {
        const want = fmt(parseFormula(stripCharge(s.molecule.formula)))
        const hasActivePool = species.some((x) => x.spectator !== true && ionKey(x) === ionKey(s))
        if (hasActivePool) continue
        for (const side of [ion.left, ion.right]) for (const t of side.terms) if (fmt(t.per) === want) leaked.push(`${s.molecule.formula} 出现在了离子方程式里`)
      }
    }
    const gBad = [...massBad, ...chargeBad, ...leaked]
    add('G1', '离子方程式两侧质量守恒、电荷守恒、不夹带旁观离子', gBad.length === 0,
      gBad.length ? `"${target.ionicEquation}" → ${gBad.join(' | ')}`
        : `"${target.ionicEquation}" 元素 ${fmt(ion.left.atoms)} = ${fmt(ion.right.atoms)}，电荷 ${ion.left.charge} = ${ion.right.charge}，旁观离子 [${species.filter((s) => s.spectator).map((s) => s.molecule.formula).join(',') || '无'}] 未混入`)
  }
  const spectatorN = species.filter((s) => s.spectator === true).length
  const ionN = species.filter((s) => (s.molecule.netCharge ?? 0) !== 0 || s.ionizesInWater === true).length
  add('G2', '该写就必须写、非离子反应就不许写', needsIonic === Boolean(target.ionicEquation),
    needsIonic && target.ionicEquation ? `离子反应（离子或电离示意物种 ${ionN} 个、旁观离子 ${spectatorN} 个）→ 已给 ionicEquation`
      : needsIonic ? `离子反应（离子或电离示意物种 ${ionN} 个、旁观离子 ${spectatorN} 个）却缺 ionicEquation`
        : target.ionicEquation ? `数据里没有自由离子或电离示意（离子物种 ${ionN} 个、旁观离子 ${spectatorN} 个）却写了 "${target.ionicEquation}"，属编造`
          : `非离子反应（离子物种 ${ionN} 个、旁观离子 ${spectatorN} 个，溶质以分子形式存在）且未写 ionicEquation —— 与教材口径一致`)

  /* ---------- schema v2：A 段高级视觉所依赖的新字段 ---------- */
  const STATES = ['s', 'l', 'g', 'aq']
  const AGGS = ['gas', 'liquid', 'precipitate']
  const AGG_STATE = { gas: 'g', liquid: 'l', precipitate: 's' }
  const BOND_TYPES = ['covalent', 'ionic', 'coordinate']
  const BOND_STYLES = ['solid', 'dashed']
  /* 教材里「溶于水但以分子形式存在、不拆成离子」的溶质（弱电解质与非电解质）。
   * H₂O₂ 是本库唯一一条。新增成员要有教材依据，不能为了让判据变绿往里塞。 */
  const MOLECULAR_AQ = new Set(['H2O2'])

  /* A5 schemaVersion：反应级和每个 molecule 级都必须是 2，漏一个就是没迁移完 */
  const verBad = []
  if (target.schemaVersion !== 2) verBad.push(`反应级 schemaVersion=${JSON.stringify(target.schemaVersion)}`)
  for (const s of species) if (s.molecule.schemaVersion !== 2) verBad.push(`${s.id}.molecule=${JSON.stringify(s.molecule.schemaVersion)}`)
  add('A5', 'schemaVersion 在反应级与每个 molecule 级都等于 2', verBad.length === 0,
    verBad.length ? verBad.join(' | ') : `反应级 + ${species.length} 个 molecule 全部为 2`)

  /* A6 macroscopic：两段宏观现象都要写成话，空串/占位都算没写 */
  const mac = target.macroscopic
  const macBad = []
  if (!mac || typeof mac !== 'object') macBad.push('缺 macroscopic')
  else {
    for (const k of ['reactants', 'products']) {
      const v = mac[k]
      if (typeof v !== 'string' || v.trim().length < 10) macBad.push(`${k}=${JSON.stringify(v)}（不足 10 字，等于没写）`)
      else if (/待补|待录入|TODO|TBD|待定/.test(v)) macBad.push(`${k} 还是占位文案`)
    }
    const extraMac = Object.keys(mac).filter((k) => k !== 'reactants' && k !== 'products')
    if (extraMac.length) macBad.push(`多出规范外的字段 [${extraMac.join(',')}]`)
  }
  add('A6', 'macroscopic 给了反应物侧与生成物侧两段完整宏观描述', macBad.length === 0,
    macBad.length ? macBad.join(' | ') : `反应物「${mac.reactants}」｜生成物「${mac.products}」`)

  const contentBad = []
  const contentSteps = target.process?.steps
  if (!Array.isArray(contentSteps) || contentSteps.length < 5) contentBad.push(`process.steps 只有 ${contentSteps?.length ?? 0} 步，无法覆盖六阶段讲解`)
  if (!Array.isArray(target.knowledge) || target.knowledge.length === 0) contentBad.push('knowledge 为空，信息卡片没有教学内容')
  if (contentSteps?.some((step) => !step.title || !step.description)) contentBad.push('有步骤缺 title 或 description')
  add('A7', '过程步骤与知识卡片均为完整内容而非空壳', contentBad.length === 0,
    contentBad.length ? contentBad.join(' | ') : `${contentSteps.length} 个过程步骤 · ${target.knowledge.length} 张知识卡片`)

  /* H1 相态词表：v2 用短码。v1 长名不会抛错，只会让判据和引擎一起空转，所以必须显式抓出来 */
  const stateBad = species.filter((s) => !STATES.includes(s.state)).map((s) => `${s.id}.state=${JSON.stringify(s.state)}`)
  add('H1', `每个物种的 state 都在 v2 短码词表 [${STATES.join(' / ')}] 内`, stateBad.length === 0,
    stateBad.length ? stateBad.join(' | ') : species.map((s) => `${s.id}=${s.state}`).join(' '))

  /* H2 强电解质拆分：溶液里的物种要么是离子（净电荷非 0），要么在白名单里，
     要么是带模型边界的分子结构示意（如 HNO₃ 的 O–H 键展示）。 */
  const aqSpecies = species.filter((s) => s.state === 'aq')
  const splitBad = aqSpecies
    .filter((s) => (s.molecule.netCharge ?? 0) === 0
      && !MOLECULAR_AQ.has(stripCharge(ascify(String(s.molecule.formula))))
      && s.ionizesInWater !== true)
    .map((s) => `${s.id}（${s.molecule.formula}）以中性分子形式标成 aq：强电解质要拆成离子，非电解质得写进 MOLECULAR_AQ 并给教材依据；若只是结构示意必须显式声明 ionizesInWater`)
  add('H2', '溶液里的强电解质已拆成离子（中性分子溶质需在白名单或显式结构示意内）', splitBad.length === 0,
    splitBad.length ? splitBad.join(' | ') : `${aqSpecies.length} 个 aq 物种 [${aqSpecies.map((s) => s.molecule.formula + ((s.molecule.netCharge ?? 0) === 0 ? (s.ionizesInWater ? '(结构示意)' : '(分子)') : '')).join(' ')}]`)

  const boundaryBad = species
    .filter((s) => s.ionizesInWater === true && (!s.molecule.modelBoundary || s.molecule.modelBoundary.trim().length < 8))
    .map((s) => `${s.id} 声明 ionizesInWater，却缺 molecule.modelBoundary（≥8 字），画面会把结构示意误读成真实分子`)
  add('H4', '水中电离的分子结构示意必须带模型边界文案', boundaryBad.length === 0,
    boundaryBad.length ? boundaryBad.join(' | ') : species.filter((s) => s.ionizesInWater === true).map((s) => `${s.id}：${s.molecule.modelBoundary}`).join(' | ') || '无此类结构示意')

  /* H3 spectator 与两侧离子账一致：漏标、错标、数目变了都抓 */
  const counterpartOf = (s) => {
    const other = target.reactants.includes(s) ? target.products : target.reactants
    const sameIon = other.filter((x) => x.state === s.state && ionKey(x) === ionKey(s))
    return sameIon.find((x) => Boolean(x.spectator) === Boolean(s.spectator)) || null
  }
  const specBad = []
  for (const s of aqSpecies) {
    const c = counterpartOf(s)
    if (s.spectator === true && !c) specBad.push(`${s.id} 打了 spectator，另一侧却找不到同种同相态的离子`)
    else if (s.spectator === true && c.coefficient !== s.coefficient) specBad.push(`${s.id} 打了 spectator，但另一侧 ${c.id} 计量数 ${c.coefficient} ≠ 本侧 ${s.coefficient}——数目变了就不是旁观离子`)
    else if (c && c.coefficient === s.coefficient && Boolean(c.spectator) !== Boolean(s.spectator)) specBad.push(`${s.id} 与另一侧 ${c.id} 是同种等量的离子，spectator 必须两侧同时打（现在本侧 ${s.spectator === true ? '打了' : '没打'}、另一侧 ${c.spectator === true ? '打了' : '没打'}）`)
    else if (s.spectator !== true && c && c.coefficient === s.coefficient) specBad.push(`${s.id} 与另一侧 ${c.id} 同种同量、都没被消耗，两侧都漏打 spectator 标记`)
  }
  const specN = species.filter((s) => s.spectator === true).length
  add('H3', 'spectator 标记与两侧离子账一致（漏标与错标都红）', specBad.length === 0,
    specBad.length ? specBad.join(' | ') : `${specN} 个旁观离子全部在另一侧有同种等量的对应物种`)

  /* I1/I2/I3 键的类型：词表 → 元素类别（读引擎那份 isMetalElement）→ 键长量级 */
  const tagBad = []
  const classBad = []
  const bondLenBad = []
  const typeCount = {}
  for (const s of species) {
    const byId = Object.fromEntries(s.molecule.atoms.map((a) => [a.id, a]))
    const bs = s.molecule.bonds || []
    const maxCovalent = Math.max(0, ...bs.filter((b) => b.type === 'covalent').map((b) => b.length))
    for (const b of bs) {
      typeCount[b.type || '(缺)'] = (typeCount[b.type || '(缺)'] || 0) + 1
      const typeOk = BOND_TYPES.includes(b.type)
      const styleOk = BOND_STYLES.includes(b.style)
      if (!typeOk) tagBad.push(`${s.id}/${b.id}.type=${JSON.stringify(b.type)}`)
      if (!styleOk) tagBad.push(`${s.id}/${b.id}.style=${JSON.stringify(b.style)}`)
      if (!typeOk || !styleOk) continue
      const els = b.atoms.map((id) => (byId[id] ? byId[id].element : null))
      if (els.some((e) => !e)) continue
      const metal = els.map((e) => isMetalElement(e))
      const mixed = metal[0] !== metal[1]
      if (metal[0] && metal[1]) classBad.push(`${s.id}/${b.id}：两端 ${els.join('—')} 都是金属，库里不该出现这种键（金属单质走 bonds 为空的晶格分支）`)
      else if (b.type === 'ionic' && !mixed) classBad.push(`${s.id}/${b.id}：标了 ionic，但两端 ${els.join('—')} 不是「一金属一非金属」`)
      else if (b.type === 'ionic' && s.state === 'aq' && (s.molecule.netCharge ?? 0) !== 0) classBad.push(`${s.id}/${b.id}：水合多原子离子内部应画共价实线，不能把 ${els.join('—')} 标成离子虚线`)
      else if (b.type === 'covalent' && mixed && !(s.state === 'aq' && (s.molecule.netCharge ?? 0) !== 0)) classBad.push(`${s.id}/${b.id}：两端 ${els.join('—')} 是金属+非金属，且不属于水合多原子离子，按引擎那份元素表应标 ionic/dashed`)
      else if (b.type === 'coordinate' && els.every((e) => e === 'S')) classBad.push(`${s.id}/${b.id}：硫代硫酸根的 S—S 是共价单键，不能画成配位虚线`)
      if (b.type === 'covalent' && b.style !== 'solid') classBad.push(`${s.id}/${b.id}：共价键画实线，style=${b.style}`)
      if ((b.type === 'ionic' || b.type === 'coordinate') && b.style !== 'dashed') classBad.push(`${s.id}/${b.id}：${b.type} 是静电作用，画虚线，style=${b.style}`)
      const aqueousMetalOxyanion = s.state === 'aq' && (s.molecule.netCharge ?? 0) !== 0 && els.includes('O') && metal.some(Boolean)
      const covalentMax = els.every((e) => e === 'S') ? 2.2 : aqueousMetalOxyanion ? 1.9 : 1.6
      if (b.type === 'covalent' && b.length > covalentMax) bondLenBad.push(`${s.id}/${b.id} 共价键长 ${b.length} Å > ${covalentMax}，超出该元素对的合理范围`)
      if (b.type === 'ionic' && b.length < 1.4) bondLenBad.push(`${s.id}/${b.id} 离子间距 ${b.length} Å < 1.4，比典型共价半径和还短`)
      if (b.type === 'ionic' && maxCovalent && b.length <= maxCovalent) bondLenBad.push(`${s.id}/${b.id} 离子间距 ${b.length} 不大于同物种内最长共价键 ${maxCovalent}`)
    }
  }
  const bondN = species.reduce((n, s) => n + (s.molecule.bonds || []).length, 0)
  add('I1', `每条键都写了 type [${BOND_TYPES.join('/')}] 与 style [${BOND_STYLES.join('/')}]`, tagBad.length === 0,
    tagBad.length ? tagBad.slice(0, 5).join(' | ') : `${bondN} 条键：${Object.entries(typeCount).map(([k, v]) => `${k}×${v}`).join(' ')}`)
  add('I2', '键的类型与两端元素金属性、与虚/实线画法互洽（金属性读引擎的 isMetalElement）', classBad.length === 0,
    classBad.length ? classBad.slice(0, 5).join(' | ') : `${bondN} 条键的 type 与 style 都与元素类别一致`)
  add('I3', '键长量级与类型互洽：一般共价 ≤1.6 Å（S—S ≤2.2 Å），离子 ≥1.4 Å 且不短于同物种内最长共价键', bondLenBad.length === 0,
    bondLenBad.length ? bondLenBad.slice(0, 5).join(' | ') : `${bondN} 条键的声明长度都落在各自类型的合理区间`)

  /* J1/J2/J3 aggregation：词表与相态互洽 → ↑/↓ 该写的必须写 → 不该写的不许写 */
  const aggBad = []
  for (const s of species) {
    if (s.aggregation === undefined) continue
    if (!AGGS.includes(s.aggregation)) aggBad.push(`${s.id}.aggregation=${JSON.stringify(s.aggregation)} 不在词表 [${AGGS.join('/')}]`)
    else if (AGG_STATE[s.aggregation] !== s.state) aggBad.push(`${s.id} aggregation=${s.aggregation} 要求 state=${AGG_STATE[s.aggregation]}，实际 ${s.state}`)
  }
  add('J1', 'aggregation 在词表内且与 state 互洽（gas⇒g · liquid⇒l · precipitate⇒s）', aggBad.length === 0,
    aggBad.length ? aggBad.join(' | ') : `${species.filter((s) => s.aggregation).length} 个物种写了聚合方式：${species.filter((s) => s.aggregation).map((s) => `${s.id}=${s.aggregation}(${s.state})`).join(' ') || '无'}`)

  const markBad = []
  for (const s of target.products) {
    const mark = rightMarks[ascify(String(s.molecule.formula))]
    const wantAgg = mark === '↑' ? 'gas' : mark === '↓' ? 'precipitate' : null
    if (wantAgg && s.aggregation !== wantAgg) markBad.push(`${s.id} 在方程式里标了 ${mark}，引擎需要 aggregation='${wantAgg}' 才知道怎么聚合，实际 ${JSON.stringify(s.aggregation)}`)
  }
  add('J2', '方程式里标了 ↑/↓ 的生成物必须给出对应的 aggregation', markBad.length === 0,
    markBad.length ? markBad.join(' | ') : `右侧标 ↑/↓ 的生成物 [${target.products.filter((s) => rightMarks[ascify(String(s.molecule.formula))]).map((s) => `${ascify(s.molecule.formula)}${rightMarks[ascify(String(s.molecule.formula))]}→${s.aggregation}`).join(' ') || '无'}]`)

  const aqReactant = target.reactants.some((s) => s.state === 'aq')
  const overBad = []
  for (const s of target.reactants) if (s.aggregation !== undefined) overBad.push(`${s.id} 是反应物：aggregation 描述的是生成物最后怎么聚合，反应物侧不该写`)
  for (const s of target.products) {
    if (s.aggregation !== 'precipitate') continue
    if (!aqReactant) overBad.push(`${s.id} 标了沉淀聚合，但反应物里没有水溶液物种——不在溶液里生成的固体不叫沉淀`)
    if (hasSolidR) overBad.push(`${s.id} 标了沉淀聚合，但反应物里已有固体，按教材口径它不算沉淀`)
  }
  add('J3', '不该写聚合的地方没写（反应物侧、非溶液反应里的固体不叫沉淀）', overBad.length === 0,
    overBad.length ? overBad.join(' | ') : `反应物侧 0 处 aggregation；沉淀聚合只在溶液反应里出现（本反应反应物含水溶液物种=${aqReactant}、含固体=${hasSolidR}）`)

  /* J4 A 段演示闸门：核心演示要的高级视觉，字段缺了就等于引擎拿不到输入 */
  const DEMO_AGGREGATION = {
    'h2-o2-combustion': { h2o: 'liquid', why: '生成液滴演示：气相反应生成的水常温凝成液滴' },
    'cuso4-naoh': { 'cu-oh2': 'precipitate', why: '蓝色絮状沉淀聚团下沉演示' },
    'fecl3-naoh-precipitation': { 'fe-oh3': 'precipitate', why: '红褐色絮状沉淀聚团下沉演示' },
  }
  const demo = DEMO_AGGREGATION[target.id]
  if (demo) {
    const { why, ...want } = demo
    const demoBad = []
    for (const [sid, agg] of Object.entries(want)) {
      const s = species.find((x) => x.id === sid)
      if (!s) demoBad.push(`找不到物种 ${sid}`)
      else if (s.aggregation !== agg) demoBad.push(`${sid}.aggregation=${JSON.stringify(s.aggregation)}，A 段要的是 '${agg}'（${why}）`)
    }
    add('J4', `核心演示闸门：${target.id} 的聚合字段必须就位`, demoBad.length === 0,
      demoBad.length ? demoBad.join(' | ') : `${Object.entries(want).map(([k, v]) => `${k}=${v}`).join(' ')} 已写出，引擎可进入${why}`)
  }

  const bubblePhases = new Set((target.knowledge || []).flatMap((note) => (note.bubbles || []).map((bubble) => bubble.phase)))
  const missingBubbles = ['break', 'form'].filter((phase) => !bubblePhases.has(phase))
  add('J5', '断键与成键阶段都有本反应自己的 knowledge.bubbles 旁白', missingBubbles.length === 0,
    missingBubbles.length ? `缺少 ${missingBubbles.join('/')} 阶段旁白` : `本反应旁白覆盖 ${[...bubblePhases].join('/')}`)

  /* K1 热化学方程式的相态短码必须和物种 state 逐条对上。
     v1 时代 h2_o2 / ch4_o2 把 H₂O 标成 gas，而热化学式与 ΔH 都按液态写，两边各说各话——
     这条判据就是为了把这个缺口焊死。匹配键用「去电荷骨架 + 净电荷」，
     电荷一侧从热化学式解析（²⁺ 这类上标），另一侧直接读 molecule.netCharge（由 D1 管）。 */
  const chargeFromToken = (t) => {
    const m = t.match(/([¹²³⁴⁵⁶⁷⁸⁹⁰]*)([⁺⁻])/)
    if (!m) return 0
    const mag = m[1] ? Number([...m[1]].map((c) => SUP[c]).join('')) || 1 : 1
    return m[2] === '⁺' ? mag : -mag
  }
  const skeleton = (t) => stripCharge(ascify(String(t).replace(/\s+/g, '').replace(/^\d+/, '')))
  const thermSide = String(target.thermochemicalEquation || '').split('Δ')[0]
  const thermTerms = thermSide
    .split(/[→=⇌]/)
    .flatMap((side) => side.split('+'))
    .map((t) => ({ raw: t.trim(), m: t.trim().match(/^(.*?)\((s|l|g|aq)[^)]*\)$/) }))
    .filter((t) => t.m)
    .map((t) => ({ raw: t.raw, code: t.m[2], key: `${skeleton(t.m[1])}|${chargeFromToken(t.m[1])}` }))
  const byKey = {}
  for (const s of species) byKey[`${skeleton(s.molecule.formula)}|${s.molecule.netCharge ?? 0}`] = s
  const kBad = []
  let kMatched = 0
  const kSkipped = []
  for (const t of thermTerms) {
    const s = byKey[t.key]
    if (!s) { kSkipped.push(t.raw); continue }
    kMatched += 1
    if (s.state !== t.code) kBad.push(`「${t.raw}」相态码 ${t.code} 与物种 ${s.id}.state=${s.state} 不一致`)
  }
  add('K1', '热化学方程式的 (s)(l)(g)(aq) 与物种 state 逐条对上', kMatched > 0 && kBad.length === 0,
    kBad.length ? kBad.join(' | ')
      : kMatched === 0 ? `热化学式里一条 (s)(l)(g)(aq) 都没解析到（原文：“${target.thermochemicalEquation}”），无从比对`
        : `${kMatched}/${thermTerms.length} 条相态码命中物种；跳过 ${kSkipped.length} 条（${kSkipped.join(' ') || '无'}，多为拆成离子建模后不再单独出现的分子式口径）`)

  /* ---------- L 组：A 段 v2.0 渲染语义的数据侧约束 ----------
   * 判据逐条对着引擎取值方式写，不是凭空定规矩：
   *   L1 引擎的密堆分支只在 state='s' 且 bonds 为空时接管固体（ReactionAnimator metallicKeysOf / lattice 分支），
   *      反过来写了键的固体就必须把每个原子都挂上键——Ca²⁺、Fe³⁺ 悬空 = 画面里那颗球孤零零飘着，
   *      而且「CaCO₃ 既含离子键又含共价键」是必修考点，漏画离子键就是教错。
   *   L1b 多原子离子晶体即使 bonds 整体为空，也必须至少有一根 ionic/dashed 局部配位；
   *      free aq ions 不在此列，金属单质与分子晶体也不按此规则误判。
   *   L2 聚合特效整团取色 = phenomenonColorOf(species.color)（reactionTracks.ts 里 aggregates.push 的 color 字段，
   *      aggregate.tsx 拿去 tint 粒子并涂给低透明度水壳），原子色不参与——原子色一律走
   *      elements.ts 的全局表（见 L6/L7），「首原子是谁」决定不了沉淀是什么色。但现象词本身必须落在教材色相区间。
   *      气泡不校：氧气泡本来就画成红球分子团，教材说的「无色」讲的是气体本身。
   *   L3 金属单质只有写成 state='s' 且 bonds 为空才会被引擎接管成「密堆块状 + 金属光泽」。
   *   L4 步骤引用必须可解析（物种 / 原子 / 键三样都得存在）。
   *   L5 spectator 只在溶液里存在，散布逻辑对固/液/气微粒没有意义。 */
  const solidSp = species.filter((s) => s.state === 's')
  const danglingBad = []
  const danglingChecked = []
  for (const s of species) {
    const bonds = s.molecule.bonds || []
    if (!bonds.length) continue
    const used = new Set(bonds.flatMap((b) => b.atoms))
    const free = s.molecule.atoms.filter((a) => !used.has(a.id)).map((a) => `${a.id}(${a.element})`)
    if (free.length) danglingBad.push(`${s.id}（state=${s.state}）有键却有悬空原子：${free.join(' ')}——离子化合物的离子键漏画了`)
    else danglingChecked.push(s.id)
  }
  add('L1', '写了键的物种不许有悬空原子（离子化合物的离子键必须画出来）', danglingBad.length === 0,
    danglingBad.length ? danglingBad.join(' | ') : `${danglingChecked.length} 个有键物种的每颗原子都至少挂上一根键；${solidSp.length} 个固体物种里，无键的是走密堆/块状分支，不在此列`)

  const ionicSolidBad = []
  const ionicSolidChecked = []
  for (const s of solidSp) {
    if (s.lattice || s.molecule.atoms.length < 2) continue
    const elements = new Set(s.molecule.atoms.map((a) => a.element))
    if (elements.size < 2) continue
    const text = `${s.molecule.name || ''} ${s.molecule.description || ''}`
    if (!/离子晶体|离子化合物/.test(text)) continue
    const hasIonic = (s.molecule.bonds || []).some((b) => b.type === 'ionic' && b.style === 'dashed')
    if (!hasIonic) ionicSolidBad.push(`${s.id}（${s.molecule.formula}）是固态离子化合物却没有任何 ionic/dashed 局部配位`)
    else ionicSolidChecked.push(`${s.molecule.formula}:${(s.molecule.bonds || []).filter((b) => b.type === 'ionic').length}`)
  }
  add('L1b', '固态多原子离子化合物必须有局部 ionic/dashed 配位（不误连自由水合离子）', ionicSolidBad.length === 0,
    ionicSolidBad.length ? ionicSolidBad.join(' | ') : `${ionicSolidChecked.length} 个离子化合物均有局部虚线：${ionicSolidChecked.join(' / ')}`)

  const aqueousIonBad = []
  const aqueousIonChecked = []
  for (const s of aqSpecies) {
    if ((s.molecule.netCharge ?? 0) === 0 || s.molecule.atoms.length < 2) continue
    const bonds = s.molecule.bonds || []
    if (!bonds.length || bonds.some((b) => b.type !== 'covalent' || b.style !== 'solid')) {
      aqueousIonBad.push(`${s.id}（${s.molecule.formula}）是水合多原子离子，内部必须画共价实线，不能画离子虚线或留空`)
    } else aqueousIonChecked.push(s.molecule.formula)
  }
  add('L1c', '水合多原子离子内部只用共价实线（自由离子之间不连线）', aqueousIonBad.length === 0,
    aqueousIonBad.length ? aqueousIonBad.join(' | ') : `${aqueousIonChecked.length} 个水合多原子离子内部均为共价实线：${aqueousIonChecked.join(' / ')}`)

  const hueOf = (hex) => {
    const n = String(hex).replace('#', '')
    if (!/^[0-9a-f]{6}$/i.test(n)) return null
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255)
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    const d = max - min
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
    let h = 0
    if (d !== 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6)
      else if (max === g) h = 60 * ((b - r) / d + 2)
      else h = 60 * ((r - g) / d + 4)
      if (h < 0) h += 360
    }
    return { h, s, l }
  }
  /** 教材现象词 → 允许的颜色区间（HSLL 判据写死在这里，改口径就改这张表） */
  const PHENOMENON_HUE = [
    { re: /无色|白色|银白/, test: (c) => c.s <= 0.2 || c.l >= 0.8, say: '无色/白色/银白：低饱和或高明度' },
    { re: /黑/, test: (c) => c.l <= 0.35, say: '黑色：明度 ≤0.35' },
    { re: /蓝/, test: (c) => c.h >= 185 && c.h <= 290 && c.s >= 0.3, say: '蓝色：色相 185°~290°' },
    { re: /红褐|红棕|棕/, test: (c) => c.h >= 8 && c.h <= 45 && c.s >= 0.35, say: '红褐/棕：色相 8°~45°' },
    { re: /紫红|紫/, test: (c) => (c.h >= 265 && c.h <= 340) || (c.h >= 250 && c.h <= 285), say: '紫/紫红：色相 265°~340°' },
    { re: /浅绿|绿/, test: (c) => c.h >= 80 && c.h <= 175, say: '绿色：色相 80°~175°' },
    { re: /黄/, test: (c) => c.h >= 40 && c.h <= 80, say: '黄色：色相 40°~80°' },
  ]
  const tintBad = []
  const tintRows = []
  for (const s of species) {
    if (s.aggregation !== 'precipitate' && s.aggregation !== 'liquid') continue
    const word = String(s.color || '')
    const rule = PHENOMENON_HUE.find((p) => p.re.test(word))
    if (!rule) { tintBad.push(`${s.id} 的现象色「${word}」不在色相表里，聚合特效取不到色`); continue }
    const hex = phenomenonColorOf(word)
    const c = hueOf(hex)
    if (!c) { tintBad.push(`现象色表里「${word}」对应的 ${hex} 不是 6 位十六进制`); continue }
    tintRows.push(`${s.id}(${s.aggregation})「${word}」→ ${hex} 色相 ${c.h.toFixed(0)}°`)
    if (!rule.test(c))
      tintBad.push(`${s.id} 的现象词「${word}」解析成 ${hex}（色相 ${c.h.toFixed(0)}°、饱和 ${c.s.toFixed(2)}、明度 ${c.l.toFixed(2)}），与教材区间不符——要求 ${rule.say}`)
  }
  add('L2', '沉淀/液滴的宏观色只由 species.color 的现象词经现象色表决定（原子色不参与），现象色必须落在该现象词的教材色相区间', tintBad.length === 0,
    tintBad.length ? tintBad.join(' | ') : tintRows.length ? tintRows.join(' | ') : '本反应没有 precipitate / liquid 聚合物种')

  /* L6：数据层不再携带渲染色。之前 300 多个 atom.color 让「改全局配色表」改不动画面，
   * 也让同一个元素在不同反应里出现两三种颜色；这条判据把这条路堵死。 */
  const colorFieldBad = []
  for (const s of species) {
    const m = s.molecule
    if (m.atomDefaults && 'color' in m.atomDefaults) colorFieldBad.push(`${s.id}.atomDefaults.color`)
    if (m.bondDefaults && 'color' in m.bondDefaults) colorFieldBad.push(`${s.id}.bondDefaults.color`)
    for (const a of m.atoms || []) if ('color' in a) colorFieldBad.push(`${s.id}:${a.id}.color`)
    for (const b of m.bonds || []) if ('color' in b) colorFieldBad.push(`${s.id} 键 ${b.id}.color`)
  }
  add('L6', '数据层不携带任何渲染色字段，元素色只认 src/engine/elements.ts 的全局表', colorFieldBad.length === 0,
    colorFieldBad.length ? colorFieldBad.slice(0, 6).join(' , ') : `${species.length} 个物种的 atom/bond/defaults 里零 color 字段`)

  /* L7：全局元素表要符合教材口径。判据刻意不核对具体十六进制（那等于手抄第二张表），
   * 而是核对色相与明度区间——教材说「氧红、氢白、碳黑、氮蓝、氯绿、钠紫」，就把这六句翻成区间。
   * 每一档配一个「必须量不出来」的反例来证明尺子有分辨力：有彩色反转色相 180°（红↔青、蓝↔橙），
   * 白和黑本来就没有色相，转色相永远命中，所以改它们的饱和度与明度来当反例。 */
  const flip = (c) => ({ ...c, h: (c.h + 180) % 360 })
  const BAND = {
    H: { say: '氢白：低饱和或高明度', test: (c) => c.s <= 0.2 || c.l >= 0.8, counter: (c) => ({ ...c, s: 0.85, l: 0.45 }) },
    C: { say: '碳黑：明度 ≤0.35', test: (c) => c.l <= 0.35, counter: (c) => ({ ...c, l: 0.85 }) },
    N: { say: '氮蓝：色相 200°~260°', test: (c) => c.h >= 200 && c.h <= 260, counter: flip },
    O: { say: '氧红：色相 ≥340° 或 ≤20° 且饱和 ≥0.5', test: (c) => (c.h >= 340 || c.h <= 20) && c.s >= 0.5, counter: flip },
    Cl: { say: '氯绿：色相 80°~175°', test: (c) => c.h >= 80 && c.h <= 175, counter: flip },
    Na: { say: '钠紫：色相 250°~300°', test: (c) => c.h >= 250 && c.h <= 300, counter: flip },
  }
  const ION_BAND = {
    'Cu2+': { say: '铜离子蓝色：色相 185°~260°', test: (c) => c.h >= 185 && c.h <= 260 && c.s >= 0.3, counter: flip },
    'Fe2+': { say: '亚铁离子浅绿色：色相 80°~175°', test: (c) => c.h >= 80 && c.h <= 175, counter: flip },
    'Fe3+': { say: '铁离子黄棕色：色相 25°~60°', test: (c) => c.h >= 25 && c.h <= 60 && c.s >= 0.4, counter: flip },
  }
  const blind = []
  for (const [symbol, band] of Object.entries(BAND)) {
    const hex = atomColorOf(symbol, 0)
    const c = hueOf(hex)
    if (!c || !band.test(c)) blind.push(`${symbol} 的 ${hex} 连自己那档区间都没命中，判据无意义`)
    else if (band.test(band.counter(c))) blind.push(`${symbol} 的期望区间连反例都放过，区间写得形同虚设`)
  }
  for (const [key, band] of Object.entries(ION_BAND)) {
    const hex = atomColorOf(key.replace(/(\d*)([+-])$/, ''), 0)
    const c = hueOf(hex)
    if (band.test(c)) blind.push(`${key} 的白名单区间把同元素单质色 ${hex} 也算命中，离子覆盖没被真正区分开`)
  }
  const bandBad = [...blind]
  const bandRows = []
  const usedSymbols = new Set()
  for (const s of species) {
    for (const a of s.molecule.atoms) {
      const hex = atomColorOf(a.element, a.charge)
      const c = hueOf(hex)
      if (!c) { bandBad.push(`${s.id}:${a.id} 取色 ${hex} 解析失败`); continue }
      const key = speciesColorKey(a.element, a.charge)
      const band = (key && ION_BAND[key]) || BAND[a.element]
      if (band && !band.test(c))
        bandBad.push(`${s.id}:${a.id} ${a.element}${a.charge ? `(${a.charge > 0 ? '+' : ''}${a.charge})` : ''} 取到 ${hex}（色相 ${c.h.toFixed(0)}°、饱和 ${c.s.toFixed(2)}、明度 ${c.l.toFixed(2)}），不合「${band.say}」`)
      if (band) usedSymbols.add(key ? `${key}→${hex}` : `${a.element}→${hex}`)
    }
  }
  add('L7', '全局元素配色表符合教材口径（氢白/碳黑/氧红/氮蓝/氯绿/钠紫 + 离子白名单按色相区间核，不核对具体 hex）', bandBad.length === 0,
    bandBad.length ? bandBad.slice(0, 6).join(' | ')
      : `本文件用到的取色：${[...usedSymbols].sort().join(' ')}；白名单共 ${SPECIES_COLOR_KEYS.length} 条（${SPECIES_COLOR_KEYS.join('/')}）`)

  const steps = (target.process && target.process.steps) || []
  const refBad = []
  for (const st of steps) {
    for (const ref of st.bondRefs || []) {
      const [spId, bondId] = ref.split(':')
      const s = species.find((x) => x.id === spId)
      if (!s) { refBad.push(`${st.id}.bondRefs「${ref}」指向不存在的物种`); continue }
      if (!(s.molecule.bonds || []).some((x) => x.id === bondId))
        refBad.push(`${st.id}.bondRefs「${ref}」在该物种的键里找不到（现有键：${(s.molecule.bonds || []).map((x) => x.id).join(' ') || '无键'}）`)
    }
    for (const ref of st.atomRefs || []) {
      const [spId, atomId] = ref.split(':')
      const s = species.find((x) => x.id === spId)
      if (!s) { refBad.push(`${st.id}.atomRefs「${ref}」指向不存在的物种`); continue }
      if (!s.molecule.atoms.some((a) => a.id === atomId)) refBad.push(`${st.id}.atomRefs「${ref}」指向不存在的原子`)
    }
  }
  add('L4', '步骤里的 atomRefs / bondRefs 全部解析得到（物种与原子/键都存在）', refBad.length === 0,
    refBad.length ? refBad.join(' | ') : `${steps.length} 个步骤共 ${steps.reduce((a, s) => a + (s.bondRefs || []).length + (s.atomRefs || []).length, 0)} 条引用全部可解析`)

  /* L3 金属单质的画法前置：引擎里 state='s' + bonds 空 + 全体原子是金属，才会走
     「密堆块状 + metal 材质」这条分支（metallicKeysOf）。写成溶液或补一根键，铁就退化成一颗塑料球。 */
  const metalElemBad = []
  const metalElems = []
  for (const s of species) {
    const atoms = s.molecule.atoms
    if (atoms.length !== 1 || !isMetalElement(atoms[0].element)) continue
    if ((s.molecule.netCharge ?? 0) !== 0) continue
    metalElems.push(s.id)
    if (s.state !== 's') metalElemBad.push(`${s.id}（${atoms[0].element} 单质）state=${s.state}，应为 's'`)
    if ((s.molecule.bonds || []).length) metalElemBad.push(`${s.id}（${atoms[0].element} 单质）写了 ${(s.molecule.bonds || []).length} 根键，密堆/金属光泽分支会失效`)
  }
  add('L3', '金属单质物种一律 state=s 且 bonds 为空（引擎据此走密堆块状 + 金属光泽）', metalElemBad.length === 0,
    metalElemBad.length ? metalElemBad.join(' | ') : `${metalElems.length} 个金属单质物种 [${metalElems.join(' ')}] 全部走密堆块状分支`)

  const specPhaseBad = []
  for (const s of species) {
    if (s.spectator !== true) continue
    if (s.state !== 'aq') specPhaseBad.push(`${s.id} 标了 spectator 但 state=${s.state}：旁观者只在溶液里存在`)
  }
  add('L5', 'spectator 物种必须处于水溶液相（state=aq）', specPhaseBad.length === 0,
    specPhaseBad.length ? specPhaseBad.join(' | ') : `${species.filter((s) => s.spectator === true).length} 个旁观离子物种全部 state=aq`)

  const latticeBad = []
  const latticeUsed = []
  for (const s of species) {
    if (s.lattice === undefined) continue
    const cfg = s.lattice
    const preset = cfg && LATTICE_PRESETS[cfg.preset]
    if (s.state !== 's') latticeBad.push(`${s.id} 写了 lattice 但 state=${s.state}：晶格只表示块状固体`)
    else if (s.molecule.atoms.length !== 1) latticeBad.push(`${s.id} 写了 lattice 但分子有 ${s.molecule.atoms.length} 颗原子：当前只允许单原子金属`)
    else if ((s.molecule.bonds || []).length) latticeBad.push(`${s.id} 写了 lattice 但仍有 ${s.molecule.bonds.length} 根键：会与晶格表示冲突`)
    else if (!isMetalElement(s.molecule.atoms[0].element)) latticeBad.push(`${s.id} 写了 lattice 但 ${s.molecule.atoms[0].element} 不是金属：不能套金属密堆预设`)
    else if (!preset) latticeBad.push(`${s.id}.lattice.preset=${JSON.stringify(cfg?.preset)} 不在引擎预设表里`)
    else if (preset.species.length !== 1 || preset.species[0].element !== s.molecule.atoms[0].element || preset.formula !== s.molecule.formula) latticeBad.push(`${s.id} 的晶格预设 ${cfg.preset} 与物种 ${s.molecule.formula} 不一致`)
    else {
      const cells = cfg.cells ?? [2, 2, 2]
      const span = cfg.span ?? 1
      if (!Array.isArray(cells) || cells.length !== 3 || cells.some((n) => !Number.isInteger(n) || n < 1 || n > 4)) latticeBad.push(`${s.id}.lattice.cells=${JSON.stringify(cells)}：反应场景只允许 1~4 的整数超胞`)
      else if (!Number.isFinite(span) || span <= 0 || span > 3) latticeBad.push(`${s.id}.lattice.span=${JSON.stringify(span)}：应在 (0,3] 场景单位内`)
      else latticeUsed.push(`${s.id}=${cfg.preset}(${cells.join('×')},span=${span})`)
    }
  }
  add('L8', 'lattice 只用于单原子无键金属，且 preset / 元素 / 超胞 / 尺度与引擎预设一致', latticeBad.length === 0,
    latticeBad.length ? latticeBad.join(' | ') : latticeUsed.length ? latticeUsed.join('；') : '本文件没有晶格物种')

  /* E. 能量算术 */
  const e = target.energy
  if (!e) {
    add('E1', '能量字段存在', false, '没有 energy')
    add('E2', 'note 里的生成焓核算链能重算', false, '没有 energy')
    add('E3', '核算链结果与页面 ΔH 对得上（或有书面解释）', false, '没有 energy')
  } else {
    const rhs = e.reactionHeat
    const dirBad = []
    if ((rhs.value > 0) !== (e.flow === 'endothermic')) dirBad.push(`flow=${e.flow} 与 ΔH=${rhs.value} 的符号不匹配`)
    const fwd = e.activationEnergy?.uncatalyzed?.value
    const rev = e.activationEnergy?.reverse?.value
    if (Number.isFinite(fwd) && Number.isFinite(rev)) {
      const gap = fwd - rev
      if (Math.abs(gap - rhs.value) > 0.1) dirBad.push(`Ea正−Ea逆=${gap.toFixed(2)} ≠ ΔH=${rhs.value}（两者口径需一致）`)
    }
    add('E1', '吸放热方向与 Ea 正逆差自洽', dirBad.length === 0,
      dirBad.length ? dirBad.join(' | ') : `ΔH=${rhs.value} flow=${e.flow}${Number.isFinite(rev) ? ` Ea=${fwd}/${rev}（差 ${(fwd - rev).toFixed(1)}）` : ` Ea正=${fwd}（未给逆反应能垒）`}`)

    const chain = extractChain(rhs.note)
    if (!chain) {
      add('E2', 'note 里的生成焓核算链能重算', true, 'note 没有「算式 = 结果 kJ」形式的核算链，跳过（该文件的数值口径见 note 正文）')
    } else {
      const off = Math.abs(chain.value - chain.claimed)
      add('E2', `核算链 ${chain.expr} = ${chain.claimed}`, off <= 0.15,
        `重算得 ${chain.value.toFixed(3)}，note 声称 ${chain.claimed}，偏差 ${off.toFixed(3)}`)
    }
    if (!chain) {
      add('E3', '核算链结果与页面 ΔH 对得上（或有书面解释）', true, '无核算链，跳过')
    } else {
      const off = Math.abs(chain.claimed - rhs.value)
      const documented = /相差|量级|≈|约|近似|估算|口径/.test(rhs.note || '') && (rhs.note || '').includes(String(Math.abs(rhs.value)))
      add('E3', '核算链结果与页面 ΔH 对得上（或有书面解释）', off <= 0.15 || documented,
        off <= 0.15 ? `核算链 ${chain.claimed} == ΔH ${rhs.value}` : documented ? `核算链 ${chain.claimed} 与 ΔH ${rhs.value} 不同口径，note 已写明` : `核算链 ${chain.claimed} 与 ΔH ${rhs.value} 相差 ${off.toFixed(2)}，note 没有交代`)
    }
  }

  /* F. 引擎审计 */
  const sweepAspects = [0.6, 0.7, 0.8, 0.953, 1.0, 1.2, 1.5, 1.8, 2.1, 2.4]
  let measuredNote = ''
  if (MEASURED) {
    measuredNote = MEASURED.measured.filter((m) => m.aspect).map((m) => m.aspect)
  }
  const aspects = [...new Set([...sweepAspects, ...measuredNote])]
  const views = aspects.map((aspect) => ({ cameraZ: 11, fovDeg: 45, aspect }))
  const engBad = []
  let atomCount = 0
  let minCoord = Infinity
  let maxCoord = -Infinity
  let scaleMin = Infinity
  let scaleMax = -Infinity
  for (const v of views) {
    let t
    try {
      t = buildTracks(target, v)
    } catch (err) {
      engBad.push(`aspect ${v.aspect} 直接抛错：${err.message}`)
      continue
    }
    atomCount = t.atoms.length
    scaleMin = Math.min(scaleMin, t.layout.scale)
    scaleMax = Math.max(scaleMax, t.layout.scale)
    for (const a of t.atoms) {
      if (a.spots.length !== PHASE_STOPS.length) engBad.push(`${a.key} 关键帧数 ${a.spots.length} ≠ ${PHASE_STOPS.length}`)
      for (const s of a.spots) {
        const x = Number(s.x), y = Number(s.y), z = Number(s.z)
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) engBad.push(`${a.key}@aspect${v.aspect} 出现 NaN`)
        minCoord = Math.min(minCoord, x, y)
        maxCoord = Math.max(maxCoord, x, y)
        const depth = (v.cameraZ - z) / v.cameraZ
        const halfH = v.cameraZ * Math.tan((v.fovDeg * Math.PI) / 360)
        const room = (half) => half * depth - 0.35 - a.radius
        if (Math.abs(x) > room(halfH * v.aspect) || Math.abs(y) > room(halfH)) engBad.push(`${a.key}@aspect${v.aspect} 出画 (${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)})`)
      }
      for (const o of a.opacity) if (!(o >= 0 && o <= 1)) engBad.push(`${a.key} 不透明度越界 ${o}`)
    }
    for (const b of t.bonds) for (const g of b.grow) if (!(g >= 0 && g <= 1)) engBad.push(`${b.key} 合拢度越界 ${g}`)
  }
  add('F1', `${aspects.length} 种画幅（0.6~2.4 + 浏览器实测${MEASURED ? ' ' + measuredNote.join('/') : ''}）下 ${atomCount} 颗原子 × ${PHASE_STOPS.length} 停点全部有限且在取景框内`, engBad.length === 0,
    engBad.length ? engBad.slice(0, 5).join(' | ') : `x/y 范围 [${minCoord.toFixed(2)}, ${maxCoord.toFixed(2)}] · layoutScale ${scaleMin.toFixed(3)}~${scaleMax.toFixed(3)}`)

  return out
}

function diff(a, b) {
  const els = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
  return els.filter((e) => a[e] !== b[e]).map((e) => `${e}: ${a[e] ?? 0} ↔ ${b[e] ?? 0}`)
}

/* ---------- 0-20% 靠近位移（单团簇与多团簇都必须产生可见位移） ---------- */
function approachSpread(reaction, aspect) {
  const t = buildTracks(reaction, { cameraZ: 11, fovDeg: 45, aspect })
  let max = 0
  for (const a of t.atoms) max = Math.max(max, Math.hypot(a.spots[1].x - a.spots[0].x, a.spots[1].y - a.spots[0].y, a.spots[1].z - a.spots[0].z))
  return max
}

/* ---------- 主流程 ---------- */
const ref = load('reaction_h2_o2.json')
const target = load('reaction_caco3_calcination.json')
const results = checks(target, ref)

console.log('== 真实文件：src/data/reaction_caco3_calcination.json ==')
for (const r of results) console.log(`  ${r.pass ? '✓' : '✗'} [${r.id}] ${r.name}\n      ${r.detail}`)
let failed = results.filter((r) => !r.pass).length

console.log('\n== 引擎缺口复核（同一条判据跑两个文件）==')
for (const aspect of [0.953, 1.5]) {
  const a0 = approachSpread(target, aspect)
  const a1 = approachSpread(ref, aspect)
  const ok = a0 > 0.1 && a1 > 0.1
  console.log(`  ${ok ? '✓' : '✗'} aspect=${aspect}：CaCO₃ 0→20% 位移 ${a0.toFixed(4)}（单团簇，期望 >0.1） | H₂+O₂ 位移 ${a1.toFixed(4)}（多团簇阳性对照，期望 >0.1）`)
  if (!ok) failed += 1
}

console.log('\n== 步骤字幕与动画阶段 ==')
const captionCases = [
  {
    file: 'reaction_caco3_calcination.json',
    points: [[10, null, 'approach'], [25, null, 'stretch'], [40, 's1', 'break'], [60, 's2', 'rearrange'], [75, 's3', 'form'], [90, 's4', 'separate'], [95, 's5', 'separate']],
  },
  {
    file: 'reaction_h2_o2.json',
    points: [[10, null, 'approach'], [40, 's1', 'break'], [47, 's2', 'break'], [60, null, 'rearrange'], [75, 's3', 'form'], [79, 's4', 'form'], [90, 's5', 'separate']],
  },
  {
    file: 'reaction_no2_h2o.json',
    points: [[10, 's1', 'approach'], [40, 's2', 'break'], [60, 's3', 'rearrange'], [75, 's4', 'form'], [90, 's5', 'separate']],
  },
]
const captionRows = []
for (const item of captionCases) {
  const data = load(item.file)
  for (const [progress, stepId, phase] of item.points) {
    const active = stepAt(data, progress)
    const pass = active.phase === phase && (active.step?.id ?? null) === stepId
    captionRows.push({ file: item.file, progress, expectedStep: stepId, expectedPhase: phase, actualStep: active.step?.id ?? null, actualPhase: active.phase, pass })
    console.log(`  ${pass ? '✓' : '✗'} ${item.file} @${progress}%：${active.phase} / ${active.step?.id ?? '阶段概述'}（期望 ${phase} / ${stepId ?? '阶段概述'}）`)
    if (!pass) failed += 1
  }
}
const legacyAt10 = (() => {
  const steps = target.process.steps
  const total = steps.reduce((sum, step) => sum + step.durationMs, 0)
  const time = total * 0.1
  let elapsed = 0
  for (const step of steps) {
    elapsed += step.durationMs
    if (time < elapsed) return step.id
  }
  return steps.at(-1).id
})()
const captionControl = legacyAt10 === 's1' && stepAt(target, 10).step === null
captionRows.push({ control: 'legacy-linear-timeline', legacyStepAt10: legacyAt10, phaseAlignedStepAt10: stepAt(target, 10).step?.id ?? null, pass: captionControl })
console.log(`  ${captionControl ? '✓' : '✗'} 阳性对照：旧线性时间轴在 10% 显示 ${legacyAt10}，新阶段映射显示阶段概述`)
if (!captionControl) failed += 1

console.log('\n== 旁观离子静态背景 ==')
const spectatorRows = []
const samePoint = (a, b) => a.distanceTo(b) < 1e-6
const pointInFrame = (point, radius, view) => {
  const halfH = view.cameraZ * Math.tan((view.fovDeg * Math.PI) / 360)
  const depth = (view.cameraZ - point.z) / view.cameraZ
  return Math.abs(point.x) <= halfH * view.aspect * depth - 0.35 - radius && Math.abs(point.y) <= halfH * depth - 0.35 - radius
}
const minClearance = (list) => {
  let min = Infinity
  for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) min = Math.min(min, list[i].p.distanceTo(list[j].p) - list[i].radius - list[j].radius)
  return min
}
const clearanceBetween = (a, b) => {
  let min = Infinity
  for (const left of a) for (const right of b) min = Math.min(min, left.p.distanceTo(right.p) - left.radius - right.radius)
  return min
}
for (const file of fs.readdirSync(DATA).filter((name) => /^reaction_.*\.json$/.test(name)).sort()) {
  const data = load(file)
  const sources = data.reactants.filter((species) => species.spectator)
  if (!sources.length) continue
  const spectatorKey = (species) => `${species.molecule.formula}:${species.molecule.netCharge ?? 0}`
  const representativeSpectators = sources.filter(
    (species, index) => sources.findIndex((item) => spectatorKey(item) === spectatorKey(species)) === index,
  )
  const sourceCopies = representativeSpectators.length
  const sourceAtoms = representativeSpectators.reduce((sum, species) => sum + species.molecule.atoms.length, 0)
  for (const aspect of [0.6, 0.953, 1.5, 2.4]) {
    const view = { cameraZ: 11, fovDeg: 45, aspect }
    const tracks = buildTracks(data, view)
    const bgAtoms = tracks.atoms.filter((atom) => atom.key.includes(':bg-'))
    const bgBonds = tracks.bonds.filter((bond) => bond.key.includes(':bg-'))
    const atomKeys = new Set(tracks.atoms.map((atom) => atom.key))
    const cloneWithoutSpectators = clone(data)
    cloneWithoutSpectators.reactants = cloneWithoutSpectators.reactants.filter((species) => !species.spectator)
    cloneWithoutSpectators.products = cloneWithoutSpectators.products.filter((species) => !species.spectator)
    const plain = buildTracks(cloneWithoutSpectators, view)
    const activeAtoms = tracks.atoms.filter((atom) => !atom.key.includes(':bg-'))
    const activeBonds = tracks.bonds.filter((bond) => !bond.key.includes(':bg-'))
    const bgSpots = bgAtoms.map((atom) => ({ p: atom.spots[0], radius: atom.radius }))
    const activeSpots = activeAtoms.flatMap((atom) => atom.spots.map((p) => ({ p, radius: atom.radius })))
    const overlapControl = bgSpots.length > 0 && minClearance([bgSpots[0], { ...bgSpots[0], p: bgSpots[0].p.clone() }]) < 0
    const rows = [
      ['SP1', tracks.layout.spectatorCount === sourceCopies, `背景实例 ${tracks.layout.spectatorCount} = spectator 物种数 ${sourceCopies}（每种 1 团示意）`],
      ['SP2', bgAtoms.length === sourceAtoms, `背景原子 ${bgAtoms.length} = 各 spectator 物种原子数之和 ${sourceAtoms}`],
      ['SP3', new Set(tracks.atoms.map((atom) => atom.key)).size === tracks.atoms.length && new Set(tracks.bonds.map((bond) => bond.key)).size === tracks.bonds.length, '原子/键 key 全局唯一'],
      ['SP4', bgAtoms.every((atom) => atom.spots.every((point) => samePoint(point, atom.spots[0]))), '背景原子七帧静止'],
      ['SP5', bgBonds.every((bond) => bond.opacity.every((value) => value === 1) && bond.grow.every((value) => value === 1)), '背景键七帧恒闭合'],
      ['SP6', bgAtoms.every((atom) => atom.spots.every((point) => pointInFrame(point, atom.radius, view))), '背景原子逐帧在框内'],
      ['SP7', bgAtoms.every((atom) => atom.spots[0].z + atom.radius < tracks.layout.zone.z - 0.3), '背景位于反应区后侧'],
      ['SP8', bgBonds.every((bond) => atomKeys.has(bond.from) && atomKeys.has(bond.to)), '背景键端点全部可解析'],
      ['SP9', activeAtoms.length === plain.atoms.length && activeAtoms.every((atom, index) => atom.key === plain.atoms[index].key && atom.spots.every((point, stop) => samePoint(point, plain.atoms[index].spots[stop]))) && activeBonds.length === plain.bonds.length && activeBonds.every((bond, index) => bond.key === plain.bonds[index].key && bond.from === plain.bonds[index].from && bond.to === plain.bonds[index].to), '剔除 spectator 后普通轨道逐值不变'],
      ['SP10', minClearance(bgSpots) >= -1e-6, `背景副本互不重叠（最小球面间隙 ${minClearance(bgSpots).toFixed(4)}）`],
      ['SP11', clearanceBetween(bgSpots, activeSpots) >= -1e-6, `背景与全部活动原子关键帧互不重叠（最小球面间隙 ${clearanceBetween(bgSpots, activeSpots).toFixed(4)}）`],
      ['SP12', overlapControl, '阳性对照：把两颗背景球刻意重合，碰撞判据必须变红'],
    ]
    for (const [id, pass, detail] of rows) {
      spectatorRows.push({ file, aspect, id, pass, detail })
      console.log(`  ${pass ? '✓' : '✗'} ${file} aspect=${aspect} [${id}] ${detail}`)
      if (!pass) failed += 1
    }
  }
}

const duplicateSpectatorData = load('reaction_na2s2o3_h2so4.json')
const sulfateSource = duplicateSpectatorData.reactants.find((species) => species.id === 'so4')
const duplicateSulfate = clone(sulfateSource)
duplicateSulfate.id = 'so4-duplicate-id'
duplicateSulfate.molecule.name = '重复 ID 的硫酸根对照'
duplicateSpectatorData.reactants.push(duplicateSulfate)
const duplicateSpectatorTracks = buildTracks(duplicateSpectatorData, { cameraZ: 11, fovDeg: 45, aspect: 0.953 })
const sulfateBackgroundKeys = duplicateSpectatorTracks.atoms
  .filter((atom) => atom.key.includes(':bg-') && atom.speciesFormula === 'SO4-2')
  .map((atom) => atom.key)
const duplicateSpectatorControl = duplicateSpectatorTracks.layout.spectatorCount === 2 && sulfateBackgroundKeys.length === 5
spectatorRows.push({ control: 'same-formula-different-id', spectatorCount: duplicateSpectatorTracks.layout.spectatorCount, sulfateAtoms: sulfateBackgroundKeys.length, pass: duplicateSpectatorControl })
console.log(`  ${duplicateSpectatorControl ? '✓' : '✗'} 阳性对照：同化学式不同 ID 的硫酸根只保留 1 团（背景 ${duplicateSpectatorTracks.layout.spectatorCount} 团，硫酸根原子 ${sulfateBackgroundKeys.length} 颗）`)
if (!duplicateSpectatorControl) failed += 1

/* 阳性对照：每条判据都要能在被改坏时变红 */
const MUTANTS = [
  ['M1 删掉 CO₂ 的一个氧', (d) => { const co2 = d.products.find((p) => p.id === 'co2'); co2.molecule.atoms = co2.molecule.atoms.slice(0, -1) }, ['B2', 'B3']],
  ['M2 把 O2 挪到与 O1 同一位置', (d) => { const s = d.reactants[0]; s.molecule.atoms[2].position = [...s.molecule.atoms[1].position] }, ['C1']],
  ['M3 改错键长声明', (d) => { d.reactants[0].molecule.bonds[0].length = 2.5 }, ['A3']],
  ['M4 把 Ca 的 +2 改成 +1', (d) => { d.reactants[0].molecule.atoms.find((a) => a.element === 'Ca').oxidationState = 1 }, ['D1']],
  ['M5 把 ΔH 改成 999（note 没交代）', (d) => { d.energy.reactionHeat.value = 999 }, ['E1', 'E3']],
  ['M6 实例坐标写成 null', (d) => { d.reactants[0].instances[0].position[0] = null }, ['A2']],
  ['M7 删掉 thermochemicalEquation', (d) => { delete d.thermochemicalEquation }, ['A1']],
  ['M8 把生成物推到框外', (d) => { d.products.find((p) => p.id === 'co2').instances[0].position = [40, 0, 0] }, ['F1']],
  ['M9 把 CO₂ 的相态改成固体（于是方程式里的 ↑ 变成多余）', (d) => { d.products.find((p) => p.id === 'co2').state = 'solid' }, ['D2']],
  ['M10 让一条键指向不存在的原子', (d) => { d.reactants[0].molecule.bonds[0].atoms = ['C1', 'O9'] }, ['A2']],
  ['M11 把 CO₂ 的化学式写成 CO（原子表不变）', (d) => { d.products.find((p) => p.id === 'co2').molecule.formula = 'CO' }, ['A4']],
  ['M12 把核算式里的 −1206.87 改成 −1260.87', (d) => { d.energy.reactionHeat.note = d.energy.reactionHeat.note.replace('1206.87', '1260.87') }, ['E2']],
  ['M13 给 CaO 多加一个多余的 ↓（反应物本就是固体）', (d) => { d.equation = d.equation.replace('CaO +', 'CaO↓ +') }, ['D2']],
  ['M14 把 ionicEquation 插在 thermochemicalEquation 之后（顺序错）', (d) => { d.ionicEquation = 'CaCO₃ → CaO + CO₂↑' }, ['A1', 'G2']],
]

console.log('\n== 阳性对照：故意改坏后，指定判据必须变红 ==')
const controlRows = []
for (const [name, mutate, expect] of MUTANTS) {
  const d = clone(target)
  mutate(d)
  let rows = []
  try {
    rows = checks(d, ref).filter((r) => !r.pass)
  } catch (err) {
    rows = [{ id: 'throw', detail: '抛错：' + err.message }]
  }
  const hit = rows.map((r) => r.id)
  const missing = expect.filter((id) => !hit.includes(id))
  controlRows.push({ name, expect, hit, missing })
  console.log(`  ${missing.length === 0 ? '✓' : '✗'} ${name} → 变红 [${hit.join(',')}]${missing.length ? `  期望变红但漏检 [${missing.join(',')}]` : ''}`)
  if (missing.length) failed += 1
}

/* 新交付的溶液相反应：把 ionicEquation / D2 这套新判据也照同一规矩验一遍「改坏就会红」 */
const ION_FILE = 'reaction_fe_cuso4.json'
const ionTarget = load(ION_FILE)
console.log(`\n== 新交付文件：src/data/${ION_FILE} ==`)
const ionResults = checks(ionTarget, ref)
for (const r of ionResults) console.log(`  ${r.pass ? '✓' : '✗'} [${r.id}] ${r.name}\n      ${r.detail}`)
failed += ionResults.filter((r) => !r.pass).length

const ION_MUTANTS = [
  ['N1 给析出的 Cu 补一个多余的 ↓', (d) => { d.equation = d.equation.replace(/Cu$/, 'Cu↓') }, ['D2']],
  ['N2 离子方程式把 Fe²⁺ 写成 Fe³⁺（电荷不守恒）', (d) => { d.ionicEquation = d.ionicEquation.replace('Fe²⁺', 'Fe³⁺') }, ['G1']],
  ['N3 离子方程式左侧多写一个 Fe（质量不守恒）', (d) => { d.ionicEquation = '2' + d.ionicEquation }, ['G1']],
  ['N4 把旁观离子 SO₄²⁻ 也写进离子方程式', (d) => { d.ionicEquation = 'Fe + Cu²⁺ + SO₄²⁻ → Fe²⁺ + Cu + SO₄²⁻' }, ['G1']],
  ['N5 删掉 ionicEquation（溶液反应却缺离子方程式）', (d) => { delete d.ionicEquation }, ['G1', 'G2']],
]

console.log('\n== 新判据的阳性对照（跑在 ' + ION_FILE + ' 上）==')
const ionControlRows = []
for (const [name, mutate, expect] of ION_MUTANTS) {
  const d = clone(ionTarget)
  mutate(d)
  let rows = []
  try {
    rows = checks(d, ref).filter((r) => !r.pass)
  } catch (err) {
    rows = [{ id: 'throw', detail: '抛错：' + err.message }]
  }
  const hit = rows.map((r) => r.id)
  const missing = expect.filter((id) => !hit.includes(id))
  ionControlRows.push({ name, expect, hit, missing })
  console.log(`  ${missing.length === 0 ? '✓' : '✗'} ${name} → 变红 [${hit.join(',')}]${missing.length ? `  期望变红但漏检 [${missing.join(',')}]` : ''}`)
  if (missing.length) failed += 1
}

/* ---------- schema v2 新判据 ----------
 * 本轮交付的旗舰文件（生成沉淀演示）先单独跑一遍，再给每条新判据配一个故意改坏的夹具。
 * 夹具跨文件挑：K1 / J4 要在「热化学式带相态码、且 A 段有演示要求」的文件上才量得出东西。
 */
const V2_FILE = 'reaction_cuso4_naoh.json'
const v2Target = load(V2_FILE)
console.log(`\n== v2 旗舰交付文件：src/data/${V2_FILE} ==`)
const v2Results = checks(v2Target, ref)
for (const r of v2Results) console.log(`  ${r.pass ? '✓' : '✗'} [${r.id}] ${r.name}\n      ${r.detail}`)
failed += v2Results.filter((r) => !r.pass).length

const spec = (d, id) => [...d.reactants, ...d.products].find((s) => s.id === id)
const V2_MUTANTS = [
  ['V1  schemaVersion 退回 1', V2_FILE, (d) => { d.schemaVersion = 1 }, ['A5']],
  ['V2  生成物侧宏观描述写成「待补」', V2_FILE, (d) => { d.macroscopic.products = '待补' }, ['A6']],
  ['V3  相态用回 v1 长名 aqueous', V2_FILE, (d) => { spec(d, 'na-plus').state = 'aqueous' }, ['H1']],
  ['V4  把旁观离子 Na⁺ 的 spectator 摘掉', V2_FILE, (d) => { delete spec(d, 'na-plus').spectator }, ['H3']],
  ['V5  只改一侧的 Na⁺ 计量数（2→1）', V2_FILE, (d) => { spec(d, 'na-plus-aq').coefficient = 1 }, ['H3', 'B2', 'B3']],
  ['V6  把 Cu—O 离子键整条改成 covalent/solid', V2_FILE, (d) => { const b = spec(d, 'cu-oh2').molecule.bonds[0]; b.type = 'covalent'; b.style = 'solid' }, ['I2', 'I3']],
  ['V7  只把 Cu—O 的 style 改成 solid（type 仍是 ionic）', V2_FILE, (d) => { spec(d, 'cu-oh2').molecule.bonds[0].style = 'solid' }, ['I2']],
  ['V8  删掉一条键的 type', V2_FILE, (d) => { delete spec(d, 'cu-oh2').molecule.bonds[0].type }, ['I1']],
  ['V9  把 SO₄²⁻ 的 S—O 共价键标成 ionic', V2_FILE, (d) => { const b = spec(d, 'so4').molecule.bonds[0]; b.type = 'ionic'; b.style = 'dashed' }, ['I2']],
  ['V10 把 Cu(OH)₂ 的 aggregation 改成 gas', V2_FILE, (d) => { spec(d, 'cu-oh2').aggregation = 'gas' }, ['J1', 'J2', 'J4']],
  ['V11 删掉 Cu(OH)₂ 的 aggregation', V2_FILE, (d) => { delete spec(d, 'cu-oh2').aggregation }, ['J2', 'J4']],
  ['V12 给反应物侧的 Cu²⁺ 也写一个 aggregation', V2_FILE, (d) => { spec(d, 'cu2-plus').aggregation = 'precipitate' }, ['J3']],
  ['V13 热化学式把 Cu(OH)₂(s) 写成 (aq)', V2_FILE, (d) => { d.thermochemicalEquation = d.thermochemicalEquation.replace('Cu(OH)₂(s)', 'Cu(OH)₂(aq)') }, ['K1']],
  ['V14 核算链里 2×(−230.0) 改成 3×(−230.0)', V2_FILE, (d) => { d.energy.reactionHeat.note = d.energy.reactionHeat.note.replace('2×(−230.0)', '3×(−230.0)') }, ['E2']],
  ['V15 H₂O 相态退回 v1 的 gas（真实事故复发）', 'reaction_h2_o2.json', (d) => { spec(d, 'h2o').state = 'g' }, ['K1', 'J1']],
  ['V16 删掉 H₂O 的液滴聚合字段', 'reaction_h2_o2.json', (d) => { delete spec(d, 'h2o').aggregation }, ['J4']],
  ['V17 把 CaO 标成沉淀（固相分解里没有溶液）', 'reaction_caco3_calcination.json', (d) => { spec(d, 'cao').aggregation = 'precipitate' }, ['J3']],
  ['V18 抹掉 CaCO₃ 的 3 根 Ca—O 离子键（回到 Ca²⁺ 悬空）', 'reaction_caco3_calcination.json', (d) => { const m = spec(d, 'caco3').molecule; m.bonds = m.bonds.filter((b) => b.type !== 'ionic'); d.process.steps.find((x) => x.id === 's1').bondRefs = ['caco3:C1-O1'] }, ['L1']],
  ['V19 抹掉 Fe(OH)₃ 的 3 根 Fe—O 离子键（Fe³⁺ 悬空且无成键画面）', 'reaction_fecl3_naoh.json', (d) => { spec(d, 'fe-oh3').molecule.bonds = spec(d, 'fe-oh3').molecule.bonds.filter((b) => b.type !== 'ionic'); d.process.steps.find((x) => x.id === 's4').bondRefs = ['fe-oh3:O1-H1', 'fe-oh3:O2-H2', 'fe-oh3:O3-H3'] }, ['L1']],
  ['V20 Cu(OH)₂ 的现象色改成色相表外的词（聚合特效取不到色）', V2_FILE, (d) => { spec(d, 'cu-oh2').color = '肉色' }, ['L2']],
  ['V21 给 Cu(OH)₂ 的 Cu 原子塞回一个 color 字段（数据重新携带渲染色）', V2_FILE, (d) => { spec(d, 'cu-oh2').molecule.atoms[0].color = '#b87333' }, ['L6']],
  ['V22 把置换出的铜写成溶液相（金属块状分支失效）', 'reaction_fe_cuso4.json', (d) => { spec(d, 'cu').state = 'aq' }, ['L3']],
  ['V23 步骤 bondRefs 指向一条不存在的键', V2_FILE, (d) => { d.process.steps.find((x) => x.id === 's3').bondRefs = ['cu-oh2:Cu1-O3'] }, ['L4']],
  ['V24 旁观离子 Na⁺ 离开溶液相', 'reaction_hcl_naoh.json', (d) => { spec(d, 'na-plus').state = 'l' }, ['L5']],
  ['V25 给非离子反应（H₂O₂ 分解）硬补一条离子方程式', 'reaction_template.json', (d) => { d.ionicEquation = 'H₂O₂ = H₂O + ½O₂↑' }, ['G2']],
  ['V26 给多原子沉淀 Cu(OH)₂ 硬套金属晶格', V2_FILE, (d) => { spec(d, 'cu-oh2').lattice = { preset: 'cu-fcc' } }, ['L8']],
  ['V27 把 Fe 的晶格 preset 改成不存在的键', 'reaction_fe_cuso4.json', (d) => { spec(d, 'fe').lattice.preset = 'fe-hcp' }, ['L8']],
  ['V28 给没有氧化数变化的 CaCO₃ 分解硬标 redox', 'reaction_caco3_calcination.json', (d) => { d.categories.push('redox') }, ['D3']],
  ['V29 把硫代硫酸根的 S—S 共价键误画成配位虚线', 'reaction_na2s2o3_h2so4.json', (d) => { spec(d, 's2o3').molecule.bonds.find((b) => b.id === 'S1-S2').type = 'coordinate'; spec(d, 's2o3').molecule.bonds.find((b) => b.id === 'S1-S2').style = 'dashed' }, ['I2']],
  ['V30 删掉沉淀反应断键阶段的全部自定义旁白', V2_FILE, (d) => { for (const note of d.knowledge) note.bubbles = (note.bubbles || []).filter((bubble) => bubble.phase !== 'break') }, ['J5']],
  ['V31 清空知识卡片，让信息卡片变成空壳', V2_FILE, (d) => { d.knowledge = [] }, ['A7', 'J5']],
  ['V32 把电解水 O₂ 实例挪到 H₂ 原点上，真实球面间隙必须变红', 'reaction_water_electrolysis.json', (d) => { const h2 = spec(d, 'h2').instances[1]; spec(d, 'o2').instances[0].position = [...h2.position] }, ['C2b']],
  ['V33 把碳还原氧化铜的两块 Cu 晶格挪到同一原点，晶格间隙必须变红', 'reaction_carbon_cuo.json', (d) => { const cu = spec(d, 'cu'); cu.instances[1].position = [...cu.instances[0].position] }, ['C2', 'C2b']],
  ['V34 抹掉 CaO 的唯一 Ca—O 离子虚线（离子化合物整体无键也必须变红）', 'reaction_cao_h2o.json', (d) => { spec(d, 'cao').molecule.bonds = [] }, ['L1b']],
  ['V35 把水合 AlO₂⁻ 的 Al—O 共价实线改成离子虚线（多原子离子内部口径必须变红）', 'reaction_al_naoh.json', (d) => { const b = spec(d, 'alo2-minus').molecule.bonds[0]; b.type = 'ionic'; b.style = 'dashed' }, ['I2', 'L1c']],
  ['V36 把 Cu/稀HNO₃ 中参与反应的 2NO₃⁻ 也误标成旁观离子（净离子式不得夹带旁观离子）', 'reaction_cu_dilute_hno3.json', (d) => { spec(d, 'no3-r').spectator = true }, ['G1', 'H3']],
  ['V37 抹掉 HNO₃ 的 O–H 键（羟基氢悬空且过程引用失效）', 'reaction_no2_h2o.json', (d) => { const m = spec(d, 'hno3').molecule; m.bonds = m.bonds.filter((b) => b.id !== 'O1-H1'); d.process.steps.find((x) => x.id === 's4').bondRefs = d.process.steps.find((x) => x.id === 's4').bondRefs.filter((ref) => ref !== 'hno3:O1-H1') }, ['L1']],
  ['V38 删掉 HNO₃ 结构示意的模型边界（会把完全电离的强酸误读成独立分子）', 'reaction_no2_h2o.json', (d) => { delete spec(d, 'hno3').molecule.modelBoundary }, ['H4']],
  ['V39 摘掉 HNO₃ 的 ionizesInWater 声明（中性强酸结构示意失去电离口径）', 'reaction_no2_h2o.json', (d) => { delete spec(d, 'hno3').ionizesInWater }, ['G2', 'H2']],
]

console.log('\n== schema v2 新判据的阳性对照（夹具按各自前置结构挑文件）==')
const v2ControlRows = []
for (const [name, file, mutate, expect] of V2_MUTANTS) {
  const d = clone(load(file))
  mutate(d)
  let rows = []
  try {
    rows = checks(d, ref).filter((r) => !r.pass)
  } catch (err) {
    rows = [{ id: 'throw', detail: '抛错：' + err.message }]
  }
  const hit = rows.map((r) => r.id)
  const missing = expect.filter((id) => !hit.includes(id))
  v2ControlRows.push({ name, file, expect, hit, missing })
  console.log(`  ${missing.length === 0 ? '✓' : '✗'} ${name} → 变红 [${hit.join(',')}]${missing.length ? `  期望变红但漏检 [${missing.join(',')}]` : ''}`)
  if (missing.length) failed += 1
}

/* ---------- 指定复核：node scripts/verify-reaction-data.cjs reaction_al_fe2o3.json ----------
 * 对任意一个已交付文件跑同一套判据，阳性对照只按「文件自身的结构」生成。
 * 对照不能沿用 CaCO₃ 专属的下标（co2、Ca、1206.87），否则换个文件就全是空转。
 * 缺前置条件的对照会被记成 skip 并打印出来——静默跳过的对照等于没有对照。
 */
const RECHECK_FILE = (process.argv[2] || '').replace(/^src\/data\//, '')
const allSpecies = (d) => [...d.reactants, ...d.products]
const pick = (d, cond, what) => {
  const hit = allSpecies(d).find(cond)
  if (!hit) throw new Error('该文件没有' + what)
  return hit
}
let recheck = null
if (/^reaction_.*\.json$/.test(RECHECK_FILE) && RECHECK_FILE !== 'reaction_template.json') {
  const rc = load(RECHECK_FILE)
  const rcResults = checks(rc, ref)
  console.log(`\n== 指定复核：src/data/${RECHECK_FILE} ==`)
  for (const r of rcResults) console.log(`  ${r.pass ? '✓' : '✗'} [${r.id}] ${r.name}\n      ${r.detail}`)
  failed += rcResults.filter((r) => !r.pass).length

  const RC_MUTANTS = [
    ['R1 删掉最大分子的一颗原子', (d) => { const t = allSpecies(d).slice().sort((a, b) => b.molecule.atoms.length - a.molecule.atoms.length)[0]; t.molecule.atoms = t.molecule.atoms.slice(0, -1) }, ['B2', 'B3'], () => true],
    ['R2 让同一分子里两颗原子钉在同一位置', (d) => { const t = pick(d, (s) => s.molecule.atoms.length > 1, '多原子分子'); t.molecule.atoms[1].position = [...t.molecule.atoms[0].position] }, ['C1'], (d) => allSpecies(d).some((s) => s.molecule.atoms.length > 1)],
    ['R3 改错一条键长声明', (d) => { pick(d, (s) => (s.molecule.bonds || []).length, '共价键声明').molecule.bonds[0].length = 2.5 }, ['A3'], (d) => allSpecies(d).some((s) => (s.molecule.bonds || []).length)],
    ['R4 把一个原子的化合价挪一位', (d) => { const t = pick(d, (s) => s.molecule.atoms.some((a) => a.oxidationState !== undefined), '化合价标注'); t.molecule.atoms.find((a) => a.oxidationState !== undefined).oxidationState += 1 }, ['D1'], (d) => allSpecies(d).some((s) => s.molecule.atoms.some((a) => a.oxidationState !== undefined))],
    ['R5 把 ΔH 改成 999（note 没交代）', (d) => { d.energy.reactionHeat.value = 999 }, ['E1', 'E3'], (d) => d.energy && d.energy.reactionHeat],
    ['R6 实例坐标写成 null', (d) => { pick(d, (s) => s.instances && s.instances.length, '实例').instances[0].position[0] = null }, ['A2'], (d) => allSpecies(d).some((s) => s.instances && s.instances.length)],
    ['R7 删掉 thermochemicalEquation', (d) => { delete d.thermochemicalEquation }, ['A1'], (d) => Boolean(d.thermochemicalEquation)],
    ['R8 把一个实例推出取景框', (d) => { pick(d, (s) => s.instances && s.instances.length, '实例').instances[0].position = [40, 0, 0] }, ['F1'], (d) => allSpecies(d).some((s) => s.instances && s.instances.length)],
  ]

  console.log(`\n== 指定复核的阳性对照（跑在 ${RECHECK_FILE} 上）==`)
  const rcControls = []
  for (const [name, mutate, expect, applicable] of RC_MUTANTS) {
    if (!applicable(rc)) {
      rcControls.push({ name, expect, skipped: true })
      console.log(`  ⊘ ${name} → 跳过：该文件没有这条判据的前置结构`)
      continue
    }
    const d = clone(rc)
    mutate(d)
    let rows = []
    try {
      rows = checks(d, ref).filter((r) => !r.pass)
    } catch (err) {
      rows = [{ id: 'throw', detail: '抛错：' + err.message }]
    }
    const hit = rows.map((r) => r.id)
    const missing = expect.filter((id) => !hit.includes(id))
    rcControls.push({ name, expect, hit, missing })
    console.log(`  ${missing.length === 0 ? '✓' : '✗'} ${name} → 变红 [${hit.join(',')}]${missing.length ? `  期望变红但漏检 [${missing.join(',')}]` : ''}`)
    if (missing.length) failed += 1
  }
  recheck = { file: `src/data/${RECHECK_FILE}`, results: rcResults, controls: rcControls, approach: [approachSpread(rc, 0.953), approachSpread(rc, 1.5)] }
}

/* 全库体检：template 也是 h2o2-decomposition 的真实数据源（目录里就这么接的），不能再豁免 */
const sweepFiles = fs.readdirSync(DATA).filter((x) => /^reaction_.*\.json$/.test(x))
console.log(`\n== 同一套判据跑完 ${sweepFiles.length} 个 JSON（供内容组横向核对）==`)
const sweep = []
for (const f of sweepFiles) {
  const d = load(f)
  let rows = []
  let err = null
  try {
    rows = checks(d, ref)
  } catch (ex) {
    err = ex.message
  }
  const bad = rows.filter((r) => !r.pass)
  let spread = 'ERR'
  try { spread = approachSpread(d, 0.953).toFixed(3) } catch { /* ignore */ }
  sweep.push({ f, bad: bad.map((b) => b.id), spread, err })
  // 全库体检里每一条红都要计入失败计数，否则「9/10」会被打印成退出码 0 的假全绿
  if (err) failed += 1
  failed += bad.length
  console.log(`  ${bad.length === 0 && !err ? '✓' : '✗'} ${f.padEnd(34)} 0-20%位移=${spread}${err ? '  抛错：' + err : ''}${bad.length ? '  未过：' + bad.map((b) => `${b.id}:${b.detail.slice(0, 80)}`).join(' ;; ') : ''}`)
}

console.log('\n== 目录覆盖：每条反应都必须有可追溯的 3D 数据 ==')
const { REACTIONS, REACTION_DATA } = require(BUNDLE_CATALOG)
const catalogCoverage = (entries, data) => {
  const issues = []
  for (const entry of entries) {
    const reaction = data[entry.id]
    if (!reaction) issues.push(`${entry.id}：目录有反应但没有 REACTION_DATA`)
    else if (reaction.id !== entry.id) issues.push(`${entry.id}：JSON id 为 ${reaction.id}`)
    if (!entry.dataFile) issues.push(`${entry.id}：缺少 dataFile 出处`)
    else if (!fs.existsSync(path.join(ROOT, entry.dataFile))) issues.push(`${entry.id}：dataFile 不存在（${entry.dataFile}）`)
    else {
      const fromFile = JSON.parse(fs.readFileSync(path.join(ROOT, entry.dataFile), 'utf8'))
      if (fromFile.id !== entry.id) issues.push(`${entry.id}：dataFile 指向的 JSON id 为 ${fromFile.id}`)
    }
  }
  const ids = new Set(entries.map((entry) => entry.id))
  for (const id of Object.keys(data)) if (!ids.has(id)) issues.push(`${id}：REACTION_DATA 中有目录外的孤儿数据`)
  return issues
}
const catalogIssues = catalogCoverage(REACTIONS, REACTION_DATA)
const gradeIssues = (entries, data) => entries.flatMap((entry) => {
  const grade = data[entry.id]?.grade
  return grade && grade !== 'both' && grade !== entry.grade ? [`${entry.id}：目录 ${entry.grade}，JSON ${grade}`] : []
})
const gradeControl = gradeIssues([{ id: '__grade-control__', grade: 'junior' }], { '__grade-control__': { grade: 'senior' } })
const currentGradeIssues = gradeIssues(REACTIONS, REACTION_DATA)
const BASIC_CATS = new Set(['combination', 'decomposition', 'displacement', 'metathesis', 'redox'])
const classIssues = (entries, data) => entries.flatMap((entry) => {
  const categories = data[entry.id]?.categories || []
  const missing = entry.cats.filter((cat) => BASIC_CATS.has(cat) && !categories.includes(cat))
  return missing.length ? [`${entry.id}：目录分类 ${missing.join('/')} 没写进 JSON categories`] : []
})
const currentClassIssues = classIssues(REACTIONS, REACTION_DATA)
const classControl = classIssues([{ id: '__class-control__', cats: ['metathesis'] }], { '__class-control__': { categories: ['redox'] } })
const catalogControl = catalogCoverage([{ id: '__missing-control__', dataFile: 'src/data/__missing-control__.json' }], {})
const catalogRows = [
  ['CAT1', catalogIssues.length === 0, catalogIssues.length ? catalogIssues.join(' | ') : `${REACTIONS.length}/${REACTIONS.length} 条目录反应都有同 id JSON 与存在的 dataFile`],
  ['CAT2', catalogControl.length === 2, `阳性对照：删除一条目录数据后报告 ${catalogControl.length} 个问题（缺 REACTION_DATA + dataFile 不存在）`],
  ['CAT3', currentGradeIssues.length === 0, currentGradeIssues.join(' | ') || '目录学段与 JSON grade 一致（both 表示初高中均适用）'],
  ['CAT4', gradeControl.length === 1, '阳性对照：初中目录配高中 JSON 时正确检出学段冲突'],
  ['CAT5', currentClassIssues.length === 0, currentClassIssues.join(' | ') || '目录的基本反应类型与氧化还原分类均写入 JSON categories'],
  ['CAT6', classControl.length === 1, '阳性对照：目录标复分解而 JSON 漏标时正确检出分类冲突'],
]
for (const [id, pass, detail] of catalogRows) {
  console.log(`  ${pass ? '✓' : '✗'} [${id}] ${detail}`)
  if (!pass) failed += 1
}

let recheckNote = ''
if (recheck) {
  const live = recheck.controls.filter((c) => !c.skipped)
  const skipped = recheck.controls.length - live.length
  recheckNote = `；指定复核 ${recheck.file} ${recheck.results.filter((r) => r.pass).length}/${recheck.results.length} 通过，对照 ${live.filter((c) => c.missing.length === 0).length}/${live.length} 变红${skipped ? `（另 ${skipped} 条无前置结构，跳过）` : ''}`
}
console.log(`\n汇总：目录覆盖 ${catalogRows[0][1] ? `${REACTIONS.length}/${REACTIONS.length}` : '未通过'}；CaCO₃ ${results.filter((r) => r.pass).length}/${results.length} 通过；Fe+CuSO₄ ${ionResults.filter((r) => r.pass).length}/${ionResults.length} 通过；v2 旗舰 ${V2_FILE} ${v2Results.filter((r) => r.pass).length}/${v2Results.length} 通过；对照 ${controlRows.filter((c) => c.missing.length === 0).length}/${MUTANTS.length} + 离子对照 ${ionControlRows.filter((c) => c.missing.length === 0).length}/${ION_MUTANTS.length} + v2 对照 ${v2ControlRows.filter((c) => c.missing.length === 0).length}/${V2_MUTANTS.length} 按预期变红；字幕阶段 ${captionRows.filter((r) => r.pass).length}/${captionRows.length} 通过；旁观背景 ${spectatorRows.filter((r) => r.pass).length}/${spectatorRows.length} 通过；全库零问题 ${sweep.filter((s) => s.bad.length === 0 && !s.err).length}/${sweep.length}${recheckNote}`)
console.log('失败计数：', failed)

fs.mkdirSync(EVIDENCE, { recursive: true })
fs.writeFileSync(path.join(EVIDENCE, today() + '-data-audit.json'), JSON.stringify({
  at: new Date().toISOString(),
  file: 'src/data/reaction_caco3_calcination.json',
  target: results,
  new_file: `src/data/${ION_FILE}`,
  new_file_results: ionResults,
  new_file_controls: ionControlRows,
  v2_flagship: `src/data/${V2_FILE}`,
  v2_results: v2Results,
  v2_controls: v2ControlRows,
  approach: {
    aspects: [0.953, 1.5],
    caco3: [approachSpread(target, 0.953), approachSpread(target, 1.5)],
    control_h2_o2: [approachSpread(ref, 0.953), approachSpread(ref, 1.5)],
    fe_cuso4: [approachSpread(ionTarget, 0.953), approachSpread(ionTarget, 1.5)],
  },
  caption: captionRows,
  spectator: spectatorRows,
  catalog: { rows: catalogRows, issues: catalogIssues, gradeIssues: currentGradeIssues, classIssues: currentClassIssues, control: catalogControl, gradeControl, classControl },
  controls: controlRows,
  recheck,
  sweep,
}, null, 2), 'utf8')

process.exit(failed ? 1 : 0)
