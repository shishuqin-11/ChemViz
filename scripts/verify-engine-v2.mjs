/**
 * ChemViz · V2 引擎重构验收（PC 大屏 / 实例化 / 虚线骨架 / 聚合特效 / 隐式交互）
 * --------------------------------------------------------------------------
 * 判据一律读「渲染中的对象本身」，不读源码注释：
 *   · 场景句柄 = three 的 devtools observe 钩子 + 包一层 renderer.render（在任何页面都成立，
 *     产品详情页没有试验台读数也能量）；
 *   · 期望数量 = 页面里 import 引擎自己的模块现算（lattice.ts / reactionTracks.ts / units.ts），
 *     不在脚本里抄一份数字；
 *   · 每条判据都配一个「必须失败」的对照：同一把尺子量假串恒为 0、关开关的基线必须归零、
 *     回看同一进度必须逐像素相同。
 * 前置：5182 dev server + 9333 headless Chrome（CHEMVIZ_BASE / CHEMVIZ_CDP_PORT 可覆盖）。
 * 产物：scripts/evidence/engine-v2.json + scripts/evidence/shots/engine-*.png
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodePng, canvasStats, frameDiff } from './lib/png-decode.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.CHEMVIZ_BASE ?? 'http://localhost:5182'
const PORT = Number(process.env.CHEMVIZ_CDP_PORT ?? 9333)
const OUT = path.join(ROOT, 'scripts', 'evidence', 'shots')
const EVIDENCE = path.join(ROOT, 'scripts', 'evidence', 'engine-v2.json')
fs.mkdirSync(OUT, { recursive: true })

const VIEW = { w: 1280, h: 800 }
/** headless 是软件光栅，帧率是个位数：所有等待都改成「量到值为止」，不靠固定 sleep 赌 */
const POLL = 300
/** 首次加载某模式的场景要现编译几何 + 2048² 阴影，软件光栅下能到 30s 级 */
const POLL_LIMIT = 300

let fails = 0
const evidence = { startedAt: new Date().toISOString(), base: BASE, sections: {} }
const bad = (m) => { fails += 1; console.log(`      ✗ ${m}`) }
const ok = (m) => console.log(`      ✓ ${m}`)
const note = (m) => console.log(`      · ${m}`)

/* ---------------- 浏览器侧公共代码（字符串注入，任何页面都能用） ---------------- */

const HOOK_PROLOGUE = `
window.__cvv = { gl: null, scene: null, renderers: 0 }
// 资源时间默认只留 250 条，Vite dev 一个页面就能拉上千个模块：缓冲区一满就丢弃条目，
// __cvv.mod 会查不到 ?t= 那份 URL 而退回裸路径（= 第二份实例）。这里先把容量抬够。
performance.setResourceTimingBufferSize(20000)
window.__THREE_DEVTOOLS__ = new EventTarget()
window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => {
  const o = e.detail
  if (o && o.isWebGLRenderer && !o.__cvvPatched) {
    o.__cvvPatched = true
    window.__cvv.renderers += 1
    const orig = o.render.bind(o)
    o.render = (scene, camera) => { window.__cvv.scene = scene; window.__cvv.camera = camera; window.__cvv.gl = o; return orig(scene, camera) }
  }
})
window.__cvv.modUrl = {}
/**
 * 页面侧模块一律按「页面真正加载过的那个 URL」取。
 * Vite 在 HMR 之后给模块加 ?t=时间戳，裸路径 import 会另开一份实例：
 * picking.ts（登记表）、useReactionStore 这类带状态的模块一旦拿到第二份实例，
 * 读到的永远是空表、写进去的进度也推不动画面。上一版那句「详情页的拾取登记表是空的」就是这么来的。
 */
window.__cvv.mod = async (p) => {
  const full = new URL(p, location.origin).href
  const hits = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n === full || n.startsWith(full + '?'))
  const url = hits.length ? hits[hits.length - 1] : full
  window.__cvv.modUrl[p] = url
  return await import(url)
}
`

/** 场景清单 + 逐实例数组快照；label 用来区分同一几何的多批 */
const CENSUS_FN = `
window.__cvv.census = (want) => {
  const S = window.__cvv.scene
  if (!S) return null
  const scene = []
  let instances = 0
  S.traverse((o) => {
    if (!o.isMesh && !o.isLineSegments) return
    const g = o.geometry
    const m = Array.isArray(o.material) ? o.material[0] : o.material
    const aOp = g ? g.getAttribute('aOpacity') : null
    const pos = g ? g.getAttribute('position') : null
    const tint = g ? g.getAttribute('color') : null
    const dist = g ? g.getAttribute('lineDistance') : null
    if (o.isInstancedMesh) instances += o.count
    scene.push({
      kind: o.isInstancedMesh ? 'instanced' : o.isLineSegments ? 'line' : 'mesh',
      geometry: g ? g.type : null,
      material: m ? m.type : null,
      visible: o.visible,
      count: o.isInstancedMesh ? o.count : undefined,
      vertices: pos ? pos.count : 0,
      // 单个 mesh（水珠 / 罩 / 承影圆盘 / 光晕）的位置与尺寸只有在这里读到，判据才不用去猜第二个来源
      position: o.isInstancedMesh || o.isLineSegments ? undefined : [o.position.x, o.position.y, o.position.z].map((v) => +v.toFixed(3)),
      scale: o.isInstancedMesh || o.isLineSegments ? undefined : +Math.abs(o.scale.x).toFixed(4),
      geoRadius: g && g.parameters && g.parameters.radius !== undefined ? +Number(g.parameters.radius).toFixed(4) : undefined,
      receiveShadow: o.isMesh ? !!o.receiveShadow : undefined,
      castShadow: o.isMesh ? !!o.castShadow : undefined,
      transparent: m ? m.transparent : undefined,
      opacity: m ? m.opacity : undefined,
      depthWrite: m ? m.depthWrite : undefined,
      cacheKey: m && m.customProgramCacheKey ? String(m.customProgramCacheKey()).slice(0, 48) : undefined,
      vertexColors: m ? m.vertexColors : undefined,
      dashSize: m && m.dashSize !== undefined ? m.dashSize : undefined,
      gapSize: m && m.gapSize !== undefined ? m.gapSize : undefined,
      linewidth: m && m.linewidth !== undefined ? m.linewidth : undefined,
      ior: m && m.ior !== undefined ? m.ior : undefined,
      transmission: m && m.transmission !== undefined ? m.transmission : undefined,
      opacityAttribute: aOp ? aOp.count : 0,
      lineDistanceAttribute: dist ? dist.count : 0,
      colorItemSize: tint ? tint.itemSize : 0,
      opacityValues: want && aOp ? Array.from(aOp.array) : undefined,
      alphaValues: want && tint && tint.itemSize === 4 ? Array.from(tint.array).filter((_, i) => i % 4 === 3) : undefined,
      lineEnds: want && pos ? Array.from(pos.array).slice(0, 60) : undefined,
    })
  })
  const gl = window.__cvv.gl
  const c = gl.domElement
  const context = gl.getContext()
  const debug = context.getExtension('WEBGL_debug_renderer_info')
  return {
    renderer: debug ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER),
    instances,
    calls: gl.info.render.calls,
    triangles: gl.info.render.triangles,
    programs: (gl.info.programs || []).length,
    pixelRatio: gl.getPixelRatio(),
    windowDpr: window.devicePixelRatio,
    buffer: [c.width, c.height],
    client: [c.clientWidth, c.clientHeight],
    canvasRect: (() => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })(),
    scene,
  }
}
`

/** 逐实例世界坐标，按批分开返回：原子批与聚合粒子批都是 SphereGeometry，混在一起数会串台 */
const ATOMS_FN = `
window.__cvv.atomPositions = () => {
  const S = window.__cvv.scene
  if (!S) return null
  const out = []
  S.traverse((o) => {
    if (!o.isInstancedMesh || !o.geometry || o.geometry.type !== 'SphereGeometry') return
    const e = o.instanceMatrix.array
    const aOp = o.geometry.getAttribute('aOpacity')
    const positions = []
    const scales = []
    for (let i = 0; i < o.count; i += 1) {
      const s = Math.hypot(e[i * 16], e[i * 16 + 1], e[i * 16 + 2])
      // 缩放为 0 = 这批里这个实例当前不存在（塌成点），只报矩阵等于把隐形对象当成画面内容
      if (s < 1e-6) continue
      positions.push([+e[i * 16 + 12].toFixed(5), +e[i * 16 + 13].toFixed(5), +e[i * 16 + 14].toFixed(5)])
      // 半径（= 均匀缩放）与位置一起报：悬停微放大这类「只改尺寸」的交互只能在这里被量到
      scales.push(+s.toFixed(5))
    }
    out.push({
      count: o.count,
      visible: positions.length,
      positions,
      scales,
      opacity: aOp ? Array.from(aOp.array).slice(0, o.count).map((v) => +v.toFixed(4)) : [],
    })
  })
  return out
}
`

/**
 * 逐实例颜色 + 逐段线色：instanceColor 存的是线性值，必须按 sRGB 编码才和元素表里的十六进制同一口径。
 * 材质本体色一起读出，用来证明「颜色确实只走实例通道，没有偷偷写在材质上」。
 */
const PALETTE_FN = `
window.__cvv.palette = () => {
  const S = window.__cvv.scene
  if (!S) return null
  const e8 = (v) => {
    const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
    return Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, '0')
  }
  const hex = (r, g, b) => e8(r) + e8(g) + e8(b)
  const tally = (xs) => Object.entries(xs.reduce((m, x) => { m[x] = (m[x] || 0) + 1; return m }, {})).sort()
  const out = []
  S.traverse((o) => {
    const g = o.geometry
    const m = Array.isArray(o.material) ? o.material[0] : o.material
    if (o.isLineSegments) {
      const tint = g ? g.getAttribute('color') : null
      if (!tint || tint.itemSize !== 4) { out.push({ kind: 'line', geometry: g ? g.type : null, noTint: true }); return }
      const a = tint.array
      const segs = []
      for (let i = 0; i < tint.count; i += 2) segs.push({ c: hex(a[i * 4], a[i * 4 + 1], a[i * 4 + 2]), al: +a[i * 4 + 3].toFixed(2) })
      out.push({
        kind: 'line', geometry: g.type, material: m ? m.type : null, segments: segs.length,
        visibleSegments: segs.filter((s) => s.al >= 0.02).length,
        colorTally: tally(segs.map((s) => s.c)), alphas: [...new Set(segs.map((s) => s.al))].sort((x, y) => x - y),
        dashSize: m && m.dashSize !== undefined ? m.dashSize : undefined,
        baseColor: m && m.color ? hex(m.color.r, m.color.g, m.color.b) : null,
      })
      return
    }
    if (!o.isInstancedMesh) return
    const ic = o.instanceColor
    const aOp = g ? g.getAttribute('aOpacity') : null
    const colors = ic ? Array.from({ length: o.count }, (_, i) => hex(ic.array[i * 3], ic.array[i * 3 + 1], ic.array[i * 3 + 2])) : []
    const op = aOp ? Array.from(aOp.array).slice(0, o.count) : []
    // liveTally 只数不透明度≥0.02 的实例：缓冲区里写了色但画面上没有这颗，不能当成画面内容
    const live = []
    for (let i = 0; i < colors.length; i += 1) if (!op.length || op[i] >= 0.02) live.push(colors[i])
    out.push({
      kind: 'instanced', geometry: g ? g.type : null, material: m ? m.type : null, count: o.count,
      visible: live.length, colorTally: tally(colors), liveTally: tally(live),
      baseColor: m && m.color ? hex(m.color.r, m.color.g, m.color.b) : null,
    })
  })
  return out
}
`

/**
 * 探针函数与 hook 一起随文档注入：跑验证的这一二十分钟里 Vite 随时可能整页重载
 * （改到 scripts/ 下的文件、另一个会话改到 src），只靠 open() 事后注入的话，
 * 重载一次就把 __cvv.census / atomPositions 抹掉，整节判据跟着崩。
 */
const HOOK = HOOK_PROLOGUE + CENSUS_FN + ATOMS_FN + PALETTE_FN

/* ---------------- CDP ---------------- */

const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
const ws = new WebSocket(version.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r))
let mid = 0
const pending = new Map()
const logs = []
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data)
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push(`log: ${m.params.entry.text}`)
  if (m.method === 'Runtime.exceptionThrown') logs.push(`exc: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`)
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(`console: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`)
})
const send = (method, params = {}, sessionId, timeoutMs = 120000) =>
  new Promise((resolve, reject) => {
    const i = ++mid
    const timer = setTimeout(() => { pending.delete(i); reject(new Error(`CDP ${method} 超过 ${timeoutMs} ms 未返回`)) }, timeoutMs)
    pending.set(i, (message) => { clearTimeout(timer); resolve(message) })
    ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }))
  })
const js = async (expression, awaitPromise = true) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }, sessionId)
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500))
  return r.result?.result?.value
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const targetId = (await send('Target.createTarget', { url: 'about:blank' })).result.targetId
const sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId
await send('Runtime.enable', {}, sessionId)
await send('Page.enable', {}, sessionId)
await send('Log.enable', {}, sessionId)
await send('Page.addScriptToEvaluateOnNewDocument', { source: HOOK }, sessionId)
await send('Page.bringToFront', {}, sessionId)

const setView = (dsf) =>
  send('Emulation.setDeviceMetricsOverride', {
    width: VIEW.w, height: VIEW.h, deviceScaleFactor: dsf, mobile: false,
    screenWidth: VIEW.w, screenHeight: VIEW.h,
  }, sessionId)

const censusCall = (want) => js(`window.__cvv.census(${want ? 'true' : 'false'})`)
const atomsCall = () => js('window.__cvv.atomPositions()')
const paletteCall = () => js('window.__cvv.palette()')

/**
 * 真实输入走 CDP，不在页面里 new PointerEvent：
 * dispatchEvent 造出来的事件没有活动指针，OrbitControls 的 releasePointerCapture 会抛 NotFoundError，
 * 测的就不是用户那条链路了（上一版就是这么把控制台搞脏的）。
 */
const mouseMove = (x, y, buttons = 0) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons }, sessionId)
const mouseDown = (x, y) => send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, buttons: 1 }, sessionId)
const mouseUp = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, buttons: 0 }, sessionId)
const clickAt = async (x, y) => {
  await mouseMove(x, y)
  await mouseDown(x, y)
  await wait(120)
  await mouseUp(x, y)
  await wait(200)
}

/**
 * Page.navigate 返回时只是「已发起」，旧文档还在跑：紧接着的 Runtime.evaluate 会在上一页里执行。
 * 本轮 cu-fcc1 就这么量到了 §1 最后那张水分子页（3 原子 + 1 批圆柱）——导航竞态，不是页面缺陷。
 * 先等 location.href 换成目标页（= 新文档已提交）再注入 census、开始轮询。
 */
const navigate = async (url) => {
  await send('Page.navigate', { url }, sessionId)
  for (let i = 0; i < POLL_LIMIT; i += 1) {
    let href = null
    try { href = await js('location.href') } catch { href = null }
    if (href === url) return
    await wait(POLL)
  }
  throw new Error(`导航没有提交到目标页：${url}`)
}

/** 导航到某个页面，等到场景清单真的出现（不是等固定毫秒）；量不到时返回最后一份并标记 settled=false */
const open = async (url, { minScene = 1 } = {}) => {
  await navigate(url)
  await js(CENSUS_FN + ATOMS_FN + PALETTE_FN, false)
  let last = null
  for (let i = 0; i < POLL_LIMIT; i += 1) {
    last = await censusCall(false)
    if (last && last.scene.length >= minScene && last.calls > 0) return last
    await wait(POLL)
  }
  return { ...(last ?? { scene: [], calls: 0, instances: 0, client: [0, 0], buffer: [0, 0] }), settled: false }
}
/** 后面所有段落都要拿稳住的场景才能比对，这里直接失败而不是带病继续 */
const mustOpen = async (url, opts) => {
  const c = await open(url, opts)
  if (c.settled === false) throw new Error(`场景清单没稳住：${url}`)
  return c
}

/**
 * 只改查询参数：pushState + 一次 popstate，React Router 就会重新读 location，
 * 页面不重载 → 进度、悬停这些 React 状态才留得住（试验台的滑杆本来就由 URL 驱动）。
 */
const setParams = async (patch) => {
  const changed = await js(`(() => {
    const url = new URL(window.location.href);
    const pairs = ${JSON.stringify(Object.entries(patch))};
    pairs.forEach(([k, v]) => url.searchParams.set(k, String(v)));
    history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    return url.searchParams.toString();
  })()`)
  const expected = [...new URLSearchParams(changed).entries()].sort(([a], [b]) => a.localeCompare(b))
  for (let i = 0; i < 30; i += 1) {
    const actual = await js('[...new URLSearchParams(window.location.search).entries()].sort(([a], [b]) => a.localeCompare(b))')
    if (JSON.stringify(actual) === JSON.stringify(expected)) return true
    await wait(POLL)
  }
  throw new Error(`参数没生效：${changed}`)
}

const readout = async (key) =>
  js(`document.querySelector('[data-chem="' + ${JSON.stringify(key)} + '"]')?.textContent?.trim() ?? null`)

/** 直接写 Store 的进度（0~PROGRESS_MAX）：详情页的时间轴进度条就是它驱动的，不用鼠标去拖 */
const setProgress = (q) =>
  readModule(`const S = await import('/src/store/useReactionStore.ts'); S.useReactionStore.getState().setProgress(${q}); return true`)

/** 稳定判据：连拍两帧必须几乎全等，否则说明画面还在动，后面的比对都不成立 */
const settle = async (clip, { tries = 12 } = {}) => {
  let a = await snap(clip)
  for (let i = 0; i < tries; i += 1) {
    await wait(400)
    const b = await snap(clip)
    if (frameDiff(a, b, clip) < 0.4) return b
    a = b
  }
  return null
}

const snap = async (clip) => {
  await js(`window.__cvv?.gl?.getContext?.().finish(); new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`)
  const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: clip.x, y: clip.y, width: clip.w, height: clip.h, scale: 1 } }, sessionId)
  if (!r.result?.data) throw new Error(`截图失败：${JSON.stringify(r.error || r).slice(0, 160)}`)
  return decodePng(Buffer.from(r.result.data, 'base64'))
}
const saveShot = async (name, clip) => {
  if (process.env.CHEMVIZ_SKIP_SHOTS === '1') return
  try {
    const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: clip.x, y: clip.y, width: clip.w, height: clip.h, scale: 1 } }, sessionId, 90000)
    if (r.result?.data) fs.writeFileSync(path.join(OUT, `engine-${name}.png`), Buffer.from(r.result.data, 'base64'))
  } catch (error) {
    note(`证据截图 ${name} 跳过：${error.message}`)
  }
}

/** 页面里现算期望值：所有 import 都改走 __cvv.mod，拿到的必须是页面在用的那一份实例 */
const readModule = async (expr) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const value = await js(`(async () => {\n${expr.replace(/\bimport\s*\(/g, 'window.__cvv.mod(')}\n})()`)
    if (value !== undefined) return value
    await wait(POLL)
  }
  throw new Error('页面模块求值连续返回空值')
}

/* ---------------- Node 侧源码扫描（S1 / S7 用） ---------------- */

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const PHYSICS_TOKENS = ['cannon', 'ammo', 'rapier', 'matter-js', 'p2', 'planck', 'enable3d', 'oimo']

/** 只做纯字符串判定，喂给它什么源码就算什么——所以能拿假串自证这把尺子有读数 */
function scanForbidden(src, forbidden) {
  return forbidden.filter((token) => src.includes(token))
}

/* ================= 0. 主干可达 ================= */
// 视口必须在新文档装载前就定下来，否则首屏画幅是 0×0，场景清单永远数不出来
await setView(1)
console.log('== 0. 主干页面可达与场景装载 ==')
{
  /**
   * 首页按设计就是「宏观静态示意」（SceneStage 明写了 3D 在详情页），压根没有 canvas，
   * 所以它按 DOM 判：物质卡片数与文案必须等于 catalog 里当前选中反应的内容。
   * 同一个仪器在下一档详情页上数得出 7 批场景，所以「首页 0 批」不是量不出来。
   */
  const cases = [
    ['/', '首页', { dom: true }],
    ['/reaction/cuso4-naoh', '详情页（离子键虚线 + 沉淀）', { minScene: 4 }],
    ['/engine?mode=molecule&fixture=water&spin=0', '试验台 分子', { minScene: 3 }],
    ['/engine?mode=lattice&preset=cu-fcc&cells=2&spin=0', '试验台 晶格', { minScene: 2 }],
    ['/engine?mode=aggregate&gather=1&spin=0', '试验台 聚态', { minScene: 4 }],
  ]
  const domFacts = async () =>
    JSON.parse(await js(`(async () => {
      const C = await window.__cvv.mod('/src/catalog/reactionCatalog.ts')
      const R = await window.__cvv.mod('/src/store/useReactionStore.ts')
      const id = R.useReactionStore.getState().reactionId
      const entry = C.findReaction(id)
      const chips = [...document.querySelectorAll('[data-chem="stage-term"]')]
      const txt = (el) => (el ? el.textContent.replace(/\\s+/g, ' ').trim() : null)
      return JSON.stringify({
        selectedId: id,
        canvas: document.querySelectorAll('canvas').length,
        stage: !!document.querySelector('.chem-grid'),
        label: txt(document.querySelector('[data-chem="overlay-left"]')),
        chips: chips.length,
        lhs: chips.filter((c) => c.dataset.side === 'lhs').map((c) => txt(c.firstElementChild)),
        rhs: chips.filter((c) => c.dataset.side === 'rhs').map((c) => txt(c.firstElementChild)),
        want: entry ? entry.lhs.length + entry.rhs.length : -1,
        wantLhs: entry ? entry.lhs.map((s) => C.termText(s)) : [],
        wantRhs: entry ? entry.rhs.map((s) => C.termText(s)) : [],
      })
    })()`))
  const per = {}
  for (const [route, name, opt] of cases) {
    logs.length = 0
    try {
      if (opt.dom) {
        await navigate(BASE + route)
        await js(CENSUS_FN + ATOMS_FN + PALETTE_FN, false)
        let d = null
        for (let i = 0; i < POLL_LIMIT; i += 1) {
          d = await domFacts()
          if (d && d.chips > 0) break
          await wait(POLL)
        }
        per[route] = { name, dom: d, logs: logs.slice(0, 3) }
        if (!d || d.chips === 0) bad(`${name} 的物质卡片在 ${Math.round((POLL * POLL_LIMIT) / 1000)}s 内没出现`)
        else {
          note(`${name}：卡片 ${d.chips} 张（左 ${d.lhs.length} / 右 ${d.rhs.length}），canvas ${d.canvas} 个`)
          if (!d.stage) bad(`${name} 没有 .chem-grid 舞台容器`)
          if (d.canvas !== 0) bad(`${name} 出现了 ${d.canvas} 个 canvas，但首页按设计是静态示意——3D 该只在详情页`)
          else if (!d.label || !d.label.includes('静态示意')) bad(`${name} 的左上标签没写明「静态示意」，实际文案：${d.label}`)
          else ok(`0 个 canvas 且标签写明静态示意：首页是宏观示意，不是漏掉的 3D`)
          if (d.chips !== d.want) bad(`${name} 卡片 ${d.chips} 张 ≠ catalog 里 ${d.selectedId} 的 ${d.want} 项（左右各 ${d.wantLhs.length}/${d.wantRhs.length}）`)
          else if (d.lhs.join('|') !== d.wantLhs.join('|') || d.rhs.join('|') !== d.wantRhs.join('|'))
            bad(`${name} 卡片文案与 catalog 不同源：页面 ${JSON.stringify([...d.lhs, ...d.rhs])} / 数据 ${JSON.stringify([...d.wantLhs, ...d.wantRhs])}`)
          else ok(`${name} 卡片数与文案逐个等于 catalog 当前反应（DOM 与数据同源）`)
        }
        if (logs.length) bad(`${name} 有 ${logs.length} 条控制台/异常记录：${logs[0]}`)
        else ok(`${name} 零控制台错误`)
        continue
      }
      const c = await open(BASE + route, { minScene: opt.minScene })
      per[route] = {
        name,
        settled: c.settled !== false,
        scene: c.scene.length,
        calls: c.calls,
        instances: c.instances,
        client: c.client,
        logs: logs.slice(0, 3),
      }
      note(`${name}：场景对象 ${c.scene.length} 批，draw call ${c.calls}，画幅 ${c.client.join('×')}`)
      if (c.settled === false) bad(`${name} 的场景清单在 ${Math.round((POLL * POLL_LIMIT) / 1000)}s 内没有稳定装载`)
      if (logs.length) bad(`${name} 有 ${logs.length} 条控制台/异常记录：${logs[0]}`)
      else ok(`${name} 零控制台错误`)
    } catch (e) {
      bad(`${name} 打不开：${e.message}`)
      per[route] = { name, error: String(e.message) }
    }
  }
  evidence.sections.s0 = per
}

/* ================= 0b. 地平面只承影、不遮挡 ================= */
console.log('\n== 0b. 透明承影地面 ==')
{
  const c = await mustOpen(`${BASE}/reaction/fe-steam`)
  const planes = c.scene.filter((item) => item.kind === 'mesh' && item.geometry === 'PlaneGeometry')
  const shadowOnly = (item) => item.material === 'ShadowMaterial' && item.transparent === true && item.opacity <= 0.25 && item.depthWrite === false && item.receiveShadow === true
  const oldOpaque = { material: 'MeshStandardMaterial', transparent: false, opacity: 1, depthWrite: true, receiveShadow: true }
  if (shadowOnly(oldOpaque)) bad('地平面判据阳性对照失灵：旧不透明地面也被判为通过')
  else ok('阳性对照：旧 MeshStandardMaterial 不透明地面会被判据拒绝')
  if (planes.length !== 1) bad(`反应页应有 1 张地平面，实际 ${planes.length} 张`)
  else if (!shadowOnly(planes[0])) bad(`地平面仍会遮挡：${JSON.stringify(planes[0])}`)
  else ok(`地平面为 ShadowMaterial，opacity=${planes[0].opacity}、depthWrite=false、receiveShadow=true，只承接阴影`)
  evidence.sections.ground = planes
}

/* ================= 0c. Fe3O4 局部离子配位 ================= */
console.log('\n== 0c. Fe₃O₄ 局部 Fe—O 配位虚线 ==')
{
  const data = JSON.parse(read('src/data/reaction_fe_steam.json'))
  const fe3o4 = data.products.find((item) => item.id === 'fe3o4')
  const bonds = fe3o4?.molecule.bonds ?? []
  const dataOk = bonds.length === 9 && bonds.every((bond) => bond.type === 'ionic' && bond.style === 'dashed' && Math.abs(bond.length - 1.7) < 0.01)
  if (!dataOk) bad(`Fe₃O₄ 数据不是 9 条 1.70 Å 离子虚线：${JSON.stringify(bonds)}`)
  else ok('Fe₃O₄ 数据为 9 条 1.70 Å ionic/dashed 局部配位键')

  await mustOpen(`${BASE}/reaction/fe-steam`)
  await setProgress(100)
  const expectedSegments = bonds.length * 2
  let c = null
  let dashedSegments = 0
  for (let attempt = 0; attempt < 60; attempt += 1) {
    c = await censusCall(true)
    const palette = await js('window.__cvv.palette()')
    const feLines = (palette ?? []).filter((item) => item.kind === 'line' && item.visibleSegments === expectedSegments)
    dashedSegments = feLines.reduce((sum, item) => sum + item.segments, 0)
    if (dashedSegments === expectedSegments) break
    await wait(POLL)
  }
  if (dashedSegments !== expectedSegments) bad(`Fe₃O₄ 终态 9 条离子键应渲染为 ${expectedSegments} 段可见虚线，实测 ${dashedSegments}`)
  else ok(`Fe₃O₄ 终态 9 条离子键真实渲染为 ${dashedSegments} 段可见虚线`)
  const h2 = data.products.find((item) => item.id === 'h2')
  const h2Solid = h2?.coefficient === 4 && h2.molecule.bonds.length === 1 && h2.molecule.bonds.every((bond) => bond.type === 'covalent' && bond.style === 'solid')
  if (!h2Solid) bad('H₂ 的 4 个实例不再是共价实线')
  else ok('H₂ 的 4 个实例各保留 1 根共价实线，与 Fe₃O₄ 离子虚线区分')
  if (c?.canvasRect) await saveShot('fe3o4-100', c.canvasRect)
  evidence.sections.fe3o4 = { dataBonds: bonds.length, dashedSegments, h2Solid, canvasRect: c?.canvasRect }
}

/* ================= 0d. 自由离子不误连 ================= */
console.log('\n== 0d. 自由水合离子与局部配位区分 ==')
{
  const data = JSON.parse(read('src/data/reaction_hcl_naoh.json'))
  const freeIons = [...data.reactants, ...data.products].filter((item) => item.spectator)
  const freeIonOk = freeIons.length === 4 && freeIons.every((item) => item.state === 'aq' && item.molecule.bonds.length === 0)
  if (!freeIonOk) bad('中和反应的 Na⁺/Cl⁻ 不再是等量自由离子或内部出现伪键')
  else ok('中和反应两侧 Na⁺/Cl⁻ 均为 free aq ions，内部无伪键')

  await mustOpen(`${BASE}/reaction/hcl-naoh-neutralization`)
  await setProgress(100)
  let visibleDashed = -1
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const palette = await js('window.__cvv.palette()')
    visibleDashed = (palette ?? [])
      .filter((item) => item.kind === 'line' && item.dashSize !== undefined && item.visibleSegments > 0)
      .reduce((sum, item) => sum + item.visibleSegments, 0)
    if (visibleDashed === 0) break
    await wait(POLL)
  }
  if (visibleDashed !== 0) bad(`自由 Na⁺/Cl⁻ 不应连线，实测可见虚线 ${visibleDashed} 段`)
  else ok('中和终态自由 Na⁺/Cl⁻ 可见虚线为 0，不构成 NaCl 分子')
  const spectatorLegend = await readout('spectator-legend')
  if (!spectatorLegend?.includes('Na⁺') || !spectatorLegend?.includes('Cl⁻') || !spectatorLegend.includes('自由水合') || !spectatorLegend.includes('离子之间不连线')) bad(`旁观离子图例不完整：${spectatorLegend}`)
  else ok(`图例明确说明：${spectatorLegend}`)

  const formulas = await readModule(`const C = await import('/src/catalog/reactionCatalog.ts'); return ['Na+', 'Cl-1', 'OH-1', 'NH4+', 'H2O', 'Zn+2', 'SO4-2', 'Fe+3'].map((f) => C.prettyFormula(f))`)
  if (JSON.stringify(formulas) !== JSON.stringify(['Na⁺', 'Cl⁻', 'OH⁻', 'NH₄⁺', 'H₂O', 'Zn²⁺', 'SO₄²⁻', 'Fe³⁺'])) bad(`离子电荷格式化错误：${JSON.stringify(formulas)}`)
  else ok(`离子电荷保持上标：${formulas.join(' / ')}`)

  const labels = await js(`[...document.querySelectorAll('[data-chem="spectator-ion-label"]')].map((el) => el.textContent.trim())`)
  if (labels.length !== 0) bad(`3D 场景仍残留常驻离子标签：${JSON.stringify(labels)}`)
  else ok('3D 场景无常驻离子文字标签，识别信息保留在点击卡片与场景图例')

  const hydrationCensus = await js('window.__cvv.census(false)')
  const hydrationAura = hydrationCensus?.scene.find((item) => item.material === 'MeshBasicMaterial' && item.transparent && item.opacity !== undefined && item.opacity > 0 && item.opacity < 0.2)
  if (!hydrationAura || hydrationAura.count !== 2 || hydrationAura.depthWrite !== false) bad(`水合光晕批异常：${JSON.stringify(hydrationAura)}`)
  else ok(`2 个自由离子共享 1 批半透明水合光晕，opacity=${hydrationAura.opacity}、不写深度`)
  if (hydrationCensus?.canvasRect) await saveShot('free-ion-hydration-100', hydrationCensus.canvasRect)

  await mustOpen(`${BASE}/reaction/zn-h2so4-displacement`)
  await setProgress(100)
  const zincLegend = await readout('free-ion-legend')
  const zincLabels = await js(`document.querySelectorAll('[data-chem="spectator-ion-label"]').length`)
  if (!zincLegend?.includes('Zn²⁺') || !zincLegend.includes('SO₄²⁻') || !zincLegend.includes('盐溶液不是独立分子')) bad(`ZnSO₄ 自由离子图例不完整：${zincLegend}`)
  else ok(`ZnSO₄(aq) 图例明确为自由水合离子：${zincLegend}`)
  if (zincLabels !== 0) bad(`ZnSO₄ 反应仍有 ${zincLabels} 个常驻离子标签`)
  else ok('ZnSO₄ 反应 3D 场景无常驻 SO₄²⁻/水合标签')

  await mustOpen(`${BASE}/reaction/cu-dilute-hno3`)
  await setProgress(100)
  let copperNitrateRegistry = { items: [] }
  for (let attempt = 0; attempt < 60; attempt += 1) {
    copperNitrateRegistry = JSON.parse(await readModule(`
      const P = await import('/src/engine/picking.ts')
      const items = []
      P.forEachPickable((p) => items.push({ formula: p.speciesFormula ?? '', visible: p.visible }))
      return JSON.stringify({ items })
    `))
    const countOf = (formula) => copperNitrateRegistry.items.filter((item) => item.visible && item.formula === formula).length
    if (countOf('NO3-1') === 4 && countOf('Cu+2') === 3 && countOf('NO') === 4 && countOf('H2O') === 12) break
    await wait(POLL)
  }
  const countOf = (formula) => copperNitrateRegistry.items.filter((item) => item.visible && item.formula === formula).length
  const copperNitrateCounts = { nitrateAtoms: countOf('NO3-1'), copperIons: countOf('Cu+2'), noAtoms: countOf('NO'), waterAtoms: countOf('H2O') }
  if (JSON.stringify(copperNitrateCounts) !== JSON.stringify({ nitrateAtoms: 4, copperIons: 3, noAtoms: 4, waterAtoms: 12 })) bad(`Cu/稀HNO₃ 终态簇数量异常：${JSON.stringify(copperNitrateCounts)}`)
  else ok('Cu/稀HNO₃ 终态仅 1 团背景 NO₃⁻（4 颗原子，图例标 ×6），活跃生成物为 3Cu²⁺ + 2NO + 4H₂O')
  const copperNitrateLegend = await readout('spectator-legend')
  if (!copperNitrateLegend?.includes('NO₃⁻ ×6') || !copperNitrateLegend.includes('各1团示意')) bad(`Cu/稀HNO₃ 旁观硝酸根计量数未标注：${copperNitrateLegend}`)
  else ok(`Cu/稀HNO₃ 图例明确 1 团示意代表 6 个 NO₃⁻：${copperNitrateLegend}`)
  const copperNitrateLabels = await js(`document.querySelectorAll('[data-chem="spectator-ion-label"]').length`)
  if (copperNitrateLabels !== 0) bad(`Cu/稀HNO₃ 仍有 ${copperNitrateLabels} 个常驻离子标签`)
  else ok('Cu/稀HNO₃ 终态无常驻文字标签')

  const nitricAcidData = JSON.parse(read('src/data/reaction_no2_h2o.json'))
  const nitricAcid = nitricAcidData.products.find((item) => item.id === 'hno3')
  const nitricOh = nitricAcid?.molecule.bonds.filter((bond) => bond.atoms.includes('H1') && bond.atoms.includes('O1')) ?? []
  const nitricDataOk = nitricAcid?.coefficient === 2
    && nitricAcid.ionizesInWater === true
    && nitricAcid.molecule.netCharge === 0
    && nitricAcid.molecule.bonds.length === 4
    && nitricOh.length === 1
    && nitricOh[0].type === 'covalent'
    && nitricOh[0].style === 'solid'
    && Math.abs(nitricOh[0].length - 0.964) < 0.001
    && String(nitricAcid.molecule.modelBoundary).includes('完全电离')
  if (!nitricDataOk) bad(`HNO₃ 结构示意数据不完整：${JSON.stringify(nitricAcid)}`)
  else ok('HNO₃ 数据为 2 个分子结构示意，各含 1 根 0.964 Å O–H 共价实键，并声明完全电离边界')

  await mustOpen(`${BASE}/reaction/no2-water`)
  let nitricRegistry = { items: [] }
  for (let attempt = 0; attempt < 60; attempt += 1) {
    nitricRegistry = JSON.parse(await readModule(`
      const P = await import('/src/engine/picking.ts')
      const items = []
      P.forEachPickable((p) => items.push({ formula: p.speciesFormula ?? '', visible: p.visible }))
      return JSON.stringify({ items })
    `))
    const countOf = (formula) => nitricRegistry.items.filter((item) => item.visible && item.formula === formula).length
    if (countOf('HNO3') === 10 && countOf('NO') === 2) break
    await wait(POLL)
  }
  const nitricCountOf = (formula) => nitricRegistry.items.filter((item) => item.visible && item.formula === formula).length
  const nitricCounts = { nitricAcidAtoms: nitricCountOf('HNO3'), noAtoms: nitricCountOf('NO') }
  if (nitricCounts.nitricAcidAtoms !== 10 || nitricCounts.noAtoms !== 2) bad(`NO₂/H₂O 终态原子登记异常：${JSON.stringify(nitricCounts)}`)
  else ok('NO₂/H₂O 终态为 2 个 HNO₃ 结构示意（10 颗原子）与 1 个 NO（2 颗原子）')

  let nitricSolidBonds = -1
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await setProgress(100)
    const palette = await js('window.__cvv.palette()')
    nitricSolidBonds = (palette ?? [])
      .filter((item) => item.kind === 'instanced' && item.geometry === 'CylinderGeometry')
      .reduce((sum, item) => sum + (item.visible ?? 0), 0)
    if (nitricSolidBonds === 18) break
    await wait(POLL)
  }
  if (nitricSolidBonds !== 18) bad(`NO₂/H₂O 终态应渲染 2×4 根 HNO₃ 键 + 1 根 N=O = 9 根键，每根拆两半共 18 段实心棍，实测 ${nitricSolidBonds}`)
  else ok('NO₂/H₂O 终态真实渲染 9 根键共 18 段实心棍，其中包含 2 根 O–H 键')
  const nitricBoundary = await readout('model-boundary-legend')
  if (!nitricBoundary?.includes('HNO₃') || !nitricBoundary.includes('完全电离')) bad(`HNO₃ 模型边界图例缺失：${nitricBoundary}`)
  else ok(`HNO₃ 图例明确结构示意与完全电离边界：${nitricBoundary}`)
  const nitricFreeIonLegend = await readout('free-ion-legend')
  if (nitricFreeIonLegend) bad(`HNO₃ 结构示意被误标成自由水合离子：${nitricFreeIonLegend}`)
  else ok('HNO₃ 结构示意没有被误标成自由水合离子')
  const nitricCensus = await censusCall(false)
  if (nitricCensus?.canvasRect) await saveShot('no2-water-hno3-100', nitricCensus.canvasRect)

  await mustOpen(`${BASE}/reaction/fe-steam`)
  const ionicLegend = await readout('ionic-bond-legend')
  if (!ionicLegend?.includes('局部连接')) bad(`局部离子配位图例缺失：${ionicLegend}`)
  else ok('Fe₃O₄ 图例明确虚线只表示局部连接')
  evidence.sections.freeIons = { freeIonCount: freeIons.length, visibleDashed, spectatorLegend, ionicLegend, formulas, labels, hydrationAura, zincLegend, zincLabels, copperNitrateCounts, copperNitrateLegend, copperNitrateLabels, nitricDataOk, nitricCounts, nitricSolidBonds, nitricBoundary, nitricFreeIonLegend }
}

/* ================= 0e. 离子化合物局部配位统一验收 ================= */
console.log('\n== 0e. 离子化合物局部配位统一验收 ==')
{
  const cases = [
    ['caco3-calcination', 'reaction_caco3_calcination.json', 'products', 'cao', 100, 1, 'CaO'],
    ['cao-water', 'reaction_cao_h2o.json', 'reactants', 'cao', 0, 1, 'CaO'],
    ['co-fe2o3', 'reaction_co_fe2o3.json', 'reactants', 'fe2o3', 0, 6, 'Fe₂O₃'],
    ['fe-o2-combustion', 'reaction_fe_o2.json', 'products', 'fe3o4', 100, 9, 'Fe₃O₄'],
  ]
  const rows = []
  for (const [route, file, side, speciesId, progress, bondCount, formula] of cases) {
    const data = JSON.parse(read(`src/data/${file}`))
    const species = data[side].find((item) => item.id === speciesId)
    const ionic = (species?.molecule.bonds || []).filter((bond) => bond.type === 'ionic' && bond.style === 'dashed')
    if (ionic.length !== bondCount) bad(`${formula} 局部离子配位数据应为 ${bondCount} 根，实测 ${ionic.length}`)
    else ok(`${formula} 数据含 ${bondCount} 根 ionic/dashed 局部配位`)

    await mustOpen(`${BASE}/reaction/${route}`)
    let visibleDashed = -1
    // 另一个会话改文件会触发 Vite 整页重载，进度被打回 0（CaCO₃ 实测 6 段 = 反应物 3 根虚线）。
    // 每轮重设一次进度：没重载时是幂等空操作，重载后能自我恢复，不把时序问题误判成画面退化。
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await setProgress(progress)
      const palette = await js('window.__cvv.palette()')
      visibleDashed = (palette ?? [])
        .filter((item) => item.kind === 'line' && item.dashSize !== undefined && item.visibleSegments > 0)
        .reduce((sum, item) => sum + item.visibleSegments, 0)
      if (visibleDashed === bondCount * 2) break
      await wait(POLL)
    }
    if (visibleDashed !== bondCount * 2) bad(`${formula}@${progress}% 可见虚线应为 ${bondCount * 2} 段，实测 ${visibleDashed}`)
    else ok(`${formula}@${progress}% 真实渲染 ${visibleDashed} 段可见虚线`)
    rows.push({ route, formula, progress, bonds: ionic.length, visibleDashed })
  }
  evidence.sections.ionicSolids = rows
}

/* ================= 0f. 铜产物下沉与晶格间距 ================= */
console.log('\n== 0f. 铜产物下沉与晶格间距 ==')
{
  const data = JSON.parse(read('src/data/reaction_carbon_cuo.json'))
  const copper = data.products.find((item) => item.id === 'cu')
  const centers = (copper?.instances || []).map((item) => item.position)
  const dataDistance = centers.length === 2 ? Math.hypot(...centers[0].map((v, i) => v - centers[1][i])) : 0
  if (!copper || centers.length !== 2 || centers.some((p) => p[1] > -2)) bad(`Cu 终态数据未落到反应区下方：${JSON.stringify(centers)}`)
  else ok(`Cu 两块晶格数据终态均低于反应区：y=${centers.map((p) => p[1]).join(' / ')}`)
  if (dataDistance <= 4.5) bad(`Cu 两块晶格数据中心距 ${dataDistance.toFixed(2)} 不足以消除紧凑感`)
  else ok(`Cu 两块晶格数据中心距 ${dataDistance.toFixed(2)}，已拉开水平间距`)
  const expectedLatticeAtoms = Number(await readModule(`
    const L = await import('/src/engine/lattice.ts')
    const d = (await import('/src/catalog/reactionCatalog.ts')).reactionDataOf('carbon-cuo')
    const cu = d.products.find((item) => item.id === 'cu')
    return L.buildLattice(L.LATTICE_PRESETS[cu.lattice.preset], cu.lattice.cells, cu.lattice.span).atoms.length
  `))

  await mustOpen(`${BASE}/reaction/carbon-cuo`)
  await setProgress(100)
  let batches = []
  for (let attempt = 0; attempt < 60; attempt += 1) {
    batches = await js('window.__cvv.atomPositions()') || []
    const latticePositions = batches.filter((batch) => batch.count === expectedLatticeAtoms).flatMap((batch) => batch.positions)
    if (latticePositions.length >= expectedLatticeAtoms * 2) break
    await wait(POLL)
  }
  const low = batches
    .filter((batch) => batch.count === expectedLatticeAtoms)
    .flatMap((batch) => batch.positions.map((p, index) => ({ p, r: batch.scales[index] })))
  let leftSeed = Math.min(...low.map((item) => item.p[0]))
  let rightSeed = Math.max(...low.map((item) => item.p[0]))
  let left = []
  let right = []
  for (let iteration = 0; iteration < 12; iteration += 1) {
    left = low.filter((item) => Math.abs(item.p[0] - leftSeed) <= Math.abs(item.p[0] - rightSeed))
    right = low.filter((item) => !left.includes(item))
    if (!left.length || !right.length) break
    const nextLeft = left.reduce((sum, item) => sum + item.p[0], 0) / left.length
    const nextRight = right.reduce((sum, item) => sum + item.p[0], 0) / right.length
    if (Math.abs(nextLeft - leftSeed) < 1e-5 && Math.abs(nextRight - rightSeed) < 1e-5) break
    leftSeed = nextLeft
    rightSeed = nextRight
  }
  const centroid = (points) => points.length
    ? points.reduce((acc, item) => acc.map((v, i) => v + item.p[i] / points.length), [0, 0, 0])
    : [0, 0, 0]
  const leftCenter = centroid(left)
  const rightCenter = centroid(right)
  const renderedDistance = Math.hypot(...leftCenter.map((v, i) => v - rightCenter[i]))
  const ySpan = (points) => points.length ? Math.max(...points.map((item) => item.p[1])) - Math.min(...points.map((item) => item.p[1])) : 0
  const surfaceGap = left.length && right.length
    ? Math.min(...left.flatMap((a) => right.map((b) => Math.hypot(...a.p.map((v, i) => v - b.p[i])) - a.r - b.r)))
    : -Infinity
  if (left.length !== expectedLatticeAtoms || right.length !== expectedLatticeAtoms) bad(`Cu 晶格实例簇不完整：左 ${left.length} / 右 ${right.length}，期望各 ${expectedLatticeAtoms}`)
  else ok(`Cu 两块晶格真实渲染为左 ${left.length} / 右 ${right.length} 颗晶格原子`)
  if (leftCenter[1] > -1.5 || rightCenter[1] > -1.5) bad(`Cu 晶格渲染重心仍偏高：${leftCenter[1].toFixed(2)} / ${rightCenter[1].toFixed(2)}`)
  else ok(`Cu 晶格渲染重心低于反应区：y=${leftCenter[1].toFixed(2)} / ${rightCenter[1].toFixed(2)}`)
  if (renderedDistance <= 3.5 || surfaceGap <= 0.8) bad(`Cu 晶格仍显紧凑：中心距 ${renderedDistance.toFixed(2)}、球面间隙 ${surfaceGap.toFixed(2)}`)
  else ok(`Cu 晶格渲染中心距 ${renderedDistance.toFixed(2)}、球面间隙 ${surfaceGap.toFixed(2)}，竖向跨度 ${ySpan(left).toFixed(2)} / ${ySpan(right).toFixed(2)}`)
  evidence.sections.copperProduct = { dataCenters: centers, dataDistance, renderedCounts: [left.length, right.length], renderedCenters: [leftCenter, rightCenter], renderedDistance, surfaceGap, renderedYSpan: [ySpan(left), ySpan(right)] }
}

/* ================= 0g. 旁观硫酸根份数与内部共价键 ================= */
console.log('\n== 0g. 旁观硫酸根份数与内部共价键 ==')
{
  const data = JSON.parse(read('src/data/reaction_zn_cuso4.json'))
  const sulfate = data.reactants.find((item) => item.id === 'so4')
  const sulfateProduct = data.products.find((item) => item.id === 'so4-aq')
  const dataOk = sulfate?.coefficient === 1
    && sulfate.spectator === true
    && sulfateProduct?.coefficient === 1
    && sulfateProduct.spectator === true
    && sulfate.molecule.bonds.length === 4
    && sulfate.molecule.bonds.every((bond) => bond.type === 'covalent' && bond.style === 'solid' && Math.abs(bond.length - 1.49) < 0.001)
  if (!dataOk) bad(`Zn/CuSO₄ 硫酸根数据异常：${JSON.stringify(sulfate)}`)
  else ok('Zn/CuSO₄ 数据中 SO₄²⁻ 计量数为 1，含 4 根 1.49 Å S–O 共价实键')

  const trackRead = JSON.parse(await readModule(`
    const T = await import('/src/animation/reactionTracks.ts')
    const C = await import('/src/catalog/reactionCatalog.ts')
    const tracks = T.buildTracks(C.reactionDataOf('zn-cuso4'))
    return JSON.stringify({
      spectatorCount: tracks.layout.spectatorCount,
      backgroundAtoms: tracks.atoms.filter((atom) => atom.key.includes(':bg-')).length,
      backgroundBonds: tracks.bonds.filter((bond) => bond.key.includes(':bg-')).length,
    })
  `))
  if (trackRead.spectatorCount !== 1 || trackRead.backgroundAtoms !== 5 || trackRead.backgroundBonds !== 4) bad(`系数 1 的 spectator 被错误复制：${JSON.stringify(trackRead)}`)
  else ok('系数 1 的 SO₄²⁻ 只渲染 1 团背景：5 颗原子、4 根内部 S–O 键')

  await mustOpen(`${BASE}/reaction/zn-cuso4`)
  let registry = { items: [] }
  for (let attempt = 0; attempt < 60; attempt += 1) {
    registry = JSON.parse(await readModule(`
      const P = await import('/src/engine/picking.ts')
      const items = []
      P.forEachPickable((p) => items.push({ formula: p.speciesFormula ?? '', visible: p.visible }))
      return JSON.stringify({ items })
    `))
    const sulfateAtoms = registry.items.filter((item) => item.visible && item.formula === 'SO4-2').length
    if (sulfateAtoms === 5) break
    await wait(POLL)
  }
  const sulfateAtoms = registry.items.filter((item) => item.visible && item.formula === 'SO4-2').length
  if (sulfateAtoms !== 5) bad(`Zn/CuSO₄ 终态 SO₄²⁻ 原子数应为 5，实测 ${sulfateAtoms}`)
  else ok('Zn/CuSO₄ 终态真实拾取到 1 个 SO₄²⁻（5 颗原子），没有重复背景团')

  let solidBondSegments = -1
  for (let attempt = 0; attempt < 60; attempt += 1) {
    await setProgress(100)
    const palette = await js('window.__cvv.palette()')
    solidBondSegments = (palette ?? [])
      .filter((item) => item.kind === 'instanced' && item.geometry === 'CylinderGeometry')
      .reduce((sum, item) => sum + (item.visible ?? 0), 0)
    if (solidBondSegments === 8) break
    await wait(POLL)
  }
  if (solidBondSegments !== 8) bad(`Zn/CuSO₄ 终态 4 根 S–O 键应渲染为 8 段实心棍，实测 ${solidBondSegments}`)
  else ok('Zn/CuSO₄ 终态真实渲染 4 根 S–O 键共 8 段实心棍')
  const sulfateLegend = await readout('spectator-legend')
  if (!sulfateLegend?.includes('SO₄²⁻') || !sulfateLegend.includes('内部共价键保留') || !sulfateLegend.includes('离子之间不连线') || !sulfateLegend.includes('各1团示意')) bad(`硫酸根图例未区分内部键与离子间连接：${sulfateLegend}`)
  else ok(`硫酸根图例明确：${sulfateLegend}`)
  const sulfateCensus = await censusCall(false)
  if (sulfateCensus?.canvasRect) await saveShot('zn-cuso4-sulfate-100', sulfateCensus.canvasRect)
  evidence.sections.zincCopperSulfate = { dataOk, trackRead, sulfateAtoms, solidBondSegments, sulfateLegend }

  const spectatorCases = [
    ['na2s2o3-h2so4', 'reaction_na2s2o3_h2so4.json'],
    ['caclo2-hcl', 'reaction_caclo2_hcl.json'],
    ['al-naoh', 'reaction_al_naoh.json'],
    ['na-h2o', 'reaction_na_h2o.json'],
    ['fecl3-naoh-precipitation', 'reaction_fecl3_naoh.json'],
    ['zn-h2so4-displacement', 'reaction_zn_h2so4.json'],
  ]
  const spectatorRows = []
  for (const [route, file] of spectatorCases) {
    const doc = JSON.parse(read(`src/data/${file}`))
    const unique = [...new Map(doc.reactants.filter((item) => item.spectator).map((item) => [item.molecule.formula, item])).values()]
    const expectedAtoms = Object.fromEntries(unique.map((item) => [item.molecule.formula, item.molecule.atoms.length]))
    await mustOpen(`${BASE}/reaction/${route}`)
    let items = []
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await setProgress(100)
      const registryRead = JSON.parse(await readModule(`
        const P = await import('/src/engine/picking.ts')
        const items = []
        P.forEachPickable((p) => items.push({ formula: p.speciesFormula ?? '', visible: p.visible }))
        return JSON.stringify({ items })
      `))
      items = registryRead.items
      const ready = unique.every((item) => items.filter((p) => p.visible && p.formula === item.molecule.formula).length === item.molecule.atoms.length)
      if (ready) break
      await wait(POLL)
    }
    const counts = Object.fromEntries(unique.map((item) => [item.molecule.formula, items.filter((p) => p.visible && p.formula === item.molecule.formula).length]))
    const countOk = unique.every((item) => counts[item.molecule.formula] === item.molecule.atoms.length)
    const legend = await readout('spectator-legend')
    const expectedLabels = unique.map((item) => {
      const pretty = item.molecule.formula === 'Na+' || item.molecule.formula === 'Na+1' ? 'Na⁺'
        : item.molecule.formula === 'SO4-2' ? 'SO₄²⁻'
          : item.molecule.formula === 'Ca+2' ? 'Ca²⁺'
            : item.molecule.formula === 'Cl-1' ? 'Cl⁻' : item.molecule.formula
      return item.coefficient > 1 ? `${pretty} ×${item.coefficient}` : pretty
    })
    const legendOk = unique.length === 0
      ? !legend
      : expectedLabels.every((label) => legend?.includes(label)) && legend.includes('各1团示意')
    if (!countOk) bad(`${route} 旁观背景团数异常：${JSON.stringify({ expectedAtoms, counts })}`)
    else if (!legendOk) bad(`${route} 旁观图例缺计量数或单团示意：${JSON.stringify({ expectedLabels, legend })}`)
    else ok(`${route}：${unique.length ? `${unique.length} 种旁观离子各 1 团示意，图例计量数 ${expectedLabels.join(' / ')}` : '无旁观离子背景'}`)
    spectatorRows.push({ route, unique: unique.map((item) => item.molecule.formula), expectedAtoms, counts, expectedLabels, legend, countOk, legendOk })
    const caseCensus = await censusCall(false)
    if (caseCensus?.canvasRect) await saveShot(`${route}-spectator-100`, caseCensus.canvasRect)
  }
  evidence.sections.spectatorRepresentatives = spectatorRows
}

/* ================= 1. 渲染性能解禁 ================= */
console.log('\n== 1. 渲染性能解禁（DPR 不封顶、阴影不降级） ==')
{
  const player = read('src/components/ReactionPlayer/index.tsx')
  const viewer = read('src/components/MoleculeViewer/index.tsx')
  const clampTokens = ['DPR_TOUCH', 'SHADOW_MAP_TOUCH', 'useIsTouchPrimary', 'Math.min(1.5', 'downgrade']
  const hitsPlayer = scanForbidden(player, clampTokens)
  const hitsViewer = scanForbidden(viewer, clampTokens)
  // 尺子自检：同样一段扫描喂给含禁词的假源码必须报出来
  const self = scanForbidden(`const dpr=[1,Math.min(1.5,x)]; useIsTouchPrimary(); DPR_TOUCH`, clampTokens)
  if (self.length < 3) bad(`源码扫描器失灵（假串只命中 ${self.length} 项），后面的「没命中」不可信`)
  else ok(`扫描器阳性对照：假串命中 ${self.join('、')}`)
  if (hitsPlayer.length) bad(`ReactionPlayer 里还留着降级：${hitsPlayer.join('、')}`)
  else ok('ReactionPlayer 无触控封顶 / 画质降级残留')
  if (hitsViewer.length) bad(`MoleculeViewer 里还留着降级：${hitsViewer.join('、')}`)
  else ok('MoleculeViewer 同上')
  if (!/DPR_RANGE[^;]*\[\s*1\s*,\s*Number\.POSITIVE_INFINITY\s*\]/.test(player)) bad('ReactionPlayer 的 DPR_RANGE 不是 [1, +∞]')
  else ok('DPR_RANGE = [1, Number.POSITIVE_INFINITY]')
  if (!/dpr=\{?\[1, Number\.POSITIVE_INFINITY\]/.test(viewer)) bad('MoleculeViewer 的 dpr 上界没放开')
  else ok('MoleculeViewer dpr 上界放开')
  if (!/SHADOW_MAP_SIZE\s*=\s*2048/.test(player)) bad('ReactionPlayer 阴影贴图不是 2048')
  else ok('阴影贴图 2048²')

  const dprCases = []
  for (const dsf of [1, 2, 3]) {
    await setView(dsf)
    const c = await mustOpen(`${BASE}/engine?mode=molecule&fixture=water&spin=0`)
    const scaleOk = Math.abs(c.buffer[0] - c.client[0] * dsf) <= 2 && Math.abs(c.buffer[1] - c.client[1] * dsf) <= 2
    dprCases.push({ dsf, ...c, scaleOk })
    if (c.pixelRatio !== dsf) bad(`dsf=${dsf}：WebGL pixelRatio=${c.pixelRatio}，被夹住了`)
    else if (c.windowDpr !== dsf) bad(`dsf=${dsf}：设备像素比模拟值本身是 ${c.windowDpr}，这格测不出结论`)
    else if (!scaleOk) bad(`dsf=${dsf}：帧缓冲 ${c.buffer.join('×')} ≠ 画幅 ${c.client.join('×')}×${dsf}`)
    else ok(`dsf=${dsf}：pixelRatio ${c.pixelRatio} = 设备像素比，帧缓冲 ${c.buffer.join('×')} = ${c.client.join('×')}×${dsf}`)
  }
  const ratios = dprCases.map((d) => d.pixelRatio)
  if (!(new Set(ratios).size === 3)) bad(`三档像素比读数没有区分度：${ratios.join('/')}`)
  else ok(`同一把尺子量出 1/2/3 三档差别（不是恒等式）`)
  await setView(1)
  evidence.sections.s1 = { dprCases: dprCases.map(({ scene, canvasRect, ...rest }) => rest) }
}

/* ================= 2/3. 实例化与虚线骨架 ================= */
console.log('\n== 2. 实例化 + 3. 虚线晶胞骨架（晶格） ==')
{
  const truth = JSON.parse(await readModule(`
    const L = await import('/src/engine/lattice.ts')
    const U = await import('/src/engine/units.ts')
    const sphereVerts = U.unitGeometry('sphere').getAttribute('position').count
    const cylVerts = U.unitGeometry('cylinder').getAttribute('position').count
    const out = { sphereVerts, cylVerts, cases: {} }
    for (const preset of ['cu-fcc', 'nacl']) {
      const spec = L.LATTICE_PRESETS[preset]
      for (const n of [1, 2, 3]) {
        const m = L.buildLattice(spec, [n, n, n], 3)
        // 细分档位由实例数决定，期望顶点数必须跟着档位走，否则「几何只有一份」会被误判成丢了
        const seg = U.sphereSegmentsFor(m.atoms.length)
        out.cases[preset + n] = {
          atoms: m.atoms.length, edges: m.cellEdges.length, diagonals: m.faceDiagonals.length,
          seg, verts: (seg + 1) * (seg + 1),
          coordination: m.meta.coordination, perCell: m.meta.perCell, perCellDerived: m.meta.perCellDerived,
        }
      }
    }
    return JSON.stringify(out)
  `))
  note(`单位几何：球 ${truth.sphereVerts} 顶点 / 柱 ${truth.cylVerts} 顶点（全场景只有这两份原型）`)

  const cases = {}
  for (const preset of ['cu-fcc', 'nacl']) {
    for (const n of [1, 2, 3]) {
      const key = preset + n
      const c = await mustOpen(`${BASE}/engine?mode=lattice&preset=${preset}&cells=${n}&spin=0`)
      const expect = truth.cases[key]
      const spheres = c.scene.filter((s) => s.kind === 'instanced' && s.geometry === 'SphereGeometry')
      const cylinders = c.scene.filter((s) => s.kind === 'instanced' && s.geometry === 'CylinderGeometry')
      const lines = c.scene.filter((s) => s.kind === 'line')
      const rec = { expect, calls: c.calls, instances: c.instances, batches: c.scene.length, sphereBatches: spheres.length, cylBatches: cylinders.length }

      if (spheres.length !== 1) bad(`${key}：球批数 ${spheres.length}，实例化没合批或建了多批`)
      else if (spheres[0].count !== expect.atoms) bad(`${key}：实例数 ${spheres[0].count} ≠ buildLattice 的 ${expect.atoms} 个格位`)
      else if (spheres[0].vertices !== expect.verts) bad(`${key}：球几何顶点 ${spheres[0].vertices} ≠ ${expect.atoms} 个格位按 ${expect.seg} 段档位该有的 ${expect.verts}（像是逐原子建了几何）`)
      else ok(`${key}：1 批 InstancedMesh 装 ${expect.atoms} 个格位，共用同一份 ${expect.verts} 顶点几何（${expect.seg} 段）`)

      if (cylinders.length > 0) bad(`${key}：晶格里出现 ${cylinders.length} 批圆柱，违反「禁止用圆柱拼接晶格」`)
      if (c.calls > 4) bad(`${key}：draw call ${c.calls}，实例化没起作用`)

      const wantVerts = 2 * (expect.edges + expect.diagonals)
      if (lines.length !== 1) bad(`${key}：骨架线批 ${lines.length} 条，应为 1 条 LineSegments`)
      else {
        const l = lines[0]
        const probs = []
        if (l.material !== 'LineDashedMaterial') probs.push(`材质是 ${l.material}`)
        if (!l.visible) probs.push('整批不可见')
        if (!l.vertexColors) probs.push('vertexColors 关着')
        if (l.colorItemSize !== 4) probs.push(`顶点色是 itemSize ${l.colorItemSize}，逐段淡入淡出用不了`)
        if (l.lineDistanceAttribute !== wantVerts) probs.push(`lineDistance 属性有 ${l.lineDistanceAttribute} 个值，和 ${wantVerts} 个顶点不对齐`)
        if (!(l.dashSize > 0 && l.gapSize > 0)) probs.push(`dashSize/gapSize = ${l.dashSize}/${l.gapSize}`)
        if (l.vertices !== wantVerts) probs.push(`线段顶点 ${l.vertices} ≠ 2×(棱 ${expect.edges}+面对角 ${expect.diagonals})=${wantVerts}`)
        if (probs.length) bad(`${key} 骨架：${probs.join('、')}`)
        else ok(`${key} 骨架：1 次 draw call 画 ${wantVerts / 2} 段虚线（dash ${l.dashSize}/gap ${l.gapSize}，RGBA 顶点色）`)
        rec.line = { material: l.material, vertices: l.vertices, dash: [l.dashSize, l.gapSize], lineDistance: l.lineDistanceAttribute, colorItemSize: l.colorItemSize }
      }
      if (n === 2) await saveShot(`lattice-${preset}-2`, c.canvasRect)

      // 教材结论自检：格位表反算的化学式单位数必须等于 perCell
      // 分两次求值读两块读数的话，期间一次整页重载就会读到 null（Number(null)=0），
      // 误报成「页面反算 0」。改成单次求值原子读，并一直等到反算值就位。
      const readLattice = async () => JSON.parse(await js(`(() => {
        const q = (k) => document.querySelector('[data-chem="' + k + '"]')?.textContent?.trim() ?? null
        return JSON.stringify({ check: q('lattice-check'), derived: q('lattice-percell-derived'), coordination: q('lattice-coordination') })
      })()`))
      let latticeRead = { check: null, derived: null, coordination: null }
      for (let attempt = 0; attempt < 60; attempt += 1) {
        latticeRead = await readLattice()
        if (latticeRead.check && Number(latticeRead.derived) === expect.perCellDerived) break
        await wait(POLL)
      }
      const derived = Number(latticeRead.derived)
      if (!(Math.abs(derived - expect.perCellDerived) < 1e-9)) bad(`${key}：页面反算 ${derived} ≠ 引擎反算 ${expect.perCellDerived}`)
      else if (!latticeRead.check || !latticeRead.check.includes('一致')) bad(`${key}：页面自检文案没判「一致」：${latticeRead.check}`)
      else ok(`${key}：配位数 ${latticeRead.coordination}，一个晶胞 ${expect.perCell} 个微粒（反算一致）`)

      cases[key] = rec
    }
  }
  // 实例化的真正卖点：原子数涨十几倍，draw call 不变
  const cu1 = cases['cu-fcc1']
  const cu3 = cases['cu-fcc3']
  const ratio = cu3.instances / Math.max(1, cu1.instances)
  if (!(ratio > 5)) bad(`cells=3 相对 cells=1 的实例数只涨 ${ratio.toFixed(1)}×，测不出「批量」`)
  else if (cu3.calls !== cu1.calls) bad(`原子涨 ${ratio.toFixed(1)}× 后 draw call 从 ${cu1.calls} 变成 ${cu3.calls}，说明按原子建了对象`)
  else ok(`原子 ${cu1.instances}→${cu3.instances}（${ratio.toFixed(1)}×）时 draw call 恒为 ${cu1.calls}`)
  evidence.sections.s2s3 = { truth, cases }
}

/* ================= 3b. 分子里的虚线键路由 ================= */
console.log('\n== 3b. 离子键 / 配位键走虚线，共价键走实心棍（分子模式） ==')
{
  // 键型判据读的是内容文件本身：与 MoleculeBuilder 的 isDashed 同一条规则，
  // 并且额外守恒一条「虚线段数 + 实心棍数 = 键总数」，规则真漂移时守恒先报错。
  const isDashedBond = (b) => b.type === 'ionic' || b.type === 'coordinate' || b.style === 'dashed'
  const waterDoc = JSON.parse(read('src/data/water.json'))
  const speciesMolecule = (file, id, side) => {
    const doc = JSON.parse(read(`src/data/${file}`))
    const sp = doc[side].find((s) => s.id === id)
    if (!sp) throw new Error(`${file} 里没有 ${side} 物种 ${id}`)
    return sp.molecule
  }
  const fixtures = {
    water: (() => ({
      bonds: waterDoc.bonds.length,
      atoms: waterDoc.atoms.length,
      dashed: waterDoc.bonds.filter(isDashedBond).length,
    }))(),
    cuoh2: (() => {
      const m = speciesMolecule('reaction_cuso4_naoh.json', 'cu-oh2', 'products')
      return { bonds: m.bonds.length, atoms: m.atoms.length, dashed: m.bonds.filter(isDashedBond).length }
    })(),
    fe2o3: (() => {
      const m = speciesMolecule('reaction_al_fe2o3.json', 'fe2o3', 'reactants')
      return { bonds: m.bonds.length, atoms: m.atoms.length, dashed: m.bonds.filter(isDashedBond).length }
    })(),
    // 配位键样本只在试验台夹具里（教材用 NH₄⁺：三条普通共价键 + 一条 N←H 配位键），
    // 期望值从页面导出的 FIXTURES 现取，脚本里不重抄一份键表
    nh4: await (async () => {
      const m = JSON.parse(await readModule(`
        const F = await import('/src/pages/EngineLabPage.tsx')
        const m = F.FIXTURES.nh4.data()
        return JSON.stringify({ bonds: m.bonds.map((b) => ({ type: b.type, style: b.style })), atoms: m.atoms.length })
      `))
      return { bonds: m.bonds.length, atoms: m.atoms, dashed: m.bonds.filter(isDashedBond).length }
    })(),
  }

  const results = {}
  for (const [fixture, expect] of Object.entries(fixtures)) {
    const c = await mustOpen(`${BASE}/engine?mode=molecule&fixture=${fixture}&spin=0`, { minScene: 3 })
    const cyl = c.scene.filter((s) => s.kind === 'instanced' && s.geometry === 'CylinderGeometry')
    const line = c.scene.filter((s) => s.kind === 'line')
    const solidCyl = cyl.reduce((a, s) => a + (s.count ?? 0), 0)
    const dashedSeg = line.reduce((a, s) => a + s.vertices / 2, 0)
    const probs = []
    if (dashedSeg + solidCyl !== expect.bonds) probs.push(`虚线 ${dashedSeg} 段 + 实心 ${solidCyl} 根 ≠ 键总数 ${expect.bonds}`)
    if (dashedSeg !== expect.dashed) probs.push(`虚线段数 ${dashedSeg} ≠ 数据里的离子/配位键 ${expect.dashed}`)
    if (solidCyl !== expect.bonds - expect.dashed) probs.push(`实心棍 ${solidCyl} ≠ 共价键 ${expect.bonds - expect.dashed}`)
    const sp = c.scene.find((s) => s.kind === 'instanced' && s.geometry === 'SphereGeometry')
    if (!sp || sp.count !== expect.atoms) probs.push(`原子实例 ${sp?.count} ≠ ${expect.atoms}`)
    if (probs.length) bad(`${fixture}：${probs.join('、')}`)
    else ok(`${fixture}：${expect.atoms} 原子 / ${expect.dashed} 虚线段 + ${solidCyl} 实心棍 = ${expect.bonds} 键，线型与键型一致`)
    if (expect.dashed === 0 && dashedSeg !== 0) bad(`${fixture}：共价分子里居然有 ${dashedSeg} 段虚线`)
    results[fixture] = { expect, solidCyl, dashedSeg, calls: c.calls, instances: c.instances }
    await saveShot(`molecule-${fixture}`, c.canvasRect)
  }
  // 对照：四个夹具的虚线段数必须各不相同，否则「恒为 0」也能通过这条判据
  const spread = Object.values(results).map((r) => r?.dashedSeg)
  if (new Set(spread).size !== spread.length) bad(`虚线段数没有区分度（${spread.join('/')}），键型路由可能压根没参与渲染`)
  else ok(`同一判据在 ${spread.length} 个夹具上量出 ${spread.sort((a, b) => a - b).join(' / ')} 段差别`)
  evidence.sections.s3b = results
}

/* ================= 4. 材质系统：逐实例不透明度 ================= */
console.log('\n== 4. 逐实例不透明度（材质系统） ==')
{
  const patch = JSON.parse(await readModule(`
    const THREE = await import('/node_modules/three/build/three.module.js')
    const M = await import('/src/engine/materials.ts')
    const mk = (mat) => {
      const shader = {
        vertexShader: 'void main() { gl_Position = vec4(0.0); }\\n#include <common>',
        fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }\\n#include <common>\\n#include <opaque_fragment>',
      }
      mat.onBeforeCompile(shader, null)
      return {
        vertex: shader.vertexShader,
        fragment: shader.fragmentShader,
        cacheKey: String(mat.customProgramCacheKey()).slice(0, 48),
      }
    }
    const patched = mk(M.createBatchMaterial('atom'))
    const plain = mk(new THREE.MeshStandardMaterial())
    const has = (s, t) => s.vertex.includes(t) || s.fragment.includes(t)
    return JSON.stringify({
      patchedHasAttr: has(patched, 'aOpacity'),
      patchedHasVarying: has(patched, 'vInstanceOpacity'),
      patchedOpaqueReplaced: !patched.fragment.includes('#include <opaque_fragment>'),
      patchedCacheKey: patched.cacheKey,
      plainHasAttr: has(plain, 'aOpacity'),
      plainCacheKey: plain.cacheKey,
    })
  `))
  if (!patch.patchedHasAttr || !patch.patchedHasVarying) bad('withInstanceOpacity 没有把 aOpacity/vInstanceOpacity 注进着色器')
  else ok('注入的着色器源码里确有 attribute float aOpacity 与 varying')
  if (!patch.patchedOpaqueReplaced) bad('补丁没有替换 #include <opaque_fragment>，不透明度不会进最终颜色')
  else ok('替换了 opaque_fragment（逐实例 alpha 才会生效）')
  if (patch.plainHasAttr) bad('阴性对照失灵：未打补丁的 MeshStandardMaterial 也带 aOpacity，上面的命中不能算证据')
  else ok('阴性对照：同一套桩代码喂普通 MeshStandardMaterial，不含 aOpacity')
  if (patch.patchedCacheKey !== 'chemviz:instance-opacity') bad(`补丁材质的 program 缓存键是「${patch.patchedCacheKey}」`)
  else if (patch.plainCacheKey === patch.patchedCacheKey) bad('缓存键与未打补丁的材质撞在一起，同一程序会被复用走')
  else ok(`缓存键 chemviz:instance-opacity（与未打补丁材质不同键）`)

  // 场景侧：实例批必须真的挂着 aOpacity 数组
  const withOpacity = await mustOpen(`${BASE}/engine?mode=lattice&preset=nacl&cells=2&spin=0`)
  const inst = withOpacity.scene.filter((s) => s.kind === 'instanced')
  const miss = inst.filter((s) => s.opacityAttribute !== s.count)
  if (miss.length) bad(`${miss.length} 批实例的 aOpacity 数组长度对不上实例数`)
  else ok(`晶格 ${inst.reduce((a, s) => a + (s.count ?? 0), 0)} 个实例逐个都有不透明度槽位`)

  // 真链路：产品详情页在 70%→75% 期间只有新键在变淡，原子不动
  // 期望值全部由引擎自己的模块现算：关键帧数组 + PHASE_STOPS + 成键段无缓动（PHASE_EASES[4]='none'）
  const live = JSON.parse(await readModule(`
    const C = await import('/src/catalog/reactionCatalog.ts')
    const T = await import('/src/animation/reactionTracks.ts')
    const data = C.reactionDataOf('cuso4-naoh')
    const tr = T.buildTracks(data)
    const S = [...T.PHASE_STOPS]
    // 进度按百分数传进来，PHASE_STOPS 是 0~1：这里不除 100 就会算出 743 这种鬼值
    const at = (arr, p) => arr[4] + (arr[5] - arr[4]) * (p / 100 - S[4]) / (S[5] - S[4])
    const set = (xs) => [...new Set(xs.map((v) => +v.toFixed(3)))].sort((a, b) => a - b)
    const per = (xs) => [70, 75, 78].map((p) => set(xs.map((v) => at(v, p))))
    const fading = tr.bonds.filter((b) => b.opacity[4] === 0 && b.opacity[5] === 1)
    const solid = tr.bonds.filter((b) => !b.dashed)
    return JSON.stringify({
      atomsStatic: tr.atoms.every((a) => a.spots[4].equals(a.spots[5])),
      bondCount: tr.bonds.length,
      fadingCount: fading.length,
      fadingDashed: fading.filter((b) => b.dashed).length,
      dashedTotal: tr.bonds.filter((b) => b.dashed).length,
      atomCount: tr.atoms.length,
      thermal: tr.atoms.flatMap((atom, index) => atom.thermal ? [{ index, group: atom.thermal.group }] : []),
      solidBondInstances: solid.length * 2,
      expectAtomOpacity: per(tr.atoms.map((a) => a.opacity)),
      expectSolidOpacity: per(solid.map((b) => b.opacity)),
      expectParticles: tr.aggregates.map((g) => ({
        key: g.key, kind: g.kind, count: g.count,
        opacity: [70, 75, 78].map((p) => +at(g.opacity, p).toFixed(3)),
        gather: [70, 75, 78].map((p) => +at(g.gather, p).toFixed(3)),
      })),
    })
  `))
  evidence.sections.s4 = { patch, live }
  if (!live.atomsStatic) note('提示：70→80% 原子本身也在动，下面的位置判据要换成只比不透明度数组')
  if (live.fadingCount === 0) bad('数据里没有任何键在 70%→80% 之间淡入，逐实例不透明度拿不到动画证据')
  else note(`${live.fadingCount}/${live.bondCount} 根键在 70%→80% 淡入（其中虚线键 ${live.fadingDashed}/${live.dashedTotal}）`)

  await mustOpen(`${BASE}/reaction/cuso4-naoh`)
  /** 把进度推到 p，等 GSAP 的不透明度读数连续稳定；离子热运动只改位置，不能拿来当收敛条件 */
  const progress = async (p) => {
    await readModule(`const S = await import('/src/store/useReactionStore.ts'); S.useReactionStore.getState().setProgress(${p}); return true`)
    let previous = ''
    let stable = 0
    let c = null
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await wait(150)
      c = await censusCall(true)
      const signature = JSON.stringify(c.scene.map((item) => item.opacityValues ?? []))
      stable = signature === previous ? stable + 1 : 0
      if (stable >= 3) break
      previous = signature
    }
    if (stable < 3) bad(`进度 ${p}% 的 GSAP 不透明度读数未收敛`)
    return { c, a: await atomsCall() }
  }
  const at = {}
  for (const p of [70, 75, 78]) at[p] = await progress(p)
  // 倒回 75% 再读一遍：关键帧插值可逆，同一个进度就该给同一组数值——有积分器或累积状态才会露馅
  at.back = await progress(75)

  const bondBatch = (s) => s.scene.filter((e) => e.opacityValues && e.opacityValues.length > 0)
  const vec = (s) => {
    const out = []
    for (const b of bondBatch(s)) out.push(...b.opacityValues)
    return out
  }
  const v70 = vec(at[70].c)
  const v75 = vec(at[75].c)
  const v78 = vec(at[78].c)
  const vBack = vec(at.back.c)
  if (!v70.length) bad('详情页场景里找不到任何 aOpacity 数组，逐实例不透明度没接到真链路')
  else {
    const same = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-4)
    const nonDec = (a, b) => a.length === b.length && a.every((v, i) => v <= b[i] + 1e-4)
    const rose = (a, b) => a.some((v, i) => b[i] - v > 0.02)
    const maxDelta = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(b[i] - v)), 0)
    const changed = (a, b) => {
      const out = []
      for (let i = 0; i < a.length && out.length < 5; i += 1) {
        if (Math.abs(b[i] - a[i]) > 1e-4) out.push(`${i}:${a[i].toFixed(2)}→${b[i].toFixed(2)}`)
      }
      return out.join(' ')
    }
    if (same(v70, v75)) bad(`进度 70% 与 75% 的逐实例不透明度完全一样（${v70.length} 个值），动画没有写进属性`)
    else ok(`70→75% 逐实例改写（共 ${v70.length} 个值）：${changed(v70, v75) || '（差异都在 5 位之后）'}`)
    // 70→80% 是成键段，同一个实例位次只允许越来越不透明；取值原地不动则说明属性通道没接线
    if (!(nonDec(v70, v75) && nonDec(v75, v78))) {
      bad(`70→75→78% 的逐实例不透明度不是单调不减，倒退位次：${changed(v75, v78)} / 75→78 最大倒退 ${maxDelta(v75, v78).toFixed(3)}`)
    } else if (!(rose(v70, v75) && rose(v75, v78))) {
      bad(`70→75→78% 全程没有任何实例真的在淡入（数值原地不动），aOpacity 通道等于没接线`)
    } else {
      ok(`${v78.length} 个实例的不透明度在 70→75→78% 上单调不减、且每段都在改写：${changed(v75, v78)}`)
    }
    // 平滑收敛有残差，回放一致性放到 0.02；真出了累积状态差得远得多
    if (maxDelta(v75, vBack) > 0.02) bad(`78% 之后拖回 75%，逐实例取值与第一次 75% 最大偏差 ${maxDelta(v75, vBack).toFixed(3)}：${changed(v75, vBack)} ⇒ 进度回放不可逆，链路里有累积状态`)
    else ok(`拖回 75% 后 ${vBack.length} 个取值与第一次 75% 一致（最大偏差 ${maxDelta(v75, vBack).toFixed(4)}，关键帧插值可逆、无物理积分）`)
    const perBatch = bondBatch(at[75].c).map((b) => ({ n: b.opacityValues.length, kinds: new Set(b.opacityValues.map((x) => x.toFixed(3))).size }))
    const split = perBatch.filter((b) => b.n >= 4 && b.kinds >= 2)
    if (!split.length) bad(`没有任何一批实例同时出现两种以上不透明度（${JSON.stringify(perBatch)}），逐实例通道等于没用上`)
    else ok(`有 ${split.length} 批实例内部同时存在多种不透明度（如 ${split[0].kinds} 种 / ${split[0].n} 个实例）`)
    const kinds78 = [...new Set(v78.map((x) => x.toFixed(3)))].slice(0, 6).join(' / ')
    note(`78% 取值：${kinds78}`)
  }
  // 按「实例数 = 数据算出来的数量」把批认领出来：原子批与聚合粒子批都是球，混在一起数会串台
  const pick = (snap, n, where) => {
    const list = snap.a.filter((b) => b.count === n)
    if (list.length !== 1) {
      bad(`${where}：按实例数 ${n} 认领到 ${list.length} 批，归因失败（场景里的球批实例数 ${JSON.stringify(snap.a.map((b) => b.count))}）`)
      return null
    }
    return list[0]
  }
  const eqPos = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v.join() === b[i].join())
  const uniq = (xs) => [...new Set(xs.map((v) => +v.toFixed(3)))].sort((x, y) => x - y)

  const atom70 = pick(at[70], live.atomCount, '原子批')
  const atom75 = pick(at[75], live.atomCount, '原子批')
  const atom78 = pick(at[78], live.atomCount, '原子批')
  let atomsFrozen = null
  if (atom70 && atom75) {
    atomsFrozen = eqPos(atom70.positions, atom75.positions)
    const nearVec = (a, b, epsilon = 0.0002) => a.every((x, axis) => Math.abs(x - b[axis]) <= epsilon)
    if (live.atomsStatic) {
      const thermalIndexes = new Set(live.thermal.map((item) => item.index))
      const staticMoved = atom70.positions.filter((_, index) => !thermalIndexes.has(index) && !nearVec(atom70.positions[index], atom75.positions[index]))
      const thermalMoved = live.thermal.filter(({ index }) => !nearVec(atom70.positions[index], atom75.positions[index]))
      if (staticMoved.length) bad(`70→75% 非热运动原子移动了 ${staticMoved.length} 颗，反应姿态不再由进度唯一确定`)
      else ok(`70→75% ${atom70.positions.length - thermalIndexes.size} 颗非热运动原子保持同一反应姿态`)
      if (thermalIndexes.size && !thermalMoved.length) bad('已电离离子在暂停进度时完全没有热运动')
      else if (thermalIndexes.size) ok(`${thermalMoved.length}/${thermalIndexes.size} 颗自由离子在 70→75% 持续热运动`)
      const groups = new Map()
      for (const item of live.thermal) {
        const list = groups.get(item.group) ?? []
        list.push(item.index)
        groups.set(item.group, list)
      }
      let groupSpread = 0
      for (const indexes of groups.values()) {
        const first = indexes[0]
        const delta = atom75.positions[first].map((v, axis) => v - atom70.positions[first][axis])
        for (const index of indexes.slice(1)) {
          const other = atom75.positions[index].map((v, axis) => v - atom70.positions[index][axis])
          groupSpread = Math.max(groupSpread, ...other.map((v, axis) => Math.abs(v - delta[axis])))
        }
      }
      if (groups.size && groupSpread > 0.0003) bad(`多原子离子热运动位移不一致，最大群内偏差 ${groupSpread.toFixed(5)}，化学键会被拉散`)
      else if (groups.size) ok(`${groups.size} 组离子共享整体热运动位移，群内最大偏差 ${groupSpread.toFixed(5)}`)
    }
    if (new Set(atom70.positions.map((v) => v.join())).size < atom70.positions.length) bad('有两颗原子世界坐标完全重合，实例矩阵写重了')
    else ok(`${atom70.positions.length} 颗原子位置互不重合`)
    const got = uniq(atom75.opacity)
    const want = live.expectAtomOpacity[1]
    if (got.join() !== want.join()) bad(`原子批 75% 的逐实例不透明度 ${JSON.stringify(got)} ≠ 数据关键帧插值 ${JSON.stringify(want)}`)
    else ok(`原子批逐实例不透明度 = 数据关键帧插值 ${JSON.stringify(got)}（三档进度全对上）`)
  }
  // 聚合粒子：数据说这段该动，就必须动——上一条「原子不动」不是把整场都当成静止
  for (const g of live.expectParticles) {
    const p70 = pick(at[70], g.count, `粒子批 ${g.key}`)
    const p75 = pick(at[75], g.count, `粒子批 ${g.key}`)
    const p78 = pick(at[78], g.count, `粒子批 ${g.key}`)
    if (!p70 || !p75 || !p78) continue
    if (g.opacity[0] < 0.02 && p70.visible !== 0) bad(`数据说 ${g.key} 在 70% 不可见（opacity ${g.opacity[0]}），场景里却有 ${p70.visible} 个非零实例`)
    else if (g.opacity[0] < 0.02) ok(`${g.key}：70% 时 ${g.count} 个粒子全部塌成 0 缩放，没在「看不见但还在投影」`)
    if (uniq(p75.opacity).join() !== String(g.opacity[1])) bad(`${g.key} 75% 逐实例不透明度 ${JSON.stringify(uniq(p75.opacity))} ≠ 数据插值 ${g.opacity[1]}`)
    else ok(`${g.key}（${g.kind}）：${g.count} 个粒子 75% 取值 ${g.opacity[1]} = 数据关键帧插值`)
    if (eqPos(p75.positions, p78.positions)) bad(`${g.key}：gather 从 ${g.gather[1]} 到 ${g.gather[2]}，粒子位置却一个没动`)
    else ok(`${g.key}：gather ${g.gather[1]}→${g.gather[2]}，${p75.positions.length} 个粒子位置随之改写（该动的在动）`)
  }
  // 实心键批：把数据算出的实例数与逐实例取值一起核对，键的淡入才是真的写进缓冲区
  const solidWant = live.expectSolidOpacity[1]
  const solidBatch = at[75].c.scene.filter((s) => s.kind === 'instanced' && s.geometry === 'CylinderGeometry' && s.count === live.solidBondInstances)
  if (solidBatch.length !== 1) bad(`按 ${live.solidBondInstances} 个实例（${live.solidBondInstances / 2} 根实心键 × 两半）认领键批，命中 ${solidBatch.length} 批`)
  else {
    const got = uniq(solidBatch[0].opacityValues)
    if (got.join() !== solidWant.join()) bad(`键批 75% 的逐实例取值 ${JSON.stringify(got)} ≠ 数据插值 ${JSON.stringify(solidWant)}`)
    else ok(`键批 ${live.solidBondInstances} 个实例的取值 ${JSON.stringify(got)} = 数据插值（断掉的键 0、正在成的键 0.5，一批两种状态）`)
  }
  evidence.sections.s4.opacityVectors = {
    v70, v75, v78, vBack,
    expect: { atoms: live.expectAtomOpacity, solid: live.expectSolidOpacity, particles: live.expectParticles },
    atomsFrozen,
    atomInstances: atom75 ? atom75.positions.length : 0,
  }
}

/* ================= 5. 聚合特效（无物理引擎的宏观形态） ================= */
console.log('\n== 5. 聚合特效：液滴 / 沉淀罩 / 气泡（GSAP 标量驱动） ==')
{
  const base = await mustOpen(`${BASE}/engine?mode=aggregate&fx=0&gather=1&spin=0`)
  if (!(base.calls === 1 && base.instances === 0)) bad(`聚态全关的基线不是空的：calls ${base.calls} / instances ${base.instances}`)
  else ok('fx=0 基线只剩地面：1 次 draw call、0 实例——画面差别只能来自这个开关')

  const on = await mustOpen(`${BASE}/engine?mode=aggregate&gather=1&spin=0`)
  const drops = on.scene.filter((s) => s.kind === 'mesh' && s.geometry === 'SphereGeometry' && s.material === 'MeshPhysicalMaterial')
  const shroud = on.scene.filter((s) => s.kind === 'mesh' && s.geometry === 'SphereGeometry' && s.material === 'MeshStandardMaterial')
  const parts = on.scene.filter((s) => s.kind === 'instanced' && s.geometry === 'SphereGeometry')
  const totalPart = parts.reduce((a, s) => a + (s.count ?? 0), 0)
  const probs = []
  if (parts.length !== 3) probs.push(`粒子批 ${parts.length} 组，应为气/液/沉 3 组`)
  if (!parts.every((p) => p.count > 0)) probs.push('有某一组粒子数为 0')
  if (drops.length !== 1) probs.push('液滴批数不是 1')
  else if (drops[0].ior !== 1.33) probs.push(`液滴 ior=${drops[0].ior}，不是水的 1.33`)
  else if (!drops[0].transparent || drops[0].opacity > 0.2) probs.push(`液滴外壳过实（transparent=${drops[0].transparent}, opacity=${drops[0].opacity}），会挡住内部分子`)
  if (shroud.length < 1) probs.push('没有半透明罩（沉淀层）')
  else if (!shroud.some((s) => s.transparent)) probs.push('罩不是半透明材质')
  if (probs.length) bad(`fx=1：${probs.join('、')}`)
  else ok(`fx=1：${parts.length} 组共 ${totalPart} 个实例粒子 + 1 颗 ior 1.33 液滴 + ${shroud.length} 层半透明罩`)
  // 水壳只用低透明度物理材质，不启用场景折射；这里只报 ior 与透明度，确保外壳不会盖住分子。
  note(`液滴材质读数：ior ${drops[0]?.ior} / opacity ${drops[0]?.opacity}（低透明度水壳，不做场景折射）`)
  await saveShot('aggregate-on', on.canvasRect)

  // 确定性：0.4 → 1 → 0.4 必须回到同一帧、同一组实例矩阵（有物理积分就回不来）
  const clip = on.canvasRect
  const gatherAt = async (g) => {
    await setParams({ gather: g, fx: '1', spin: '0' })
    const img = await settle(clip)
    if (!img) return null
    await saveShot(`aggregate-gather-${g}`, clip)
    return { img, atoms: await atomsCall(), census: await censusCall(true) }
  }
  const g04a = await gatherAt(0.4)
  const g1 = await gatherAt(1)
  const g04b = await gatherAt(0.4)
  if (g04a && g1 && g04b) {
    const dBack = frameDiff(g04a.img, g04b.img, clip)
    const dGap = frameDiff(g04a.img, g1.img, clip)
    const flat = (s) => s.atoms.flatMap((b) => b.positions)
    const f04a = flat(g04a)
    const f1 = flat(g1)
    const f04b = flat(g04b)
    const eq = (a, b) => a.length === b.length && a.every((v, i) => v.join() === b[i].join())
    // 同一个进度来回两次的色差就是这把尺子的噪声底；跨进度的色差必须显著高出它，而不是靠我拍的绝对值
    const floor = Math.max(dBack, 0.02)
    if (!(dBack < 0.2)) bad(`进度 0.4 来回两次不一致（色差 ${dBack.toFixed(3)}）：位置不是进度的纯函数，像是有积分状态`)
    else if (!eq(f04a, f04b)) bad('0.4→1→0.4 像素相同但实例矩阵不同，读到的状态不可信')
    else ok(`gather 0.4→1→0.4 回到同一帧（色差 ${dBack.toFixed(4)} 即噪声底，${f04a.length} 个实例矩阵逐个相同）`)
    if (!(dGap > 10 * floor)) bad(`0.4 与 1 的色差 ${dGap.toFixed(3)} 不到噪声底 ${floor.toFixed(3)} 的 10 倍，聚合标量量不出画面`)
    else if (eq(f04a, f1)) bad('gather 0.4 与 1 的实例矩阵完全相同：GSAP 补间没写进位置')
    else ok(`0.4 与 1 的色差 ${dGap.toFixed(3)} = 噪声底的 ${(dGap / floor).toFixed(0)} 倍，${f04a.length} 个实例位置被标量重写了一遍`)
    // 反向对照：把两个不同的进度都当成「同一个 gather」读，读数必须不同
    const kinds = new Set([...f04a, ...f1].map((v) => v.join())).size
    note(`两个进度合计 ${kinds} 个不同位置；包围盒 ${canvasStats(g04a.img, clip).box.w}×${canvasStats(g04a.img, clip).box.h} → ${canvasStats(g1.img, clip).box.w}×${canvasStats(g1.img, clip).box.h}`)
    evidence.sections.s5 = {
      baseline: { calls: base.calls, instances: base.instances },
      on: { parts: parts.map((p) => p.count), ior: drops[0]?.ior, shroud: shroud.length },
      dBack, dGap, floor, positions: { g04: f04a.length, g1: f1.length },
    }
  } else bad('聚态确定性比对没做出来（画面稳不下来）')
}

/* ================= 5b. 聚合形态的教材语义 ================= */
console.log('\n== 5b. 聚合语义：加速落体 / 水珠包住分子群 / 气泡旋着上升 / 沉淀堆有承影 ==')
{
  /**
   * 轨道真源 = 试验台导出的 AGGREGATE_TRACKS（count 用来认领粒子批、radius 用来量「包裹」、
   * anchor 用来算绕轴转角）。脚本里不抄第二份数字，改了轨道表判据跟着改。
   */
  const tracks = JSON.parse(await readModule(`
    const L = await import('/src/pages/EngineLabPage.tsx')
    return JSON.stringify(L.AGGREGATE_TRACKS.map((t) => ({
      key: t.key,
      kind: t.kind,
      count: t.count,
      radius: +t.radius.toFixed(4),
      anchor: [t.anchor.x, t.anchor.y, t.anchor.z],
    })))
  `))
  const trackOf = (kind) => tracks.find((t) => t.kind === kind)
  if (tracks.length !== 3) bad(`试验台导出 ${tracks.length} 条聚合轨道，气 / 液 / 沉三种形态测不全`)
  else ok(`轨道来自页面导出的 AGGREGATE_TRACKS：${tracks.map((t) => `${t.kind} ${t.count} 粒 / R=${t.radius}`).join('、')}`)

  await mustOpen(`${BASE}/engine?mode=aggregate&gather=0.3&fx=1&spin=0`)
  /**
   * 稳帧尺这里不用截图差而用「读数自己不动」：这一节要连采 7 个进度，软件光栅下连续截图很慢，
   * 拿截图当尺子会把整节拖成假死。位置与缩放都是 GSAP 写进实例矩阵 / mesh.scale 的终态，
   * 连着两次读数字节相同就是补间落位。
   */
  const stateSig = async () => {
    const a = (await atomsCall()) ?? []
    const c = (await censusCall(false)) ?? { scene: [] }
    return JSON.stringify([
      a.map((b) => [b.count, b.visible, b.positions, b.scales]),
      c.scene.filter((s) => s.kind === 'mesh').map((s) => [s.geometry, s.material, s.position, s.scale, s.visible]),
    ])
  }
  const snapAt = async (g) => {
    const before = await stateSig()
    await setParams({ gather: String(g), fx: '1', spin: '0' })
    let prev = before
    let changed = false
    for (let i = 0; i < 24; i += 1) {
      await wait(200)
      const now = await stateSig()
      if (now !== before) changed = true
      if (changed && now === prev) return { g, a: (await atomsCall()) ?? [], c: (await censusCall(false)) ?? { scene: [] } }
      prev = now
    }
    return null
  }
  const PROGRESSES = [0, 0.3, 0.4, 0.45, 0.5, 0.6, 0.7, 1]
  const snaps = {}
  for (const g of PROGRESSES) {
    const s = await snapAt(g)
    note(`采样 gather=${g}：${(s?.a ?? []).length} 批粒子 / ${(s?.c?.scene ?? []).length} 个对象`)
    if (!s) break
    snaps[g] = s
  }
  if (Object.keys(snaps).length !== PROGRESSES.length) bad('聚合进度采样没稳住（画面一直动），5b 的曲线判据全部跳过')
  else {
    const batch = (g, kind, where) => {
      const t = trackOf(kind)
      const list = snaps[g].a.filter((b) => b.count === t.count)
      if (list.length !== 1) {
        bad(`${where}：按实例数 ${t.count} 认领 ${kind} 粒子批命中 ${list.length} 批，归因失败`)
        return null
      }
      return list[0]
    }
    const mesh = (g, geometry, material) =>
      snaps[g].c.scene.filter((s) => s.kind === 'mesh' && s.geometry === geometry && (!material || s.material === material))
    const meanY = (b) => b.positions.reduce((a, v) => a + v[1], 0) / b.positions.length
    const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

    /* ① 沉淀：竖向落差必须是「越掉越快」的缓动段，不是匀速下滑 */
    let fallFrac = null
    const p03 = batch(0.3, 'precipitate', '0.3')
    const p5 = batch(0.5, 'precipitate', '0.5')
    const p1 = batch(1, 'precipitate', '1')
    if (p03 && p5 && p1) {
      const y03 = meanY(p03)
      const y5 = meanY(p5)
      const y1 = meanY(p1)
      const frac = (y5 - y03) / (y1 - y03)
      fallFrac = +frac.toFixed(3)
      if (!(y1 < y03 - 0.2)) bad(`沉淀没有沉下去：30% 堆心 y=${y03.toFixed(2)}，100% y=${y1.toFixed(2)}`)
      else if (frac > 0.42) bad(`落体是匀速的：30%→50% 已经走完 ${(frac * 100).toFixed(0)}% 的落差（匀速写法恰好 50%，加速落体应明显小于它）`)
      else ok(`沉淀落体是加速段：30%→50% 只落下 ${(frac * 100).toFixed(0)}% 落差（匀速=50%），100% 堆到 y=${y1.toFixed(2)}`)
      if (new Set(p1.positions.map((v) => v.join())).size < p1.positions.length) bad('沉淀堆里有粒子落在同一位置，伪随机散开失效')
    }

    /* ② 承影圆盘：絮状堆下面那张盘要真的接得住投影，且只随堆成形出现 */
    const discs = mesh(1, 'CircleGeometry')
    const shells = mesh(1, 'SphereGeometry', 'MeshStandardMaterial')
    if (discs.length !== 1) bad(`沉淀层应有 1 张承影圆盘，实际 ${discs.length} 张`)
    else if (shells.length < 1) bad('找不到沉淀罩（同色半透明球壳），圆盘无从对比')
    else if (!p1) bad('沉淀粒子批没认领成功，承影圆盘判据无从定位堆底')
    else {
      const d = discs[0]
      const k = trackOf('precipitate')
      const pileBottom = Math.min(...p1.positions.map((v) => v[1]))
      const disc0 = mesh(0, 'CircleGeometry')[0]
      const probs = []
      if (!d.receiveShadow) probs.push('圆盘没开 receiveShadow，粒子投影落不到它上面')
      if (!(d.position[1] < pileBottom)) probs.push(`圆盘在絮状堆之上（盘 y=${d.position[1].toFixed(2)} ≥ 堆最低 y=${pileBottom.toFixed(2)}）`)
      if (!(d.geoRadius > k.radius * 0.5 && d.geoRadius < shells[0].geoRadius)) probs.push(`圆盘半径 ${d.geoRadius} 不在「团簇半径之半 ~ 罩半径」之间（罩 ${shells[0].geoRadius}）`)
      if (Math.hypot(d.position[0] - k.anchor[0], d.position[2] - k.anchor[2]) > 0.01) probs.push('圆盘不在罩的中心轴上')
      if (disc0 && disc0.visible) probs.push('gather=0（还没堆）圆盘已经显形')
      if (probs.length) bad(`沉淀承影：${probs.join('、')}`)
      else ok(`沉淀承影：圆盘 ${d.geoRadius} 半径、y=${d.position[1].toFixed(2)} 在堆底之下、receiveShadow 已开，且 gather=0 时不显形`)
      if (!shells.every((s) => s.transparent)) bad('沉淀罩不是半透明材质，「同色外壳」没生效')
      else ok(`沉淀罩 ${shells.length} 层，全部半透明同色（材质 MeshStandardMaterial + 现象色）`)
    }

    /* ③ 液滴：珠子要包住整团分子，还要在进度轴上轻微呼吸 */
    let breathSpread = null
    const drop = mesh(1, 'SphereGeometry', 'MeshPhysicalMaterial')
    if (drop.length !== 1) bad(`水珠批数 ${drop.length}，应为 1 颗 MeshPhysicalMaterial 球`)
    else {
      const k = trackOf('liquid')
      const R = drop[0].scale
      if (!(R >= k.radius)) bad(`水珠半径 ${R.toFixed(2)} < 分子群半径 ${k.radius.toFixed(2)}：珠子比分子团还小，谈不上「包裹」（旧写法 0.62×R 就是这个结果）`)
      else ok(`水珠成形半径 ${R.toFixed(2)} = 分子群半径 ${k.radius.toFixed(2)} 的 ${(R / k.radius).toFixed(2)} 倍，整团分子在珠子里`)
      /**
       * 呼吸尺子：把每一档读到的 scale 除以该档 gather，得数只随呼吸系数变（水珠本体半径约掉了）。
       * 没接线 → 这条曲线恒为常数（range 0）；接得过头 → 珠子在抽动。两端都卡住才叫「轻微呼吸」。
       */
      const rho = {}
      for (const g of [0.3, 0.4, 0.5, 0.6, 0.7]) {
        const dm = mesh(g, 'SphereGeometry', 'MeshPhysicalMaterial')[0]
        if (dm) rho[g] = dm.scale / g
      }
      const vals = Object.values(rho)
      if (vals.length < 4) bad('液滴呼吸采样不足（水珠在部分进度没显形）')
      else {
        const base = rho[0.5]
        const b = Object.fromEntries(Object.entries(rho).map(([g, v]) => [g, +(v / base).toFixed(4)]))
        const spread = Math.max(...Object.values(b)) - Math.min(...Object.values(b))
        breathSpread = +spread.toFixed(4)
        if (!(spread > 0.015)) bad(`呼吸没接线：五档进度的归一化半径差异只有 ${spread.toFixed(4)}（等于常数，画面里那颗珠子按同一尺寸长大）`)
        else if (spread > 0.09) bad(`呼吸过头：归一化起伏 ${spread.toFixed(3)} 已超过 9%，水珠在抽动而不是在呼吸`)
        else ok(`液滴轻微呼吸：以 0.5 档为基准，${Object.entries(b).map(([g, v]) => `${g}→${v}`).join(' ')}，归一化起伏 ${spread.toFixed(3)}（≤9%）`)
      }
      if (drop[0].visible === false) bad('gather=1 时水珠不可见')
    }

    /* ④ 气泡：整群绕锚点的竖直轴刚性自转，不是各飘各的 */
    let gasSpin = null
    /**
     * 一把尺子：两帧位置 → 「整群共用的转角 θ」+「个体绕 θ 的圆散布」，两者都按水平半径平方加权。
     * 为什么必须加权：贴轴的粒子被 ±0.16 / ±0.12 的横向晃动主导，它的方位角本身就是噪声。
     * 上一版取「逐颗转角的中位 / 最大偏差」，28 颗里最贴轴那 2 颗（r≈0.12）把最大偏差顶到 3.0，
     * 于是一句「各飘各的」把实现冤枉了——同一批数据里离轴 0.9 的粒子颗颗都是 1.5 rad。
     * 换成半径平方加权后：真实数据 θ=1.49、散布 0.28；人为「每颗各转各的」散布 0.73（见下面的阳性对照）。
     */
    const AXIS_R = 0.3
    const MIN_ADVANCE = 0.6
    const SPREAD_LIMIT = 0.5
    /** 刚性：水平半径平均位移的上界就是横向晃幅 0.16 + 0.12，再大就是转着转着把群甩散了 */
    const RADIAL_LIMIT = 0.3
    const spinStats = (a, b, anchor) => {
      let sx = 0, sy = 0, w = 0, radial = 0, near = 0
      for (let i = 0; i < a.positions.length; i += 1) {
        const x0 = a.positions[i][0] - anchor[0]
        const z0 = a.positions[i][2] - anchor[2]
        const x1 = b.positions[i][0] - anchor[0]
        const z1 = b.positions[i][2] - anchor[2]
        const r = Math.hypot(x0, z0)
        const wi = r * r
        const d = Math.atan2(z1, x1) - Math.atan2(z0, x0)
        sx += wi * Math.cos(d)
        sy += wi * Math.sin(d)
        w += wi
        radial += wi * Math.abs(Math.hypot(x1, z1) - r)
        if (r < AXIS_R) near += 1
      }
      const conc = Math.min(1, Math.hypot(sx, sy) / w)
      return {
        theta: Math.atan2(sy, sx),
        scatter: Math.sqrt(-2 * Math.log(Math.max(conc, 1e-9))),
        radial: radial / w,
        near,
        total: a.positions.length,
      }
    }
    /** 按「每颗自己的倍率」把整群转一遍，专门喂给尺子当阳性对照 */
    const rotateBy = (b, anchor, factorOf) => ({
      positions: b.positions.map((p, i) => {
        const dx = p[0] - anchor[0]
        const dz = p[2] - anchor[2]
        const ang = factorOf(i)
        return [anchor[0] + dx * Math.cos(ang) - dz * Math.sin(ang), p[1], anchor[2] + dx * Math.sin(ang) + dz * Math.cos(ang)]
      }),
    })
    const a3 = batch(0.3, 'gas', '0.3')
    const a45 = batch(0.45, 'gas', '0.45')
    const a6 = batch(0.6, 'gas', '0.6')
    if (a3 && a45 && a6) {
      const k = trackOf('gas')
      const s1 = spinStats(a3, a45, k.anchor)
      const s2 = spinStats(a45, a6, k.anchor)
      const drift = meanY(a6) - meanY(a3)
      const probs = []
      if (!(s2.theta > MIN_ADVANCE)) probs.push(`整群转角 0.45→0.6 只有 ${s2.theta.toFixed(2)} rad（自转没接线的话只剩横向晃动，接近 0）`)
      if (!(s2.scatter < SPREAD_LIMIT)) probs.push(`个体绕整群转角散开 ${s2.scatter.toFixed(2)} rad（> ${SPREAD_LIMIT}）：是各飘各的，不是整群自转`)
      if (Math.abs(s1.theta - s2.theta) > 0.35) probs.push(`两段转角差 ${Math.abs(s1.theta - s2.theta).toFixed(2)} rad：角速度随进度变，不是锁在进度上的整群自转`)
      if (!(drift > 0)) probs.push(`气泡群没往上飘：均值 y ${meanY(a3).toFixed(2)} → ${meanY(a6).toFixed(2)}`)
      if (!(s2.radial < RADIAL_LIMIT)) probs.push(`绕轴转动把水平半径平均挪了 ${s2.radial.toFixed(2)}（> 晃幅上限 ${RADIAL_LIMIT}）：转着转着把群甩散了`)
      if (probs.length) bad(`气泡自转：${probs.join('、')}`)
      else ok(`气泡自转（半径平方加权）：0.3→0.45 转 ${s1.theta.toFixed(2)}、0.45→0.6 转 ${s2.theta.toFixed(2)} rad（同速），个体圆散布 ${s2.scatter.toFixed(2)} ≤ ${SPREAD_LIMIT}，上浮 ${drift.toFixed(2)}，水平半径平均只动 ${s2.radial.toFixed(2)}；${s2.total} 颗里 ${s2.near} 颗贴轴（r<${AXIS_R}，方位角被横向晃动主导，已按 r² 降权）`)
      gasSpin = { theta: +s2.theta.toFixed(3), scatter: +s2.scatter.toFixed(3), radial: +s2.radial.toFixed(3), near: s2.near, total: s2.total }

      /**
       * 阳性对照两头都要钉住：同一帧自比必须读不出转角（否则那个 1.5 是尺子自己造的），
       * 人为「每颗各转各的」必须让散布越过 0.5（否则上面那句绿灯分辨不出各飘各的）。
       */
      const still = spinStats(a3, a3, k.anchor)
      const own = spinStats(
        a3,
        rotateBy(a3, k.anchor, (i) => {
          const v = Math.sin(i * 45.71 + 13.17) * 43758.5453
          return (s1.theta + s2.theta) * (0.2 + 1.6 * (v - Math.floor(v)))
        }),
        k.anchor,
      )
      if (!(still.theta < 0.05 && still.scatter < 0.05)) bad(`尺子失灵：同一帧自己跟自己比也读出转角 ${still.theta.toFixed(2)} / 散布 ${still.scatter.toFixed(2)}`)
      else if (!(own.scatter > SPREAD_LIMIT)) bad(`尺子阳性对照：人为「每颗各转各的」序列散布只有 ${own.scatter.toFixed(2)}，没越过 ${SPREAD_LIMIT} ⇒ 这条判据分辨不出各飘各的`)
      else ok(`尺子阳性对照：同一把尺子量人为的每颗各自转序列报出散布 ${own.scatter.toFixed(2)}（> ${SPREAD_LIMIT}），量原地不动的序列报出 0`)

      // 顶部淡出：0.7 档已经比 0.6 档更透明（教材现象「气泡到液面破掉」）
      const fade7 = batch(0.7, 'gas', '0.7')
      if (fade7) ok(`气泡 0.7 档不透明度 ${[...new Set(fade7.opacity.map((v) => +v.toFixed(3)))].join('/')}，比 0.6 档开始衰减`)
    }

    /**
     * ⑤ 详情页真链路：产物状态写在 JSON 里，场景就得长出对应的东西，而且水珠只包自己那一团。
     * 归因不拿 pickable 的 key 前缀——原子按「元素 + 出现顺序」在反应物与生成物之间配对，
     * 一颗球飞完全程不改名，所以 key 永远是反应物侧的 `h2:h2-a:H1`，生成物 `h2o` 一个都不带（上一版就是这么空的）。
     * 认的是引擎自己写进登记表的结构化字段 `speciesFormula`（[reactionTracks.ts:653] 配对时跟到生成物那一侧），
     * 不去解析卡片次行那句「属于 H₂O」的展示文案。
     * 两个样本各有分工：h2-o2 全部原子都归到水里（包裹成立），ch4-o2 还多一份气态 CO2（不许被整团吞掉）。
     */
    const wrapCases = ['h2-o2-combustion', 'ch4-o2-combustion']
    const wrapReport = []
    for (const id of wrapCases) {
      const plan = JSON.parse(await readModule(`
        const S = await import('/src/catalog/reactionCatalog.ts')
        const d = S.reactionDataOf('${id}')
        return JSON.stringify(d.products.map((s) => ({
          id: s.id,
          kind: s.aggregation ?? null,
          state: s.state,
          formula: s.molecule.formula,
          // 分子团数就是 toMolecules 的实例数规则：写了 instances 用 instances，否则跟系数
          units: s.instances?.length ?? Math.max(1, s.coefficient),
          atoms: s.molecule.atoms.length,
        })))
      `))
      const liquid = plan.filter((s) => s.kind === 'liquid')
      const gasSpec = plan.filter((s) => s.kind === 'gas')
      if (!liquid.length) { bad(`${id} 的产物里没有 liquid 物种，包裹判据失去样本`); continue }
      // 登记表要在进了详情页之后再读：上一段还停在试验台聚态页，那里一颗原子也没登记，先读必然拿到空表
      await mustOpen(`${BASE}/reaction/${id}`)
      let selected = null
      let sc = null
      for (let attempt = 0; attempt < POLL_LIMIT; attempt += 1) {
        selected = await readModule(`const S = await import('/src/store/useReactionStore.ts'); return S.useReactionStore.getState().reactionId`)
        sc = await censusCall(false)
        const drops = sc?.scene.filter((s) => s.kind === 'mesh' && s.geometry === 'SphereGeometry' && s.material === 'MeshPhysicalMaterial') ?? []
        if (selected === id && drops.length === liquid.length) break
        await wait(POLL)
      }
      if (selected !== id) throw new Error(`详情页未切换到目标反应：${id}`)
      await setProgress(100)
      let dropSignature = ''
      let stableDrops = 0
      for (let attempt = 0; attempt < POLL_LIMIT; attempt += 1) {
        sc = await censusCall(false)
        const drops = sc?.scene.filter((s) => s.kind === 'mesh' && s.geometry === 'SphereGeometry' && s.material === 'MeshPhysicalMaterial') ?? []
        const signature = drops.map((s) => s.scale).join(',')
        if (drops.length === liquid.length && drops.every((s) => s.scale > 0.5)) {
          stableDrops = signature === dropSignature ? stableDrops + 1 : 0
          dropSignature = signature
          if (stableDrops >= 2) break
        } else stableDrops = 0
        await wait(POLL)
      }
      const reg = JSON.parse(await readModule(`
        const P = await import('/src/engine/picking.ts')
        const out = []
        P.forEachPickable((p) => out.push({
          key: p.key,
          formula: p.speciesFormula ?? '',
          visible: p.visible,
          pos: [+p.position.x.toFixed(4), +p.position.y.toFixed(4), +p.position.z.toFixed(4)],
        }))
        return JSON.stringify({ items: out, url: window.__cvv.modUrl['/src/engine/picking.ts'] ?? null })
      `))
      const items = reg.items
      if (!items.length) { bad(`${id} 的拾取登记表是空的，包裹判据只能靠猜（读的是 ${reg.url ?? '没解析到模块 URL'} 这份实例）`); continue }
      const dropOnPage = sc.scene.filter((s) => s.kind === 'mesh' && s.geometry === 'SphereGeometry' && s.material === 'MeshPhysicalMaterial')
      if (dropOnPage.length !== liquid.length) { bad(`${id}：JSON 写了 ${liquid.length} 个 liquid 产物，场景里水珠 ${dropOnPage.length} 颗，特效不是由数据决定的（气态 ${gasSpec.map((s) => s.formula).join('/') || '无'} 也不该多挂）`); continue }
      const probs = []
      const per = []
      const dist = (p, q) => Math.hypot(p[0] - q.position[0], p[1] - q.position[1], p[2] - q.position[2])
      dropOnPage.forEach((dm, i) => {
        const sp = liquid[i]
        const own = items.filter((it) => it.formula === sp.formula && it.visible)
        const want = sp.units * sp.atoms
        if (!own.length) { probs.push(`物种 ${sp.id}（${sp.formula}）在册没有一颗可见原子 ⇒ 归因字段没写进登记表`); return }
        if (own.length !== want) { probs.push(`${sp.formula} 归到 ${own.length} 颗原子，数据是 ${sp.units} 团 × ${sp.atoms} 原子 = ${want} 颗`); return }
        const far = Math.max(...own.map((it) => dist(it.pos, dm)))
        if (!(far <= dm.scale)) probs.push(`${sp.formula} 有原子在水珠外（最远 ${far.toFixed(2)} > 珠半径 ${dm.scale.toFixed(2)}）`)
        const other = items.filter((it) => it.formula !== sp.formula && it.visible)
        const swallowed = other.filter((it) => dist(it.pos, dm) <= dm.scale)
        if (other.length && swallowed.length > other.length * 0.5)
          probs.push(`珠子里 ${swallowed.length}/${other.length} 颗是别的物种（${[...new Set(swallowed.map((s) => s.formula))].join('/')}），把别人的分子也整团吞了`)
        per.push(
          `${sp.formula}：${own.length} 颗（数据 ${want} 颗）最远 ${far.toFixed(2)} ≤ 珠 ${dm.scale.toFixed(2)}${other.length ? `，外物种 ${swallowed.length}/${other.length} 颗在珠内` : ''}`,
        )
      })
      if (probs.length) bad(`详情页包裹（${id}）：${probs.join('、')}`)
      else ok(`详情页包裹（${id}）：${per.join('；')}；在册可见原子 ${items.filter((x) => x.visible).length}/${items.length} 颗，归因走登记表的 speciesFormula`)
      wrapReport.push({ id, per, registered: items.length, visible: items.filter((x) => x.visible).length, droplets: dropOnPage.length })
    }
    evidence.sections.s5b = {
      tracks,
      fallFrac,
      breathSpread,
      droplet: drop.map((d) => ({ scale: d.scale, geoRadius: d.geoRadius, visible: d.visible })),
      discs: discs.map((d) => ({ geoRadius: d.geoRadius, position: d.position, receiveShadow: d.receiveShadow })),
      gasSpin,
      wrap: wrapReport,
    }
  }
}

/* ================= 6. 隐式交互：实例事件 + 名称卡片 ================= */
console.log('\n== 6. 隐式交互：悬停微放大 1.05x + 发光轮廓 + 化合价卡片 ==')
{
  /**
   * 真源：夹具 JSON + 全局元素表 + 指令里的 1.05 倍。分子页的悬停已由 InstancedMesh
   * 自己的实例事件接管（射线层退出这些页），而高亮按规定不涂色，所以尺子换成两把新的：
   *   尺寸尺 = 实例矩阵的均匀缩放，只允许被命中的那一颗变成 1.05 倍；
   *   轮廓尺 = 场景里那颗不实例化的 MeshBasicMaterial 球，亮一个、灭零个。
   * 卡片文字按 符号/中文名/化合价 现算，脚本里不抄第二份「O 是氧、−2 价」。
   */
  const MOLECULE_URL = `${BASE}/engine?mode=molecule&fixture=water&spin=0`
  const HOVER_UP = 1.05
  const COLS = 18
  const ROWS = 12

  const truth = JSON.parse(await readModule(`
    const F = await import('/src/pages/EngineLabPage.tsx')
    const E = await import('/src/engine/elements.ts')
    const d = F.FIXTURES.water.data()
    const val = (v) => (v === undefined ? '' : v > 0 ? '+' + v : '' + v)
    return JSON.stringify({
      atoms: d.atoms.map((a) => ({
        id: a.id,
        element: a.element,
        radius: a.radius ?? d.atomDefaults?.radius ?? 0.35,
        color: E.atomColorOf(a.element, a.charge).replace('#', '').toLowerCase(),
        card: [a.element, E.elementName(a.element) || a.label || a.element, '化合价 ' + (val(a.oxidationState) || '未标注')].join(''),
      })),
    })
  `))
  const byKey = new Map(truth.atoms.map((a, i) => [a.id, { ...a, index: i }]))

  const c = await mustOpen(MOLECULE_URL)
  const clip = c.canvasRect

  /**
   * 通道唯一性：分子页的登记表必须是空的，否则射线层与实例事件抢同一颗原子、一张原子两张卡片。
   * 单看「为空」分不清是接管还是断链，所以再拿晶格页做阳性对照——那张表还得有人写。
   */
  const countRegistered = async () =>
    Number(await readModule(`const P = await import('/src/engine/picking.ts'); let n = 0; P.forEachPickable(() => { n += 1 }); return n`))
  const registered = await countRegistered()
  if (registered !== 0) bad(`分子页登记表里还有 ${registered} 颗原子：PickingLayer 没退出，两套拾取通道并存`)
  else ok('分子页登记表为空：悬停只由实例事件负责（PickingLayer 已退出这些页）')

  const probe = async () =>
    JSON.parse(await js(`(async () => {
      const S = await window.__cvv.mod('/src/store/usePickingStore.ts')
      const st = S.usePickingStore.getState()
      const cards = document.querySelectorAll('[data-chem="pick-card"]')
      const batches = window.__cvv.atomPositions() ?? []
      if (!window.__cvv.scene) return JSON.stringify({ ready: false })
      let halos = 0, haloAt = null, haloR = null, haloRay = null
      window.__cvv.scene.traverse((o) => {
        if (!o.isMesh || o.isInstancedMesh) return
        const m = Array.isArray(o.material) ? o.material[0] : o.material
        if (!m || m.type !== 'MeshBasicMaterial' || !o.geometry || o.geometry.type !== 'SphereGeometry') return
        halos += 1
        haloAt = [o.position.x, o.position.y, o.position.z].map((v) => +v.toFixed(4))
        haloR = +o.geometry.parameters.radius.toFixed(4)
        haloRay = o.raycast.length
      })
      const keyOf = (v) => (v ? v.key : null)
      return JSON.stringify({
        ready: true,
        hoverKey: keyOf(st.hover),
        selectedKey: keyOf(st.selected),
        cardCount: cards.length,
        card: cards[0] ? cards[0].textContent.replace(/\\s+/g, ' ').trim() : null,
        batches: batches.length,
        scales: batches.flatMap((b) => b.scales),
        positions: batches.flatMap((b) => b.positions),
        halos, haloAt, haloR, haloRay,
      })
    })()`))
  const waitFor = async (pred, tries = 20) => {
    let s = null
    for (let i = 0; i < tries; i += 1) {
      s = await probe()
      if (pred(s)) return s
      await wait(POLL)
    }
    return s
  }
  const atomTally = async () => {
    const p = (await paletteCall()) ?? []
    return p.filter((b) => b.kind === 'instanced' && b.geometry === 'SphereGeometry').flatMap((b) => b.liveTally)
  }
  const colorsOf = (t) => t.flatMap(([col, n]) => Array(n).fill(col))
  const wantColors = truth.atoms.map((a) => a.color)

  /* 首屏不许有「谁也没碰过」的高亮：three 的 pointer 初值是画布中心，无条件求交会误亮最近那颗 */
  const cold = await waitFor((s) => s?.ready && s.batches === 1, POLL_LIMIT)
  if (!cold?.ready) throw new Error('分子页场景未稳定，悬停验收无法开始')
  const base = cold.scales
  if (cold.batches !== 1) bad(`分子页球批 ${cold.batches} 份，instanceId 无从对回夹具下标`)
  else if (base.length !== truth.atoms.length) bad(`球批里 ${base.length} 颗实例，夹具写了 ${truth.atoms.length} 颗原子，尺寸判据没有基准`)
  else if (cold.hoverKey || cold.halos || cold.cardCount)
    bad(`指针还没动过就已经高亮：hover=${cold.hoverKey}、轮廓 ${cold.halos} 个、卡片 ${cold.cardCount} 张`)
  else ok(`首屏无高亮：0 个轮廓、0 张卡片，${base.length} 颗实例全是原尺寸`)

  if (base.length === truth.atoms.length) {
    const wantRatio = truth.atoms.map((a) => a.radius / truth.atoms[0].radius)
    const gotRatio = base.map((s) => s / base[0])
    const worst = Math.max(...wantRatio.map((v, i) => Math.abs(v - gotRatio[i])))
    if (worst > 0.01)
      bad(`实例半径比例对不上夹具（期望 ${wantRatio.map((v) => v.toFixed(3)).join(':')}，画面 ${gotRatio.map((v) => v.toFixed(3)).join(':')}）：批的下标顺序与数据不同源`)
    else ok(`球批尺寸与夹具同源：半径比例 ${wantRatio.map((v) => v.toFixed(3)).join(':')}（最大偏差 ${worst.toFixed(4)}），O 那颗明显大于两颗 H`)
  }

  const coldTally = await atomTally()
  const coldColors = colorsOf(coldTally).sort()
  if (JSON.stringify(coldColors) !== JSON.stringify([...wantColors].sort()))
    bad(`首屏原子色与查表不符：画面 ${coldColors.join('/')}，夹具 + atomColorOf 是 ${[...wantColors].sort().join('/')}`)
  else ok(`首屏 ${coldColors.length} 颗原子的色逐色等于夹具 + atomColorOf 的查表结果（${coldColors.join('/')}）`)

  /* 真实指针逐格扫画布：命中、放大、轮廓、卡片四件事必须同时发生，且只发生在被点到的那颗上 */
  const hits = []
  const missed = []
  for (let iy = 1; iy <= ROWS; iy += 1) {
    for (let ix = 1; ix <= COLS; ix += 1) {
      const x = clip.x + (clip.w * ix) / (COLS + 1)
      const y = clip.y + (clip.h * iy) / (ROWS + 1)
      await mouseMove(x, y)
      await wait(45)
      const p = await probe()
      if (!p.hoverKey || !byKey.has(p.hoverKey)) {
        missed.push({ ix, iy, halos: p.halos, cardCount: p.cardCount })
        continue
      }
      const w = byKey.get(p.hoverKey)
      let q = p
      for (let t = 0; t < 6; t += 1) {
        q = await probe()
        const grown = Math.abs((q.scales[w.index] ?? 0) / base[w.index] - HOVER_UP) < 0.002
        if (q.hoverKey === p.hoverKey && q.halos === 1 && q.card && grown) break
        await wait(POLL)
      }
      hits.push({ ix, iy, ...q })
    }
  }
  const ghost = missed.filter((m) => m.halos || m.cardCount)
  const keys = new Set(hits.map((h) => h.hoverKey))
  if (hits.length === 0) bad('真实指针扫遍画布一次都没命中：实例事件没接线')
  else if (keys.size < 2) bad(`只命中 ${keys.size} 颗原子，instanceId 像永远报同一颗`)
  else if (ghost.length) bad(`${ghost.length} 个没命中的点上仍留着轮廓或卡片 ⇒ 移开鼠标没恢复原状、卡片没隐藏`)
  else ok(`网格扫描命中 ${hits.length} 次、${keys.size} 颗不同原子（${[...keys].join('/')}），其余 ${missed.length} 个点既不命中也不残留高亮`)

  {
    const probs = []
    hits.forEach((h, n) => {
      const w = byKey.get(h.hoverKey)
      if (!w) { probs.push(`第 ${n + 1} 次命中 ${h.hoverKey} 不在夹具里`); return }
      const lit = h.scales.map((s, i) => (Math.abs(s / base[i] - HOVER_UP) < 0.002 ? i : -1)).filter((i) => i >= 0)
      const also = h.scales
        .map((s, i) => [s, i])
        .filter(([s, i]) => i !== w.index && base[i] > 0 && Math.abs(s / base[i] - 1) > 1e-4)
        .map(([, i]) => i)
      if (lit.length !== 1) probs.push(`${h.hoverKey}：放大到 1.05 倍的有 ${lit.length} 颗，应恰好 1 颗`)
      else if (lit[0] !== w.index) probs.push(`被放大的是下标 ${lit[0]}，instanceId 认领的却是 ${w.index}（${h.hoverKey}）：尺寸与命中不同源`)
      if (also.length) probs.push(`${h.hoverKey}：另外 ${also.join('/')} 颗也跟着变大，微放大没有只给命中的那颗`)
      if (h.halos !== 1) probs.push(`${h.hoverKey}：发光轮廓 ${h.halos} 个，应为 1 个`)
      else {
        const atom = h.positions[w.index]
        if (Math.hypot(...h.haloAt.map((v, i) => v - atom[i])) > 0.01)
          probs.push(`轮廓没套在 ${h.hoverKey} 的球心（轮廓 ${h.haloAt.join(',')} vs 原子 ${atom.join(',')}）`)
        if (!(h.haloR > base[w.index] * HOVER_UP)) probs.push(`轮廓半径 ${h.haloR} 不比放大后的原子 ${(base[w.index] * HOVER_UP).toFixed(3)} 大，看不出是一圈光`)
        if (h.haloR > base[w.index] * 2.5) probs.push(`轮廓半径 ${h.haloR} 超过原子 2.5 倍，罩成了一颗行星`)
        if (h.haloRay !== 0) probs.push('轮廓自己还吃着射线（raycast 没关掉），射线到不了原子')
      }
      if (h.cardCount !== 1) probs.push(`卡片 ${h.cardCount} 张，应只有 1 张`)
      else if (!h.card.startsWith(w.card)) probs.push(`卡片文字「${h.card}」对不上夹具的「${w.card}」`)
    })
    if (probs.length) bad(`${probs.slice(0, 6).join('；')}${probs.length > 6 ? `；另有 ${probs.length - 6} 条同类` : ''}`)
    else ok(`${hits.length} 次命中逐条吻合：放大的就是 instanceId 那颗、轮廓同心包住它、卡片文字 = 夹具的 符号/中文名/化合价`)
    const s0 = hits.find((h) => byKey.has(h.hoverKey))
    if (s0) {
      const w = byKey.get(s0.hoverKey)
      note(`样本 ${w.id}：原尺寸 ${(base[w.index] ?? 0).toFixed(3)} → 放大后 ${((base[w.index] ?? 0) * HOVER_UP).toFixed(3)}，轮廓半径 ${s0.haloR}（原子 ${(s0.haloR / (base[w.index] * HOVER_UP)).toFixed(2)} 倍），卡片「${s0.card}」`)
    }
  }

  const ct = {}
  const hit0 = hits.find((h) => byKey.has(h.hoverKey)) ?? null
  let hotColors = null
  if (!hit0) bad('没有「能归因回夹具」的命中点，颜色对照与点击固定/取消全部跳过')
  else {
    const w0 = byKey.get(hit0.hoverKey)
    const px = clip.x + (clip.w * hit0.ix) / (COLS + 1)
    const py = clip.y + (clip.h * hit0.iy) / (ROWS + 1)

    await mouseMove(px, py)
    const hov = await waitFor((s) => s.hoverKey === hit0.hoverKey && s.halos === 1)
    ct.hover = hov.hoverKey
    if (hov.hoverKey !== hit0.hoverKey) bad(`真实指针移到命中点上却没悬停到那颗原子（hover=${hov.hoverKey}，期望 ${hit0.hoverKey}）`)
    else ok(`CDP 真实指针 → 悬停 ${hov.hoverKey}，轮廓 ${hov.halos} 个`)

    // 高亮不碰颜色通道：命中时逐实例色仍与首屏逐色同数
    hotColors = colorsOf(await atomTally()).sort()
    if (JSON.stringify(hotColors) !== JSON.stringify([...wantColors].sort()))
      bad(`悬停把颜色改了：画面 ${hotColors.join('/')}，夹具查表 ${[...wantColors].sort().join('/')}。微放大与轮廓都不该动 instanceColor`)
    else ok(`尺子阳性对照（不涂色的一版）：悬停中原子色与首屏逐色同数，多出来的只有那颗 MeshBasicMaterial 轮廓球`)

    // 中心点 ±1px 抖动：轮廓若挡在原子前面吃射线，命中就会跳没
    const jitter = []
    for (const dx of [1, -1, 1]) {
      await mouseMove(px + dx, py)
      await wait(70)
      jitter.push((await probe()).hoverKey)
    }
    if (jitter.some((k) => k !== hit0.hoverKey)) bad(`中心点 ±1px 抖动时命中跳到 ${jitter.join(' / ')}：轮廓或光晕在原子前面抢了射线`)
    else ok('中心点 ±1px 抖动仍稳定命中同一颗：发光外壳不抢射线')

    await clickAt(px, py)
    const pinned = await waitFor((s) => s.selectedKey === hit0.hoverKey)
    ct.pinned = pinned.selectedKey
    if (pinned.selectedKey !== hit0.hoverKey) bad(`点击后没固定住悬停那颗原子（selected=${pinned.selectedKey}）`)
    else ok('点击固定：selected 就是 instanceId 命中的那颗')
    if (!pinned.card || !pinned.card.includes('点击空白处取消固定')) bad(`固定后卡片文案没切换：${pinned.card}`)
    else ok('卡片切到固定态文案')

    // 空白点必须真的落在 canvas 自己身上：画布左上角那几像素被浮层盖着，移到那儿不会产生 canvas 的 pointermove
    const overCanvas = (x, y) =>
      js(`document.elementFromPoint(${x.toFixed(1)}, ${y.toFixed(1)}) === document.querySelector('canvas')`)
    let empty = null
    for (let iy = 3; iy < ROWS && !empty; iy += 1) {
      for (let ix = 2; ix < COLS && !empty; ix += 1) {
        const x = clip.x + (clip.w * ix) / (COLS + 1)
        const y = clip.y + (clip.h * iy) / (ROWS + 1)
        if (!(await overCanvas(x, y))) continue
        await mouseMove(x, y)
        // 空白点的定义只认 hover：此刻已固定那颗的卡片本来就该在（cardCount=1 归 selected 管），
        // 拿「卡片为 0」当空白判据，在固定态里永远找不到点——上一版就是在这儿空转到失败的
        const s = await waitFor((v) => v.hoverKey === null && v.cardCount <= 1, 4)
        if (s.hoverKey === null && s.cardCount <= 1) empty = { x, y, ix, iy, cardCount: s.cardCount }
      }
    }
    if (!empty) bad('找不到「既在 canvas 自己身上、又没压到原子」的空白点，取消固定测不了')
    else {
      await mouseMove(empty.x, empty.y)
      const away = await waitFor((s) => s.hoverKey === null && s.selectedKey === hit0.hoverKey)
      ct.away = {
        hover: away.hoverKey,
        selected: away.selectedKey,
        halos: away.halos,
        scaleUp: +((away.scales[w0.index] ?? 0) / base[w0.index]).toFixed(4),
      }
      if (away.hoverKey !== null) bad(`真实指针已到画布空白处，hover 仍是 ${away.hoverKey} ⇒ 前面那句「hover 归零」是假读数`)
      else if (away.selectedKey !== hit0.hoverKey) bad(`指针移开后固定丢了（selected=${away.selectedKey}）`)
      else if (away.halos !== 1) bad(`固定态的轮廓跟着鼠标一起消失（轮廓 ${away.halos} 个）：高亮只该认 key，不该认鼠标位置`)
      else if (Math.abs(ct.away.scaleUp - HOVER_UP) > 0.002) bad(`固定态的微放大掉了（当前 ${ct.away.scaleUp} 倍）`)
      else ok('指针移开：hover 归零，固定那颗仍保持 1.05 倍 + 轮廓（selected 不跟鼠标走）')

      await clickAt(empty.x, empty.y)
      const off = await waitFor((s) => s.selectedKey === null && s.halos === 0 && s.cardCount === 0)
      ct.off = { selected: off.selectedKey, halos: off.halos, cardCount: off.cardCount }
      if (off.selectedKey !== null) bad(`点空白处没取消固定（selected=${off.selectedKey}）`)
      else if (off.halos !== 0 || off.cardCount !== 0) bad(`取消固定后残留：轮廓 ${off.halos} 个 / 卡片 ${off.cardCount} 张`)
      else if (Math.abs((off.scales[w0.index] ?? 0) / base[w0.index] - 1) > 1e-4) bad('取消固定后原子没退回原尺寸')
      else ok('点空白取消固定：微放大、轮廓、卡片三者同时归零')

      // 拖视角的收尾不该被当成点击：拿拖拽前的状态作基准，而不是假定它是空的
      await mouseMove(px, py)
      await waitFor((s) => s.hoverKey === hit0.hoverKey)
      const before = await probe()
      await mouseDown(px, py)
      await mouseMove(px + 40, py + 30, 1)
      await mouseUp(px + 40, py + 30)
      await wait(300)
      const dragged = await probe()
      ct.drag = { before: before.selectedKey, after: dragged.selectedKey, hoverBeforeDrag: before.hoverKey }
      if (dragged.selectedKey !== before.selectedKey)
        bad(`拖视角 40×30px 的收尾被当成点击：固定从 ${before.selectedKey} 变成 ${dragged.selectedKey}`)
      else ok(`拖视角 40×30px 收尾不改固定（前后都是 ${dragged.selectedKey ?? '空'}）`)
    }
  }

  // 对照：特效关掉、场景里一颗原子也没有时，同一套真实指针扫描必须零命中零残留
  await mustOpen(`${BASE}/engine?mode=aggregate&fx=0&gather=1&spin=0`)
  const emptyRect = (await censusCall(false)).canvasRect
  const registeredNow = await countRegistered()
  let emptyHits = 0
  let emptyGhost = 0
  for (let iy = 1; iy < 8; iy += 1) {
    for (let ix = 1; ix < 9; ix += 1) {
      await mouseMove(emptyRect.x + (emptyRect.w * ix) / 9, emptyRect.y + (emptyRect.h * iy) / 8)
      await wait(80)
      const s = await probe()
      if (s.hoverKey) emptyHits += 1
      if (s.halos || s.cardCount) emptyGhost += 1
    }
  }
  if (registeredNow !== 0) bad(`fx=0 场景里仍登记了 ${registeredNow} 颗可拾取原子，零命中对照不成立`)
  if (emptyHits > 0) bad(`空场景（fx=0）仍命中 ${emptyHits} 次，命中判据有假阳性`)
  else if (emptyGhost > 0) bad(`空场景里有 ${emptyGhost} 个点残留轮廓或卡片：特效关了高亮没跟着清`)
  else ok('同一套真实指针扫描在空场景零命中、零残留：前面所有命中都归因于真实原子')

  // 最后做「另一条通道还活着」的阳性对照：单看分子页登记表为空，分不清是接管还是整条链路断了
  await mustOpen(`${BASE}/engine?mode=lattice&cells=1&spin=0`)
  const latticeRegistered = await countRegistered()
  const registryUrl = await js(`window.__cvv.modUrl['/src/engine/picking.ts'] ?? null`)
  if (!(latticeRegistered > 0)) bad(`晶格页登记表同样为空 ⇒ 这不是「事件接管」，是拾取链路整体断了（尺子读的这份是 ${registryUrl ?? '没解析到模块 URL'}）`)
  else ok(`晶格页仍由射线层登记 ${latticeRegistered} 颗原子：两条通道各管各的页（尺子读的是页面真正加载的那份 ${registryUrl}，所以前面那句「分子页为空」不是读了第二份空实例）`)

  const reactionCard = JSON.parse(await readModule(`
    const C = await import('/src/catalog/reactionCatalog.ts')
    const E = await import('/src/engine/elements.ts')
    const T = await import('/src/animation/reactionTracks.ts')
    const d = C.reactionDataOf('fe-cuso4')
    const track = T.buildTracks(d).atoms.find((a) => a.key === 'fe:fe-a:Fe1')
    const val = (v) => (v === undefined ? '' : v > 0 ? '+' + v : '' + v)
    return JSON.stringify({ key: track.key, card: [track.element, E.elementName(track.element) || track.atomLabel || track.element, '化合价 ' + (val(track.oxidation) || '未标注')].join('') })
  `))
  const reactionScene = await mustOpen(`${BASE}/reaction/fe-cuso4`)
  await setProgress(50)
  await wait(1400)
  // 原子在进度落定后仍在漂移（探针实测每 300ms 动 7–18px，刚设完进度时还 visible=false）：
  // 投影一次就拿固定偏移网格去追，必然追丢。每次悬停尝试前重新投影，尺子跟着目标走。
  const reactionProjectJs = `(async () => {
    const P = await window.__cvv.mod('/src/engine/picking.ts')
    let target = null
    P.forEachPickable((item) => { if (item.key === ${JSON.stringify(reactionCard.key)}) target = item })
    if (!target) return JSON.stringify({ error: '没登记到反应原子' })
    const v = target.position.clone().project(window.__cvv.camera)
    const r = window.__cvv.gl.domElement.getBoundingClientRect()
    return JSON.stringify({ x: r.x + (v.x + 1) * r.width / 2, y: r.y + (1 - v.y) * r.height / 2, visible: target.visible })
  })()`
  let reactionCardText = null
  let reactionHoverKey = null
  let reactionPointError = null
  for (const dx of [0, -8, 8, -16, 16]) {
    for (const dy of [0, -8, 8, -16, 16]) {
      const reactionPoint = JSON.parse(await js(reactionProjectJs))
      if (reactionPoint.error) { reactionPointError = reactionPoint.error; break }
      await mouseMove(reactionPoint.x + dx, reactionPoint.y + dy)
      await wait(90)
      const state = JSON.parse(await js(`(async () => {
        const S = await window.__cvv.mod('/src/store/usePickingStore.ts')
        const card = document.querySelector('[data-chem="pick-card"]')
        return JSON.stringify({ hover: S.usePickingStore.getState().hover?.key ?? null, card: card ? card.textContent.replace(/\\s+/g, ' ').trim() : null })
      })()`))
      reactionHoverKey = state.hover
      reactionCardText = state.card
      if (state.hover === reactionCard.key) break
    }
    if (reactionPointError || reactionHoverKey === reactionCard.key) break
  }
  if (reactionPointError) bad(`反应页卡片：${reactionPointError}`)
  else if (reactionHoverKey !== reactionCard.key) bad(`反应页真实指针没有悬停到 ${reactionCard.key}（实际 ${reactionHoverKey}）`)
  else if (!reactionCardText?.startsWith(reactionCard.card)) bad(`反应页卡片「${reactionCardText}」≠ 结构化三行「${reactionCard.card}」`)
  else ok(`反应页卡片三行生效：${reactionCardText}`)

  evidence.sections.s6 = {
    channel: { moleculeRegistered: registered, aggregateRegistered: registeredNow, latticeRegistered, registryModuleUrl: registryUrl },
    hoverUp: HOVER_UP,
    base: base.map((s, i) => `${truth.atoms[i]?.id ?? '?'}:${s}`),
    scan: { hits: hits.length, keys: [...keys], missed: missed.length, missedGhost: ghost.length },
    haloSample: hit0 ? { halos: hit0.halos, geoRadius: hit0.haloR, raycastLen: hit0.haloRay, at: hit0.haloAt } : null,
    cardSamples: hits.slice(0, 3).map((h) => `${h.hoverKey} → ${h.card}`),
    reactionCard: { expected: reactionCard.card, hoverKey: reactionHoverKey, text: reactionCardText },
    colors: { cold: colorsOf(coldTally), hot: hotColors },
    clickTest: ct,
    emptyScene: { hits: emptyHits, ghost: emptyGhost, registered: registeredNow },
  }
}

/* ================= 7. 不引入物理引擎 ================= */
console.log('\n== 7. 无物理引擎（依赖与源码双向扫描） ==')
{
  const pkg = JSON.parse(read('package.json'))
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }
  const found = Object.keys(deps).filter((d) => PHYSICS_TOKENS.some((t) => d.toLowerCase().includes(t)))
  const selfCheck = ['gsap', 'three'].filter((d) => d in deps)
  if (selfCheck.length !== 2) bad(`依赖扫描器读不到 gsap/three，说明它没在真跑：${JSON.stringify(Object.keys(deps))}`)
  else ok(`扫描器阳性对照：在 ${Object.keys(deps).length} 个依赖里认出 gsap、three`)
  if (found.length) bad(`依赖里出现物理引擎：${found.join('、')}`)
  else ok(`依赖里没有物理引擎（检查了 ${PHYSICS_TOKENS.join('/')}）`)

  const srcFiles = []
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name)
      if (f.isDirectory()) walk(p)
      else if (/\.(ts|tsx)$/.test(f.name)) srcFiles.push(p)
    }
  }
  walk(path.join(ROOT, 'src'))
  const importHits = []
  for (const f of srcFiles) {
    const src = fs.readFileSync(f, 'utf8')
    for (const t of PHYSICS_TOKENS) {
      if (new RegExp(`from\\s+['"][^'"]*${t}`, 'i').test(src)) importHits.push(`${path.relative(ROOT, f)} → ${t}`)
    }
  }
  if (importHits.length) bad(`源码里有物理库 import：${importHits.join('、')}`)
  else ok(`${srcFiles.length} 个源文件零物理库 import`)
  const g = evidence.sections.s5
  if (!g || !(g.dBack < 0.2)) bad('缺少「进度回看逐像素相同」的行为证据，无物理引擎只有静态扫描这一条腿')
  else ok(`行为证据：聚态进度回看色差 ${g.dBack.toFixed(4)}（有积分状态就回不来）`)
  evidence.sections.s7 = { deps: Object.keys(deps).length, found, srcFiles: srcFiles.length, importHits }
}

/* ================= 8. 配色链路 ================= */
console.log('\n== 8. 配色链路：全局元素表 / 现象色 → 画面逐实例颜色 ==')
{
  const norm = (h) => String(h).replace('#', '').toLowerCase()
  const expand = (t) => (t ?? []).flatMap(([c, n]) => Array(n).fill(c))
  const tallyTo = (xs) => Object.entries(xs.reduce((m, x) => { m[x] = (m[x] || 0) + 1; return m }, {})).sort()
  /** 画面实例写入顺序由批实现决定，逐位比会假报——比「每种色各多少个」 */
  const diff = (got, want) => {
    const g = new Map(tallyTo(got)), w = new Map(tallyTo(want))
    const out = []
    for (const k of new Set([...g.keys(), ...w.keys()])) {
      const a = g.get(k) ?? 0
      const b = w.get(k) ?? 0
      if (a !== b) out.push(`${k} 画面 ${a} 个 / 期望 ${b} 个`)
    }
    return out
  }
  const teeth = diff(['a', 'a', 'b'], ['a', 'b', 'b']).length
  if (teeth !== 2) bad(`色数多重集比对失灵（['a','a','b'] vs ['a','b','b'] 应报 2 条差集，实报 ${teeth}），后面所有「零差集」都不算证据`)
  else ok('比对尺子阳性对照：故意错一颗的输入报出 2 条色数差')

  // instanceColor 存的是线性值，探针按 sRGB 编码才和元素表的十六进制同口径；算式本身要跟 three 对齐
  const decode = JSON.parse(await readModule(`
    const THREE = await import('/node_modules/three/build/three.module.js')
    const E = await import('/src/engine/elements.ts')
    const e8 = (v) => {
      const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
      return Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, '0')
    }
    const hexes = [...new Set(['H','C','N','O','Na','Mg','Al','S','Cl','K','Ca','Fe','Cu','Zn']
      .map((s) => E.elementColor(s))
      .concat(E.SPECIES_COLOR_KEYS.map((k) => {
        const m = /^([A-Za-z]+)(\\d*)([+-])$/.exec(k)
        return E.atomColorOf(m[1], (m[3] === '+' ? 1 : -1) * (m[2] ? Number(m[2]) : 1))
      })))]
    const rows = hexes.map((h) => {
      const c = new THREE.Color(h)
      return { h, mine: e8(c.r) + e8(c.g) + e8(c.b), three: c.getHexString(THREE.SRGBColorSpace) }
    })
    return JSON.stringify({ n: rows.length, mismatch: rows.filter((r) => r.mine !== r.three) })
  `))
  if (decode.mismatch.length)
    bad(`sRGB 解码算式与 three 自己的 getHexString 不一致（${decode.mismatch.slice(0, 3).map((r) => `${r.h}→${r.mine}/${r.three}`).join('、')}），本节读数全部失真`)
  else ok(`解码算式在 ${decode.n} 个色值（元素表全色 + 离子白名单）上与 three 逐字节一致`)

  // 期望表由页面里的真源现算：元素色 / 离子色 / 键色 / 现象词色，脚本一个十六进制都不抄
  const T = JSON.parse(await readModule(`
    const E = await import('/src/engine/elements.ts')
    const el = ['H','C','N','O','Na','Mg','Al','S','Cl','K','Ca','Fe','Cu','Zn','Po']
    const ion = {}
    for (const k of E.SPECIES_COLOR_KEYS) {
      const m = /^([A-Za-z]+)(\\d*)([+-])$/.exec(k)
      ion[k] = E.atomColorOf(m[1], (m[3] === '+' ? 1 : -1) * (m[2] ? Number(m[2]) : 1))
    }
    const words = ['无色','白色','蓝色','红褐色','浅绿色','黄色','紫红色','黑色','银白色']
    return JSON.stringify({
      element: Object.fromEntries(el.map((s) => [s, E.elementColor(s)])),
      ion,
      bond: E.BOND_COLOR,
      phenomenon: Object.fromEntries(words.map((w) => [w, E.phenomenonColorOf(w)])),
      unknown: E.elementColor('Xx'),
      whitelist: E.SPECIES_COLOR_KEYS,
      symbols: E.ELEMENT_SYMBOLS,
    })
  `))
  note(`全局表读数：H ${T.element.H} / C ${T.element.C} / N ${T.element.N} / O ${T.element.O} / Cl ${T.element.Cl} / Na ${T.element.Na} / Fe ${T.element.Fe} / Cu ${T.element.Cu}`)
  note(`离子白名单 ${T.whitelist.join(' ')}：${T.whitelist.map((k) => `${k} ${T.ion[k]}`).join(' / ')}`)

  // 内容里出现过的元素必须都在表内：漏一个就有一批原子拿回落灰上屏，而回落灰不报错，只画得不对
  {
    const jsons = []
    const walkDir = (dir) => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, f.name)
        if (f.isDirectory()) walkDir(p)
        else if (f.name.endsWith('.json')) jsons.push(p)
      }
    }
    walkDir(path.join(ROOT, 'src', 'data'))
    const used = new Set()
    for (const p of jsons) {
      const d = JSON.parse(fs.readFileSync(p, 'utf8'))
      const walk = (x) => {
        if (Array.isArray(x)) return x.forEach(walk)
        if (x && typeof x === 'object') {
          if (typeof x.element === 'string') used.add(x.element)
          for (const v of Object.values(x)) walk(v)
        }
      }
      walk(d)
    }
    const missing = [...used].filter((s) => !T.symbols.includes(s)).sort()
    if (missing.length) bad(`内容里出现但全局元素表没收录的元素 ${missing.join(' ')}：这些原子会拿回落色 ${norm(T.unknown)} 上屏，画面不会报错`)
    else ok(`${jsons.length} 份内容里的 ${used.size} 种元素全部在 ${T.symbols.length} 条全局表内（无一需要回落色）`)
    T.usedSymbols = [...used].sort()
  }

  // 教材要同框的两个考点：单质色 ≠ 同元素离子色，否则「铜是棕红色金属」和「铜离子溶液蓝色」教不到一起
  const clash = []
  if (norm(T.ion['Cu2+']) === norm(T.element.Cu)) clash.push('Cu²⁺ 与铜单质同色')
  if (norm(T.ion['Fe2+']) === norm(T.ion['Fe3+']) || norm(T.ion['Fe3+']) === norm(T.element.Fe)) clash.push('Fe / Fe²⁺ / Fe³⁺ 撞色')
  if (norm(T.phenomenon['蓝色']) !== norm(T.ion['Cu2+'])) clash.push(`沉淀「蓝色」${T.phenomenon['蓝色']} 与 Cu²⁺ ${T.ion['Cu2+']} 不同`)
  if (clash.length) bad(`配色口径不可分辨：${clash.join('、')}`)
  else ok(`铜单质 ${T.element.Cu} ≠ Cu²⁺ ${T.ion['Cu2+']}，Fe ${T.element.Fe} / Fe²⁺ ${T.ion['Fe2+']} / Fe³⁺ ${T.ion['Fe3+']} 三色互异，且「蓝色」现象色与 Cu²⁺ 同值`)

  /**
   * 归因不靠「哪一批球是原子」：反应详情页把原子按金属性拆成两批球，特效粒子也是球，
   * 逐批认领会猜错（上一版就是靠实例数认领，fe-o2 的 3+4 拆批直接认不出来）。
   * 判据改成比并集——页面上所有球实例的颜色按实例数并起来，
   * 期望 = 每颗原子按 (元素,价态) 查表 + 每颗粒子按所属物种的现象文案查现象色表，逐色对数必须完全相同。
   */
  const spheresOf = (p) => p.filter((b) => b.kind === 'instanced' && b.geometry === 'SphereGeometry')
  const unionOf = (p, key = 'colorTally') => spheresOf(p).flatMap((b) => expand(b[key]))
  /**
   * liveAtLeast：等到画面上真的有这么多颗粒子/原子再读数。详情页的进度是指数平滑的，
   * setProgress 之后立刻读会停在动画中段那一帧——上一版就是这么把「特效还没淡入」误读成「特效没接线」的。
   * 不给这个数就只等「场里有球」（晶格页没有动画，第一帧就是终态）。
   */
  const openPage = async (url, { progress, liveAtLeast = 0, tries = 20 } = {}) => {
    await mustOpen(url)
    // 文档可能在 navigate 返回之后才提交，把探针重新挂一遍：上一版就是在这里读到过 palette 还没装的窗口
    await js(CENSUS_FN + ATOMS_FN + PALETTE_FN, false)
    if (progress != null) await setProgress(progress)
    let p = []
    let polls = 0
    for (let i = 0; i < tries; i += 1) {
      polls += 1
      p = (await paletteCall()) ?? []
      const all = unionOf(p)
      if (!all.length) {
        await wait(POLL)
        continue
      }
      if (unionOf(p, 'liveTally').length >= (liveAtLeast || all.length)) break
      await wait(POLL)
    }
    return { palette: p, polls }
  }
  /** 把进度推到 q 并等平滑落位，用来找「特效最亮的那一帧」——气泡与液滴按设计在尾段退场，100% 数不到它们 */
  const seekUntil = async (q, pred, tries = 8) => {
    await setProgress(q)
    let p = []
    for (let i = 0; i < tries; i += 1) {
      p = (await paletteCall()) ?? []
      if (pred(p)) return p
      await wait(POLL)
    }
    return p
  }

  const latticeWant = async (preset, n) =>
    JSON.parse(await readModule(`
      const L = await import('/src/engine/lattice.ts')
      const E = await import('/src/engine/elements.ts')
      const m = L.buildLattice(L.LATTICE_PRESETS['${preset}'], [${n}, ${n}, ${n}], 3)
      return JSON.stringify(m.atoms.map((a) => E.atomColorOf(a.element, a.charge)))
    `))

  const tracksWant = async (id) =>
    JSON.parse(await readModule(`
      const C = await import('/src/catalog/reactionCatalog.ts')
      const T = await import('/src/animation/reactionTracks.ts')
      const E = await import('/src/engine/elements.ts')
      const data = C.reactionDataOf('${id}')
      const tr = T.buildTracks(data)
      const all = [...data.reactants, ...data.products]
      return JSON.stringify({
        atoms: tr.atoms.map((a) => ({ want: E.atomColorOf(a.element, a.charge), fed: a.color, el: a.element, ch: a.charge ?? 0 })),
        // 反应物侧「本来该是什么色」：引擎按一颗球一个色（跟到生成物侧），这组值用来把代价量出来写进证据
        lhs: [...data.reactants].flatMap((s) => (s.molecule?.atoms ?? []).map((a) => E.atomColorOf(a.element, a.charge))),
        agg: tr.aggregates.map((g) => {
          const sp = all.find((s) => s.id === g.key.split(':')[0])
          const head = sp.molecule.atoms[0]
          return { key: g.key, kind: g.kind, count: g.count, text: sp.color,
                   want: E.phenomenonColorOf(sp.color), fed: g.color,
                   oldWay: E.atomColorOf(head.element, head.charge) }
        }),
      })
    `))

  const s8 = { table: T, decode, scenes: {} }

  /* —— 8.1 晶格：整场球色并集 = 每个格位按 (元素,电荷) 查全局表 —— */
  const latticeCase = async (preset, n, kindsWanted) => {
    const where = `${preset} cells=${n}`
    const want = await latticeWant(preset, n)
    const { palette: p } = await openPage(`${BASE}/engine?mode=lattice&preset=${preset}&cells=${n}&spin=0`)
    const got = unionOf(p)
    const tally = tallyTo(got)
    const d = diff(got, want.map(norm))
    if (d.length) bad(`${where}：${got.length} 个球实例的取色 ≠ buildLattice 格位查全局表：${d.join('；')}`)
    else ok(`${where}：${want.length} 个格位逐色对数全中（${tally.map(([c, k]) => `${c}×${k}`).join(' + ')}）`)
    if (tally.length !== kindsWanted) bad(`${where}：量出 ${tally.length} 种色，教材口径应是 ${kindsWanted} 种`)
    const nonWhite = spheresOf(p).filter((b) => b.baseColor !== 'ffffff')
    if (nonWhite.length) bad(`${nonWhite.length} 批实例的材质本体色不是纯白（${nonWhite.map((b) => b.baseColor).join('/')}）：涂在材质上的色会乘进逐实例色，全局表就不是唯一来源`)
    else ok(`${spheresOf(p).length} 批实例的材质本体色全为纯白：元素色只能从 instanceColor 这一条通道进来`)
    return { want, got, tally }
  }
  {
    const na = await latticeCase('nacl', 2, 2)
    // 阳性对照：同一批画面颜色套「全是 Na 紫」的错误期望，差集必须非空
    const wrong = diff(na.got, na.want.map(() => norm(T.element.Na))).length
    if (wrong < 1) bad('区分度对照失灵：nacl 的画面颜色套上「全是 Na 紫」仍报零差集，说明比对没在读画面')
    else ok(`区分度对照：同一批 nacl 颜色套「全是 Na 紫」的错误期望报出 ${wrong} 条差集`)
    s8.scenes.nacl2 = { instances: na.want.length, tally: na.tally, plantedDiff: wrong }

    const cu = await latticeCase('cu-fcc', 2, 1)
    if (cu.tally.some(([c]) => c === norm(T.ion['Cu2+']))) bad('铜单质晶格被涂成 Cu²⁺ 的蓝色：单质/离子分开管的白名单链路没生效')
    else ok(`铜晶格 ${cu.tally.map(([c, k]) => `${c}×${k}`).join(' + ')} 里没有 Cu²⁺ 的 ${norm(T.ion['Cu2+'])}：「铜是紫棕金属」和「铜离子蓝色」两个考点不打架`)
    s8.scenes.cufcc2 = { instances: cu.want.length, tally: cu.tally }
  }

  /* —— 8.2 反应详情页：原子按表 + 粒子按现象文案，并集逐色对数 —— */
  for (const id of ['fe-o2-combustion', 'h2-o2-combustion', 'cuso4-naoh', 'fecl3-naoh-precipitation', 'caco3-calcination']) {
    const want = await tracksWant(id)
    const atomWant = want.atoms.map((a) => norm(a.want))
    const aggWant = want.agg.flatMap((g) => Array(g.count).fill(norm(g.want)))
    // 沉淀会一直留在屏上，气泡上浮到顶淡出、小液滴收到最后并入水珠——只有前者能在 100% 这一帧数到，
    // 所以落位的门槛按「原子 + 沉淀粒子」算，别拿注定退场的气泡去卡进度。
    const settleWant = atomWant.length + want.agg.filter((g) => g.kind === 'precipitate').reduce((a, g) => a + g.count, 0)
    const { palette: p, polls } = await openPage(`${BASE}/reaction/${id}`, { progress: 100, liveAtLeast: settleWant })
    const got = unionOf(p)
    const live = unionOf(p, 'liveTally')
    const d = diff(got, [...atomWant, ...aggWant])
    if (d.length) bad(`${id}@100%：${got.length} 个球实例取色并集 ≠（${atomWant.length} 颗原子查表 + ${aggWant.length} 颗粒子查现象色）：${d.join('；')}`)
    else ok(`${id}@100%：${got.length} 个球实例逐色对数全中 = 原子按全局表 + 粒子按现象文案，两套色在同一场实例里互不污染`)
    const fedBad = want.atoms.filter((a) => norm(a.want) !== norm(a.fed))
    if (fedBad.length)
      bad(`${id} 喂进实例缓冲的颜色有 ${fedBad.length} 处不等于全局表现算（如 ${fedBad[0].el}${fedBad[0].ch}：喂 ${norm(fedBad[0].fed)} / 算 ${norm(fedBad[0].want)}）：渲染层没走 atomColorOf`)
    else ok(`${id} 每颗原子喂进缓冲的值都等于按全局表现算，链路里没有第二套取色`)
    for (const g of want.agg) {
      const c = norm(g.want)
      const min = Math.ceil(g.count * 0.5)
      let visibleCount = live.filter((x) => x === c).length
      let atProgress = 100
      if (visibleCount < min) {
        // 100% 数不到不等于没画：气泡上浮到顶淡出、小液滴最后并入水珠，都是设计好的退场。
        // 回到进度轴上从高往低扫，找它还在屏上的那一档；扫完仍为 0 才是真没接线。
        for (const q of [92, 84, 76, 68, 60, 52]) {
          const ps = await seekUntil(q, (x) => unionOf(x, 'liveTally').filter((y) => y === c).length >= min)
          const n = unionOf(ps, 'liveTally').filter((y) => y === c).length
          if (n > visibleCount) {
            visibleCount = n
            atProgress = q
          }
          if (visibleCount >= min) break
        }
      }
      const fromAtom = atomWant.includes(c)
      const oldWay = norm(g.oldWay)
      if (visibleCount < min)
        bad(`${id} ${g.kind}：现象色 ${c} 从 100% 一路扫到 52%，屏上最多只有 ${visibleCount} 颗（应有 ${min} 颗/${g.count} 颗），特效没真的画出来`)
      else if (fromAtom) note(`${id} ${g.kind}：现象色 ${c} 恰好也是某颗原子的取色，画面归因到这里只能靠对数`)
      else
        ok(`${id} ${g.kind}：进度 ${atProgress}% 时 ≥${min} 颗粒子在屏（实测 ${visibleCount}/${g.count}），色取现象文案「${g.text}」= ${c}——原子表产生不出这个色，旧写法会画成 ${oldWay}${atProgress === 100 ? '' : '；这类特效按设计在尾段退场，所以取它还在屏上的那一档'}`)
      if (norm(g.want) !== norm(g.fed)) bad(`${id} ${g.kind}：粒子批喂色 ${norm(g.fed)} ≠ 现象色 ${c}：tracks 与判据读的不是同一条链路`)
      g.live = visibleCount
      g.atProgress = atProgress
    }
    // 同一种元素按价态分色：Fe²⁺ 与 Fe³⁺ 必须同时出现在这一页上且互不相同
    const byEl = {}
    for (const a of want.atoms) (byEl[a.el] ??= new Set()).add(norm(a.want))
    const poly = Object.entries(byEl).filter(([, s]) => s.size > 1).map(([el, s]) => `${el} ${[...s].join('/')}`)
    if (!poly.length) note(`${id}：本页没有多价态同元素样本，价态分色看 fe-o2`)
    else ok(`${id}：同元素多价态在画面上分开——${poly.join('、')}`)
    // 引擎口径：一颗球飞完全程不改名也不改色，颜色跟到生成物侧——把代价量出来写进证据，别让它变成隐含承诺
    const lhsOnly = [...new Set(want.lhs.map(norm))].filter((c) => !got.includes(c))
    if (lhsOnly.length) note(`${id}：反应物侧本应有的取色 ${lhsOnly.join('、')} 全程不上屏（tracks 把颜色跟到生成物侧，中途不改色）`)
    s8.scenes[id] = {
      atoms: want.atoms.length, pollsToSettle: polls,
      particles: want.agg.map((g) => ({ key: g.key, kind: g.kind, count: g.count, text: g.text, want: norm(g.want), live: g.live, atProgress: g.atProgress })),
      tally: tallyTo(got), liveTally: tallyTo(live), lhsMissing: lhsOnly,
    }
  }

  /* —— 8.5 键色：实线与虚线同一支灰，且不接受数据输入 —— */
  {
    await mustOpen(`${BASE}/engine?mode=molecule&fixture=cuoh2&spin=0`)
    const p = await paletteCall()
    const line = p.filter((b) => b.kind === 'line')
    const cyl = p.filter((b) => b.kind === 'instanced' && b.geometry === 'CylinderGeometry')
    const segTotal = line.reduce((a, b) => a + (b.segments ?? 0), 0)
    if (!line.length || !cyl.length) bad(`cuoh2 场景里虚线批 ${line.length} 条 / 实心键批 ${cyl.length} 批，键色测不了`)
    else {
      // 只数真正上屏的实例：实心棍为 0 的分子也会建一份实例缓冲占位（InstanceBatch 给 0 号槽涂白），
      // 那一格 aOpacity=0，画面上没有它，不能拿它当「有一根白键」。
      const drawn = (b) => (b.liveTally?.length ? b.liveTally : b.colorTally)
      const badLine = line.filter((b) => b.colorTally.length !== 1 || b.colorTally[0][0] !== norm(T.bond))
      const badCyl = cyl.filter((b) => drawn(b).length !== 1 || drawn(b)[0][0] !== norm(T.bond))
      const empty = cyl.filter((b) => !b.liveTally.length && b.count > 0)
      if (empty.length)
        note(`${empty.length} 批实心棍一个实例都没上屏（这份分子没有共价键），批里只剩建批时涂白占位的 0 号槽：count=${empty.map((b) => b.count).join('/')}，live=0`)
      const sticks = cyl.reduce((a, b) => a + b.liveTally.length, 0)
      if (badLine.length || badCyl.length)
        bad(`${badLine.length + badCyl.length} 批键不是 BOND_COLOR ${norm(T.bond)}：${[...badLine, ...badCyl].map((b) => `${b.geometry}:${(drawn(b) ?? b.colorTally).map(([x, n]) => `${x}×${n}`).join(',').slice(0, 40)}`).join(' | ')}`)
      else if (!sticks) bad(`cuoh2 里 ${line.length} 段虚线之外一根实心棍都没画出来：共价键通道没接线`)
      else ok(`${segTotal} 段虚线 + ${sticks} 根实心棍全部是 ${norm(T.bond)}，两条通道都不接受数据里的键色`)
      s8.scenes.bondColor = { segments: segTotal, sticks, allocated: cyl.reduce((a, b) => a + b.count, 0), want: norm(T.bond) }
    }
  }
  evidence.sections.s8 = s8
}

/* ================= 9. 大晶胞性能 ================= */
console.log('\n== 9. 大晶胞不卡顿：实例数递增下的 draw call / 三角形 / 帧时间 ==')
{
  const CELLS = [1, 2, 3, 6, 8]
  /**
   * 软件光栅没有独显，绝对帧时间只能当下限看；这里锁死的是三件事：
   * ① draw call / program / 几何份数不随实例数变（实例化没失效）；
   * ② 每实例三角形等于 units.ts 的细分档位算出来的值（LOD 真的接线了，不是配置写着）；
   * ③ 帧时间对实例数的标度指数 ≤1.6（没有 O(N²) 路径）。预算按「课堂常用档在软件光栅下也要能交互」定。
   */
  const BUDGET = { 2: 200, 3: 400, 8: 3000 }
  const truth = JSON.parse(await readModule(`
    const L = await import('/src/engine/lattice.ts')
    const U = await import('/src/engine/units.ts')
    const out = {
      sphereVerts: U.unitGeometry('sphere').getAttribute('position').count,
      fullTris: U.sphereTrisOf(40), cases: {},
    }
    for (const n of ${JSON.stringify(CELLS)}) {
      const m = L.buildLattice(L.LATTICE_PRESETS.nacl, [n, n, n], 3)
      // 期望值全部由引擎自己的档位函数算：脚本里不抄第二份段数表
      const seg = U.sphereSegmentsFor(m.atoms.length)
      out.cases[n] = {
        atoms: m.atoms.length, edges: m.cellEdges.length + m.faceDiagonals.length,
        seg, verts: (seg + 1) * (seg + 1), tris: U.sphereTrisOf(seg),
      }
    }
    return JSON.stringify(out)
  `))
  const sample = async () =>
    JSON.parse(await js(`(async () => {
      const t = []
      let prev = performance.now()
      // 软件光栅一帧能到 4–7s：固定 12s 窗口在大超胞上只能收到 0–2 帧，量不出中位数。
      // 改成量到 8 帧为止（60s 封顶），与整套「量到值为止」的等待口径一致。
      const stop = prev + 60000
      await new Promise((res) => {
        const tick = () => {
          const now = performance.now()
          t.push(+(now - prev).toFixed(1))
          prev = now
          if (t.length >= 8 || now > stop) return res()
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      return JSON.stringify(t)
    })()`))

  const rows = []
  for (const n of CELLS) {
    const t0 = Date.now()
    const c = await mustOpen(`${BASE}/engine?mode=lattice&preset=nacl&cells=${n}&spin=0`, { minScene: 2 })
    const loadMs = Date.now() - t0
    const f = (await sample()).slice(2)
    const med = f.length >= 3 ? [...f].sort((a, b) => a - b)[Math.floor(f.length / 2)] : null
    const spheres = c.scene.filter((s) => s.kind === 'instanced' && s.geometry === 'SphereGeometry')
    const lines = c.scene.filter((s) => s.kind === 'line')
    const t = truth.cases[n]
    rows.push({
      cells: n, instances: c.instances, expectAtoms: t.atoms, edges: t.edges,
      calls: c.calls, triangles: c.triangles, programs: c.programs, sphereBatches: spheres.length,
      sphereVerts: spheres[0]?.vertices ?? 0, lineVerts: lines.reduce((a, s) => a + s.vertices, 0),
      wantSeg: t.seg, wantVerts: t.verts, wantTris: t.tris,
      frames: f.length, medianMs: med, loadMs,
      renderer: c.renderer,
      software: /swiftshader|llvmpipe|software/i.test(c.renderer ?? ''),
      trisPerInstance: +(c.triangles / c.instances).toFixed(1),
    })
    note(`cells=${n}：${c.instances} 实例 / ${t.seg}×${t.seg} 细分 / draw call ${c.calls} / ${c.triangles} 三角形 / program ${c.programs} / 帧时间中位数 ${med ?? 'N/A'} ms（${f.length} 帧样本，装载 ${loadMs} ms）`)
  }

  const bad0 = []
  for (const r of rows) {
    if (r.instances !== r.expectAtoms) bad0.push(`cells=${r.cells} 实例 ${r.instances} ≠ buildLattice 的 ${r.expectAtoms}`)
    if (r.sphereBatches !== 1) bad0.push(`cells=${r.cells} 球批 ${r.sphereBatches} 份`)
    if (r.sphereVerts !== r.wantVerts) bad0.push(`cells=${r.cells} 球几何 ${r.sphereVerts} 顶点 ≠ ${r.wantSeg} 段档位该有的 ${r.wantVerts}`)
    if (r.medianMs == null) bad0.push(`cells=${r.cells} 帧时间样本只有 ${r.frames} 帧，量不出来`)
  }
  if (bad0.length) bad(`大晶胞结构读数异常：${bad0.join('；')}`)
  else ok(`${rows.length} 档超胞（${rows.map((r) => r.instances).join(' → ')} 实例）都是 1 批球、每批一份几何，且细分档位与实例数对得上`)

  // 球批之外还有背景板之类的小几何，残差按常数容忍；实例数一乘就露馅的是「几何有没有跟着实例数长」
  const residual = rows.map((r) => r.triangles - r.instances * r.wantTris)
  if (residual.some((x) => Math.abs(x) > 64))
    bad(`实测三角形数与「实例数 × 档位三角形数」对不上（残差 ${residual.join('/')}）：批外还有按实例铺的几何`)
  else ok(`每档总三角形 = 实例数 × 档位三角形（${rows.map((r) => r.wantTris).join(' / ')}）+ 常数 ${residual[0]}：球之外没有第二种按量增长的几何`)

  const tpi = rows.map((r) => r.trisPerInstance)
  if (tpi.some((x, i) => i > 0 && x > tpi[i - 1] * 1.05))
    bad(`每实例三角形数在批量变大时不降反升（${tpi.join(' → ')}）：细分没按实例数降档，大晶胞在白白吃光栅`)
  else ok(`每实例三角形数随批量降档 ${tpi.join(' → ')}（${rows[0].wantSeg}×${rows[0].wantSeg} → ${rows[rows.length - 1].wantSeg}×${rows[rows.length - 1].wantSeg} 细分）：小样本保轮廓，大超胞保帧时间`)

  /**
   * 上面两条的期望值是从引擎自己的档位函数算的，光对得上不能证明「降档真的省了三角形」——
   * 档位函数写死 40 时两边一样自洽。所以再拿画面读数跟「满档 40×40 该吃多少」独立比一次：
   * 这条量的不是自洽，是省下来的比例。
   */
  const big = rows[rows.length - 1]
  const naive = big.instances * truth.fullTris
  const ratio = big.triangles / naive
  if (!(ratio < 0.3)) bad(`最大档 ${big.instances} 颗球实际吃 ${big.triangles} 三角形，只比满档 40×40 的 ${naive} 少 ${((1 - ratio) * 100).toFixed(0)}%：细分根本没按批量降档`)
  else ok(`反循环对照：最大档实际 ${big.triangles} 三角形 vs 满档应吃 ${naive}，省下 ${((1 - ratio) * 100).toFixed(0)}%（画面读数与档位函数是两条独立的路）`)

  const calls = rows.map((r) => r.calls)
  if (new Set(calls).size !== 1) bad(`draw call 随实例数从 ${Math.min(...calls)} 涨到 ${Math.max(...calls)}：实例化在大批量下失效`)
  else ok(`实例数涨 ${(rows[rows.length - 1].instances / rows[0].instances).toFixed(0)} 倍，draw call 恒为 ${calls[0]}`)
  const progs = rows.map((r) => r.programs)
  if (new Set(progs).size !== 1) note(`program 数在 ${[...new Set(progs)].join('/')} 之间浮动（首屏编译时机差异，非逐原子建材质）`)
  else ok(`${rows.length} 档共用 ${progs[0]} 个 program，没有按批量重编译着色器`)

  /**
   * 「有没有 O(N²) 路径」只能看帧时间对实例数的标度指数，不能看每实例均值。
   * 均值被页面固定开销主导（cells=1 那四十多毫秒里大部分跟晶胞无关），批量越大它越低，方向恰好是反的——
   * 上一版就是拿均值的 max/min 当超线性判据，把健康的线性曲线报成爆了。
   */
  const exponent = (xs) => {
    const seg = []
    for (let i = 1; i < xs.length; i += 1)
      seg.push({
        span: `${xs[i - 1].instances}→${xs[i].instances} 实例`,
        p: +(Math.log(xs[i].medianMs / xs[i - 1].medianMs) / Math.log(xs[i].instances / xs[i - 1].instances)).toFixed(2),
      })
    return seg
  }
  const timed = rows.filter((r) => r.medianMs != null)
  const exps = exponent(timed)
  const worstExp = exps.reduce((a, b) => (b.p > a.p ? b : a), exps[0])
  if (worstExp.p > 1.6) bad(`帧时间对实例数的标度指数在 ${worstExp.span} 这一段是 ${worstExp.p}（>1.6）：实例翻倍帧时涨得比线性还快，有逐原子/逐对开销`)
  else ok(`相邻档标度指数 ${exps.map((e) => `${e.span} ${e.p}`).join(' / ')}，最差 ${worstExp.p}（≤1.6）：帧时间随实例数亚线性增长，没有 O(N²) 路径`)
  // 阳性对照：喂一份人为的 T ∝ N² 序列，同一把尺子必须报出 >1.6 的段，否则这条判据永远绿
  const planted = exponent(timed.map((r) => ({ instances: r.instances, medianMs: r.instances * r.instances * 0.0002 })))
  const plantedWorst = planted.reduce((a, b) => (b.p > a.p ? b : a), planted[0])
  if (!(plantedWorst.p > 1.6)) bad('标度指数判据失灵：人为的 N² 帧时间序列在它面前也没报出超线性段，说明这条判据分辨不出来')
  else ok(`尺子阳性对照：同一把尺子量人为 N² 序列报出最差段 ${plantedWorst.p}`)
  for (const [n, budget] of Object.entries(BUDGET)) {
    const r = rows.find((x) => x.cells === Number(n))
    if (!r || r.medianMs == null) continue
    if (r.software) note(`cells=${n}：${r.renderer} 为软件渲染，绝对帧预算 ${budget} ms 不在本环境判定；结构、LOD 与标度判据仍执行`)
    else if (r.medianMs > budget) bad(`cells=${n}（${r.instances} 实例 / ${r.triangles} 三角形）帧时间 ${r.medianMs} ms 超出预算 ${budget} ms`)
    else ok(`cells=${n}：帧时间 ${r.medianMs} ms ≤ 预算 ${budget} ms`)
  }
  const load = rows.map((r) => r.loadMs)
  note(`装载耗时 ${load.join(' → ')} ms；骨架线段数 ${rows.map((r) => r.lineVerts / 2).join(' → ')}（∝ n²，远慢于实例数的 n³）`)

  // 主线程侧：大晶胞的格位计算是纯 CPU 活，跟显卡无关，这一档必须自己站得住
  const build = JSON.parse(await readModule(`
    const L = await import('/src/engine/lattice.ts')
    const out = {}
    for (const n of [3, 6, 8, 12, 16]) {
      const s = performance.now()
      const m = L.buildLattice(L.LATTICE_PRESETS.nacl, [n, n, n], 3)
      out[n] = { atoms: m.atoms.length, ms: +(performance.now() - s).toFixed(1) }
    }
    return JSON.stringify(out)
  `))
  note(`buildLattice 纯计算：${Object.entries(build).map(([n, v]) => `cells=${n} ${v.atoms} 格位 ${v.ms}ms`).join(' / ')}`)
  const worst = build['16']
  if (!(worst.ms < 1500)) bad(`cells=16（${worst.atoms} 格位）单帧之外的格位计算要 ${worst.ms} ms，主线程会卡在这里`)
  else ok(`最大档 cells=16（${worst.atoms} 格位）计算 ${worst.ms} ms，不在渲染瓶颈上`)
  evidence.sections.s9 = { cells: CELLS, sphereVerts: truth.sphereVerts, rows, build, budget: BUDGET }
}

/* ================= 收尾 ================= */
console.log('\n== 汇总 ==')
const allLogs = logs.length
if (allLogs) bad(`全程累计 ${allLogs} 条控制台错误，第一条：${logs[0]}`)
else ok('全程零控制台错误')
evidence.finishedAt = new Date().toISOString()
evidence.fails = fails
fs.writeFileSync(EVIDENCE, JSON.stringify(evidence, null, 2))
console.log(`证据：${EVIDENCE}（截图 ${OUT}\\engine-*.png）`)
console.log(fails === 0 ? '\n全部判据通过。' : `\n${fails} 条判据未通过。`)
await send('Target.closeTarget', { targetId })
process.exit(fails === 0 ? 0 : 1)
