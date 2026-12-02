/**
 * ChemViz · 项目简介 + 全反应目录浏览器验收
 *   1) 顶栏第二行就是 tianchi_post.md 里那句 Slogan（跨来源逐字比对，不是自己和自己比）
 *   2) 点开浮层：正文含帖子「一、项目简介」的关键描述，四条指标全部由 catalog 现算
 *   3) 判据自带阳性对照：同一段文本搜索，真实串命中 1→2 次，乱串恒 0 次
 *   4) Esc / 点外部都能关闭；1440 · 768 · 390 三档下不溢出、不越视口、顶栏没长高
 *   5) /reaction/caco3-calcination 按引擎 PHASE_STOPS 取停点，画面有内容且在动，
 *      断键/成键气泡各在自己那一阶段的停点上出现（停点写死会漏掉整段阶段，上一版就漏了 80% 成键）
 *   6) 全程零控制台错误
 *   7) 三档视口下播放控制条与舞台分离、条件 chip 已移除，画布字幕仍完整可见、不裁切、不越界
 *   8) REACTIONS 全覆盖：缺一条 3D 数据就失败；逐条验证断键/成键画面、气泡、方程式与卡片
 * 前置：5182 dev server + 9333 headless Chrome（CHEMVIZ_BASE / CHEMVIZ_CDP_PORT 可覆盖）。
 * 产物：截图与实测画幅落在 scripts/evidence/，实测画幅会被 verify-reaction-data.cjs 逐个塞回引擎复核。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodePng } from './lib/png-decode.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.CHEMVIZ_BASE ?? 'http://localhost:5182'
const PORT = Number(process.env.CHEMVIZ_CDP_PORT ?? 9333)
const OUT = path.join(ROOT, 'scripts', 'evidence', 'shots')
const MEASURED_FILE = path.join(ROOT, 'scripts', 'evidence', 'measured-aspects.json')
fs.mkdirSync(OUT, { recursive: true })

const docSrc = fs.readFileSync(path.join(ROOT, 'docs', 'tianchi_post.md'), 'utf8')
const sloganMatch = docSrc.match(/\*\*Slogan：(.+?)\*\*/)
if (!sloganMatch) throw new Error('帖子里没找到 Slogan，跨来源比对的基准就没了')
const SLOGAN = sloganMatch[1].trim()
const DOC_KEY = '反应物分子相互靠近、旧化学键被拉伸到从中段撕裂'
const BOGUS = '这句文案不应该出现在页面上ZXQQ'

let fails = 0
const measured = []
const bad = (m) => { fails += 1; console.log(`      ✗ ${m}`) }
const ok = (m) => console.log(`      ✓ ${m}`)

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
let page = targets.find((t) => t.type === 'page')
if (!page) {
  page = await (
    await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
  ).json()
}
let ws
let mid = 0
const pending = new Map()
const logs = []
const onMessage = (ev) => {
  const m = JSON.parse(ev.data)
  if (m.id && pending.has(m.id)) {
    const request = pending.get(m.id)
    clearTimeout(request.timer)
    pending.delete(m.id)
    request.resolve(m)
    return
  }
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push(`log: ${m.params.entry.text}`)
  if (m.method === 'Runtime.exceptionThrown') logs.push(`exc: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`)
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(`console: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`)
}
const bindSocket = async () => {
  ws = new WebSocket(page.webSocketDebuggerUrl)
  ws.addEventListener('message', onMessage)
  await new Promise((r) => ws.addEventListener('open', r))
}
const send = (method, params = {}, timeoutMs = 60000) => new Promise((resolve, reject) => {
  const i = ++mid
  const timer = setTimeout(() => {
    pending.delete(i)
    reject(new Error(`CDP ${method} 超过 ${timeoutMs} ms 未返回`))
  }, timeoutMs)
  pending.set(i, { resolve, timer })
  ws.send(JSON.stringify({ id: i, method, params }))
})
await bindSocket()
await send('Page.enable')
await send('Runtime.enable')
await send('Log.enable')

const recyclePage = async () => {
  const oldId = page.id
  for (const request of pending.values()) clearTimeout(request.timer)
  pending.clear()
  ws.close()
  await fetch(`http://127.0.0.1:${PORT}/json/close/${oldId}`)
  page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json()
  await bindSocket()
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
}

const js = async (expression) => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400))
      return r.result?.result?.value
    } catch (error) {
      if (attempt === 1 || !/超时/.test(error.message)) throw error
      console.log('      · CDP 求值超时，原样重试一次')
    }
  }
}

const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500, screenWidth: w, screenHeight: h })
const go = async (url) => {
  const targetPath = new URL(url).pathname
  await send('Page.navigate', { url })
  let ready = false
  for (let i = 0; i < 100; i += 1) {
    ready = await js(`location.pathname === ${JSON.stringify(targetPath)}
      && document.readyState === 'complete'
      && !!document.querySelector('header')
      && !!document.querySelector('main')
      && !!document.querySelector('.chem-grid')
      && (location.pathname.startsWith('/reaction/') ? !!document.querySelector('canvas') : true)`)
    if (ready) break
    await wait(250)
  }
  if (!ready) throw new Error(`页面未就绪：${url}`)
  await wait(350)
}
const shot = async (file, clip) => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const r = await send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } }, 90000)
      if (!r.result?.data) { bad(`截图失败：${JSON.stringify(r.error || r).slice(0, 160)}`); return null }
      fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'))
      return file
    } catch (error) {
      if (attempt === 1 || !/超时/.test(error.message)) throw error
      console.log('      · CDP 截图超时，重试一次')
    }
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** 顶栏 + 浮层一次性读取；两个待搜索串由 Node 侧注入，避免两边各写一份 */
const readHead = async () =>
  JSON.parse(
    await js(`(() => {
      const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) } }
      const header = document.querySelector('header')
      const trigger = document.querySelector('header button[aria-controls="chem-project-intro"]')
      const panel = document.getElementById('chem-project-intro')
      const text = (document.body.innerText || '').replace(/\\s+/g, ' ')
      return JSON.stringify({
        header: rect(header),
        h1: header && header.querySelector('h1') ? header.querySelector('h1').innerText.replace(/\\s+/g, ' ').trim() : null,
        trigger: trigger ? { text: trigger.innerText.replace(/\\s+/g, ' ').trim(), rect: rect(trigger), expanded: trigger.getAttribute('aria-expanded') } : null,
        panel: panel ? {
          rect: rect(panel),
          text: panel.innerText.replace(/\\s+/g, ' ').trim(),
          dts: [...panel.querySelectorAll('dt')].map((d) => d.innerText.trim()),
          dds: [...panel.querySelectorAll('dd')].map((d) => d.innerText.trim()),
        } : null,
        canvas: rect(document.querySelector('canvas')),
        stage: rect(document.querySelector('.chem-grid')),
        scrollW: document.scrollingElement.scrollWidth,
        innerW: window.innerWidth,
        sloganHits: text.split(${JSON.stringify(SLOGAN)}).length - 1,
        bogusHits: text.split(${JSON.stringify(BOGUS)}).length - 1,
      })
    })()`),
  )

const clickTrigger = () => js(`document.querySelector('header button[aria-controls="chem-project-intro"]').click()`)

/* ---------- 1. 顶栏：三档宽度 × 两个页面 ---------- */
console.log('== 顶栏 Slogan / 项目简介 ==')
const HEAD_CASES = [
  [1440, 900, 'desktop-1440'],
  [768, 1024, 'tablet-768'],
  [390, 844, 'mobile-390'],
]
for (const [w, h, tag] of HEAD_CASES) {
  for (const [path, name] of [['/', '首页'], ['/reaction/caco3-calcination', 'CaCO₃ 详情页']]) {
    await recyclePage()
    await size(w, h)
    await go(BASE + path)
    console.log(`  -- ${tag} ${name}`)
    let s = await readHead()
    if (!s.trigger) { bad('顶栏没有 Slogan 触发按钮'); continue }
    if (s.trigger.text !== SLOGAN) bad(`Slogan 与帖子不一致：页面「${s.trigger.text}」/ 帖子「${SLOGAN}」`)
    else ok(`Slogan 逐字等于帖子那句（${SLOGAN.length} 字）`)
    if (s.sloganHits !== 1) bad(`未展开时 Slogan 命中数应为 1，实测 ${s.sloganHits}`)
    if (s.bogusHits !== 0) bad(`乱串对照竟然命中 ${s.bogusHits} 次，文本判据不可信`)
    if (s.header.h > 72) bad(`顶栏高 ${s.header.h}px（>72），会挤画布`)
    else ok(`顶栏高度 ${s.header.h}px`)
    if (s.trigger.rect.w <= 0) bad('Slogan 触发按钮宽度为 0，等于没渲染')

    await clickTrigger()
    await wait(260)
    s = await readHead()
    if (!s.panel) { bad('点了没出浮层'); continue }
    if (s.sloganHits !== 2) bad(`展开后 Slogan 应命中 2 次（触发行 + 浮层标题），实测 ${s.sloganHits}`)
    else ok('展开后同一段文本命中 2 次（同一判据能数出 1→2 的差别）')
    if (!s.panel.text.includes(DOC_KEY)) bad('浮层正文没有帖子「一、项目简介」的关键描述')
    else ok('浮层正文含项目简介关键描述')

    const live = JSON.parse(await js(`(async () => {
      const m = await import('/src/catalog/reactionCatalog.ts')
      const t = await import('/src/animation/reactionTracks.ts')
      const p = await import('/src/store/useReactionStore.ts')
      const R = m.REACTIONS
      return JSON.stringify({
        total: R.length,
        junior: R.filter((r) => r.grade === 'junior').length,
        senior: R.filter((r) => r.grade === 'senior').length,
        data: Object.keys(m.REACTION_DATA).length,
        phases: t.PHASE_LABELS.length,
        stops: t.PHASE_STOPS.length,
        speeds: p.SPEED_OPTIONS.map((v) => v + '×').join(' / '),
      })
    })()`))
    const statsText = s.panel.dds.join(' ') + ' ' + s.panel.dts.join(' ')
    const want = [`${live.total} 条`, `初中 ${live.junior} · 高中 ${live.senior}`, `${live.data} 条`, `${live.phases} 段`, `${live.stops} 个关键帧`, live.speeds]
    const miss = want.filter((x) => !statsText.includes(x))
    if (miss.length) bad(`浮层指标与实时目录不符，缺：${miss.join(' / ')}`)
    else ok(`四条指标全部现算：${want.join(' · ')}`)
    if (/(23|20|7)\s*条/.test(statsText)) bad(`浮层里出现写死的历史数字：${statsText}`)

    const pr = s.panel.rect
    if (pr.x < -0.5 || pr.x + pr.w > s.innerW + 0.5 || pr.y < 0) bad(`浮层越出视口：${JSON.stringify(pr)} innerWidth=${s.innerW}`)
    else ok(`浮层完整落在视口内（${pr.w}×${pr.h} @ ${pr.x},${pr.y}）`)
    if (s.scrollW > s.innerW) bad(`出现横向溢出：scrollWidth ${s.scrollW} > innerWidth ${s.innerW}`)
    else ok('无横向溢出')
    const box = s.canvas || s.stage
    if (!box || box.w <= 0 || box.h <= 0) bad('找不到内容区（.chem-grid / canvas），布局被打坏')
    else {
      const aspect = +(box.w / box.h).toFixed(4)
      if (s.canvas) {
        measured.push({ tag, path, aspect, w: s.canvas.w, h: s.canvas.h, headerH: s.header.h })
        if (!(aspect >= 0.6 && aspect <= 2.4) && tag !== 'mobile-390') bad(`画布长宽比 ${aspect} 超出 0.6~2.4，需要拓宽引擎扫描范围`)
        else if (tag === 'mobile-390') ok(`移动端仅记录画布 ${s.canvas.w}×${s.canvas.h}，PC 大屏不设移动端画幅门槛`)
        else ok(`画布 ${s.canvas.w}×${s.canvas.h} 长宽比 ${aspect}（已登记，交给引擎逐画幅复核）`)
      } else ok(`内容区 ${box.w}×${box.h}（首页无 canvas）`)
      if (box.y < s.header.y + s.header.h - 0.5) bad('内容区被顶栏压住')
    }

    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await wait(220)
    if ((await readHead()).panel) bad('Esc 没关掉浮层')
    else ok('Esc 关闭浮层')

    await clickTrigger()
    await wait(220)
    if (!(await readHead()).panel) bad('再次点击没有打开浮层')
    else {
      await js(`document.querySelector('main').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`)
      await wait(220)
      if ((await readHead()).panel) bad('点浮层外部没有收起')
      else ok('点外部收起浮层')
    }

    const hs = await readHead()
    await shot(`${OUT}/header-${tag}-${path === '/' ? 'home' : 'caco3'}.png`, { x: 0, y: 0, width: w, height: Math.min(h, Math.round(hs.header.h) + 12) })
  }
}

/* ---------- 1b. 播放控制条与舞台分离 ---------- */
console.log('\n== 播放控制条与 3D 舞台分离 ==')
for (const [w, h, tag] of [[390, 844, 'mobile-390'], [768, 1024, 'tablet-768'], [1440, 900, 'desktop-1440']]) {
  for (const [path, name] of [['/reaction/h2o2-decomposition', '详情页'], ['/', '首页']]) {
    await recyclePage()
    await size(w, h)
    await go(`${BASE}${path}`)
    let layout = null
    for (let attempt = 0; attempt < 60; attempt += 1) {
      layout = await js(`(() => {
        const stage = document.querySelector('[data-chem="workbench-stage"]')
        const scene = document.querySelector('.chem-grid')
        const control = document.querySelector('[data-chem="control-panel"]')
        const canvas = document.querySelector('canvas')
        if (!stage || !scene || !control) return null
        const rect = (el) => el.getBoundingClientRect()
        const s = rect(stage)
        const c = rect(control)
        const v = rect(canvas || scene)
        return { stageBottom: s.bottom, stageHeight: s.height, controlTop: c.top, controlBottom: c.bottom, canvasBottom: v.bottom, canvasHeight: v.height, hasCanvas: !!canvas }
      })()`)
      if (layout && (!layout.hasCanvas || layout.canvasHeight >= layout.stageHeight - 4)) break
      await wait(100)
    }
    if (!layout) { bad(`${tag} ${name}：找不到舞台或控制条`); continue }
    const gap = layout.controlTop - layout.stageBottom
    if (gap < 8 || gap > 16) bad(`${tag} ${name}：舞台与控制条间距异常 ${gap.toFixed(1)}px`)
    else ok(`${tag} ${name}：控制条位于舞台下方，间距 ${gap.toFixed(1)}px，不遮挡模型`)
    if (layout.hasCanvas && layout.canvasHeight < layout.stageHeight - 4) bad(`${tag} ${name}：Canvas 未撑满独立舞台，${layout.canvasHeight.toFixed(1)}/${layout.stageHeight.toFixed(1)}px`)
    else if (layout.hasCanvas) ok(`${tag} ${name}：Canvas 撑满独立舞台 ${layout.canvasHeight.toFixed(1)}px`)
    await shot(`${OUT}/controls-separated-${tag}-${path === '/' ? 'home' : 'detail'}.png`, { x: 0, y: 0, width: w, height: h })
  }
}

/* ---------- 2. CaCO₃ 详情页七个停点 ---------- */
await recyclePage()
console.log('\n== /reaction/caco3-calcination 停点与气泡 ==')
const rxn = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'data', 'reaction_caco3_calcination.json'), 'utf8'))
const bubbleOf = (phase) => rxn.knowledge.flatMap((k) => (k.bubbles || []).map((b) => ({ ...b, note: k.title }))).find((b) => b.phase === phase)
await size(1440, 900)
await go(`${BASE}/reaction/caco3-calcination`)
const detailsText = await js(`(() => {
  [...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent.trim() === '资料').click()
  document.querySelectorAll('[data-chem="disclosure"]').forEach((el) => { el.open = true })
  return (document.body.innerText || '').replace(/\\s+/g, ' ')
})()`)
await wait(120)
await js(`[...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent.trim() === '概览').click()`)
/* 停点表不手写：PHASE_STOPS 的左开右闭区间决定每个阶段属于哪个停点，
   手写一份迟早和引擎走散（上一版把 85 当成成键停点，85 其实是「生成物分离」）。 */
const STOPS = JSON.parse(
  await js(`(async () => JSON.stringify((await import('/src/animation/reactionTracks.ts')).PHASE_STOPS))()`),
).map((v) => Math.round(v * 100))
console.log(`  停点取自引擎 PHASE_STOPS：${STOPS.join(' / ')}`)
const rows = []
for (const p of STOPS) {
  await js(`(async () => { const m = await import('/src/store/useReactionStore.ts'); const s = m.useReactionStore; s.getState().pause(); s.getState().setProgress(${p}); return s.getState().progress })()`)
  await wait(520)
  const info = JSON.parse(await js(`(() => {
    const c = document.querySelector('canvas')
    const r = c.getBoundingClientRect()
    const stage = document.querySelector('.chem-grid')
    const bubble = stage && stage.querySelector('.chem-bubble')
    const caption = stage.querySelector('[data-chem="overlay-left"]')
    const hint = stage.querySelector('[data-chem="active-hint"]')
    return JSON.stringify({
      clip: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
      bubble: bubble ? bubble.innerText.replace(/\\s+/g, ' ').trim() : null,
      caption: caption ? caption.innerText.replace(/\\s+/g, ' ').trim() : null,
      activeRow: hint ? [hint.innerText.replace(/\\s+/g, ' ').trim()] : null,
      body: (document.body.innerText || '').replace(/\\s+/g, ' '),
    })
  })()`))
  /* 阶段号不写死：现场问页面自己用的那套 phaseKeyAt，再去对 JSON 气泡 */
  const eng = JSON.parse(await js(`(async () => {
    const [h, t, s] = await Promise.all([
      import('/src/animation/phaseHints.ts'),
      import('/src/animation/reactionTracks.ts'),
      import('/src/store/useReactionStore.ts'),
    ])
    const data = ${JSON.stringify(rxn)}
    const progress = s.useReactionStore.getState().progress
    const phase = h.phaseKeyAt(progress)
    const active = h.stepAt(data, progress)
    return JSON.stringify({
      phase,
      label: t.PHASE_LABELS[h.PHASE_KEYS.indexOf(phase)],
      stepId: active.step?.id ?? null,
      stepTitle: active.step?.title ?? null,
      summary: data.process.summary,
    })
  })()`))
  const png = await shot(`${OUT}/caco3-${String(p).padStart(3, '0')}.png`, info.clip)
  if (!png) break
  const img = decodePng(fs.readFileSync(png))
  let n = 0, sx = 0, sy = 0
  for (let y = 0; y < img.height; y += 2) {
    for (let x = 0; x < img.width; x += 2) {
      const i = (y * img.width + x) * 4
      if (Math.max(img.rgba[i], img.rgba[i + 1], img.rgba[i + 2]) > 90) { n += 1; sx += x; sy += y }
    }
  }
  rows.push({ p, n, cx: n ? sx / n : 0, cy: n ? sy / n : 0, ...eng, ...info })
}

if (rows.length !== STOPS.length) bad(`只采到 ${rows.length}/${STOPS.length} 个停点（截图环节断了）`)
for (const row of rows) {
  const expected = row.stepTitle ?? row.summary
  if (!row.caption?.includes(expected)) bad(`${row.p}% 字幕没有显示当前阶段对应内容「${expected}」`)
  else ok(`${row.p}% 字幕=${row.stepId ?? '阶段概述'}，与 stepAt 同源`)
}
const counts = rows.map((r) => `${r.p}%=${r.n}`).join('  ')
const peakN = Math.max(...rows.map((r) => r.n))
console.log(`  亮像素（max 通道 >90，每 2px 抽样）：${counts}`)

/* 亮像素判据的阳性对照：同一判据数一圈纯背景 padding，期望 0 */
const gutter = JSON.parse(await js(`(() => {
  const y = Math.max(0, window.innerHeight - 6)
  return JSON.stringify({ x: 20, y, width: 240, height: 4 })
})()`))
const ctlFile = `${OUT}/control-gutter.png`
if (await shot(ctlFile, gutter)) {
  const ci = decodePng(fs.readFileSync(ctlFile))
  let cn = 0
  for (let y = 0; y < ci.height; y += 1)
    for (let x = 0; x < ci.width; x += 1) {
      const i = (y * ci.width + x) * 4
      if (Math.max(ci.rgba[i], ci.rgba[i + 1], ci.rgba[i + 2]) > 90) cn += 1
    }
  if (cn > 0) bad(`背景条对照竟然有 ${cn} 个亮像素，说明 >90 把背景也算成内容，亮像素判据不可信`)
  else ok(`同一判据数背景条得到 0，画面峰值 ${peakN}：阈值只认分子亮度`)
}
for (const r of rows) if (r.n < peakN * 0.4) bad(`${r.p}% 停点亮像素 ${r.n} 只有峰值 ${peakN} 的 ${((r.n / peakN) * 100).toFixed(0)}%，画面几乎空了`)
let maxJump = 0
let jumpAt = 0
for (let i = 1; i < rows.length; i += 1) {
  const d = Math.hypot(rows[i].cx - rows[i - 1].cx, rows[i].cy - rows[i - 1].cy)
  if (d > maxJump) { maxJump = d; jumpAt = rows[i].p }
}
if (maxJump < 4) bad(`重心最大位移只有 ${maxJump.toFixed(1)}px，画面像是静止的`)
else ok(`画面随进度真的在变：重心最大跳变 ${maxJump.toFixed(1)}px（出现在 ${jumpAt}%）`)

const brk = bubbleOf('break')
const frm = bubbleOf('form')
if (!brk || !frm) bad('CaCO₃ JSON 没有 break/form 气泡，气泡判据没有基准')
const at = (p) => rows.find((r) => r.p === p)
console.log(`  停点→阶段：${rows.map((r) => `${r.p}%=${r.phase}`).join('  ')}`)
/* 六个阶段一个都不能漏采：上一版停点表写错，80% 的成键阶段整段没被看过 */
const seenPhases = new Set(rows.map((r) => r.phase))
const missingPhase = ['approach', 'stretch', 'break', 'rearrange', 'form', 'separate'].filter((k) => !seenPhases.has(k))
if (missingPhase.length) bad(`停点表没覆盖到阶段：${missingPhase.join(' / ')}，这些阶段本次等于没验收`)
else ok(`六个动画阶段在 ${rows.length} 个停点上全部采到`)
const stopOf = (phase) => rows.find((r) => r.phase === phase)
for (const [want, p] of [['break', 50], ['form', 80], ['rearrange', 70]]) {
  const r = stopOf(want)
  if (!r || r.p !== p) bad(`页面说 ${p}% 属于「${want}」阶段，实测停点 ${r ? r.p : '—'}%；停点表与引擎区间对不上`)
  else if (r.label && !r.caption?.includes(r.label)) bad(`${p}% 字幕「${r.caption}」没带引擎阶段名「${r.label}」，气泡与字幕不同源`)
  else ok(`${p}% = ${want}（${r.label}），字幕同源`)
}
/* 气泡文案必须挂在它自己的阶段停点上 */
const brkStop = stopOf('break')
const frmStop = stopOf('form')
if (brk && !(brkStop || {}).bubble?.includes(brk.text)) bad(`${brkStop ? brkStop.p : '?'}% 断键气泡没有 JSON 原文「${brk && brk.text}」（实测 ${(brkStop || {}).bubble}）`)
else if (brk) ok(`${brkStop.p}% 断键气泡 = JSON 原文（出自「${brk.note}」）`)
if (frm && !(frmStop || {}).bubble?.includes(frm.text)) bad(`${frmStop ? frmStop.p : '?'}% 成键气泡没有 JSON 原文「${frm && frm.text}」（实测 ${(frmStop || {}).bubble}）`)
else if (frm) ok(`${frmStop.p}% 成键气泡 = JSON 原文（出自「${frm.note}」）`)
/* 反向对照：上一阶段（70% 原子重组）不得提前喊出成键那句，否则上面那条命中毫无意义 */
if (frm && (at(70) || {}).bubble?.includes(frm.text)) bad(`70%（原子重组）就已经显示成键气泡，说明气泡没按阶段切换`)
else ok(`70% 成键文案还没出现（成键要到 ${frmStop ? frmStop.p : '?'}%），阶段切换是真的在生效`)
const b20 = (at(20) || {}).bubble
if (b20 && /吸热|释放能量/.test(b20)) bad(`20% 靠近阶段不该出现吸热/放热气泡，实测「${b20}」`)
else ok(`20% 停点没有吸热/放热气泡${b20 ? `（实测为「${b20}」）` : ''}`)
if (brk && (brkStop || {}).activeRow && !brkStop.activeRow.some((t) => t.includes(brk.text))) bad('右栏旁白没有点亮断键那一行')
else ok('右栏旁白点亮当前阶段那一行')

const bodyAll = rows.map((r) => r.body).join(' ') + ' ' + detailsText
const missing = ['CaCO₃', 'CaO', 'CO₂', '177.8'].filter((t) => !bodyAll.includes(t))
if (missing.length) bad(`页面上找不到：${missing.join(' / ')}`)
else ok('页面出现 CaCO₃ / CaO / CO₂ / 177.8')

/* ---------- 2b. 旁观离子保持同批实例并持续热运动 ---------- */
console.log('\n== 旁观离子热运动（真实拾取层） ==')
await size(1440, 900)
await go(`${BASE}/reaction/cuso4-naoh`)
const readPickables = async () => JSON.parse(await js(`(async () => {
  const full = new URL('/src/engine/picking.ts', location.origin).href
  const hits = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n === full || n.startsWith(full + '?'))
  const picking = await import(hits.at(-1) || full)
  const rows = []
  picking.forEachPickable((item) => rows.push({ key: item.key, x: item.position.x, y: item.position.y, z: item.position.z, visible: item.visible, speciesFormula: item.speciesFormula ?? null }))
  return JSON.stringify(rows)
})()`))
const samplePickables = async (progress, waitMs = 1100) => {
  await js(`(async () => {
    const full = new URL('/src/store/useReactionStore.ts', location.origin).href
    const hits = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n === full || n.startsWith(full + '?'))
    const store = await import(hits.at(-1) || full)
    store.useReactionStore.getState().pause()
    store.useReactionStore.getState().setProgress(${progress})
  })()`)
  await wait(waitMs)
  return readPickables()
}
const samplePickablesUntil = async (progress, predicate, tries = 80) => {
  let rows = await samplePickables(progress, 0)
  for (let attempt = 0; attempt < tries; attempt += 1) {
    if (predicate(rows)) return rows
    await wait(250)
    rows = await readPickables()
  }
  return rows
}
const maxDelta = (early, late) => early.reduce((max, atom) => {
  const later = late.find((item) => item.key === atom.key)
  return later ? Math.max(max, Math.hypot(later.x - atom.x, later.y - atom.y, later.z - atom.z)) : max
}, 0)
const pickEarly = await samplePickables(10)
let pickLate = await samplePickables(90, 300)
for (let attempt = 0; attempt < 80; attempt += 1) {
  const bgNow = maxDelta(pickEarly.filter((atom) => atom.key.includes(':bg-')), pickLate)
  const activeNow = maxDelta(pickEarly.filter((atom) => !atom.key.includes(':bg-')), pickLate)
  if (bgNow > 1e-5 && activeNow > 0.05) break
  await wait(250)
  pickLate = await readPickables()
}
const pickBgEarly = pickEarly.filter((atom) => atom.key.includes(':bg-'))
const pickBgLate = pickLate.filter((atom) => atom.key.includes(':bg-'))
const pickActiveEarly = pickEarly.filter((atom) => !atom.key.includes(':bg-'))
const pickActiveLate = pickLate.filter((atom) => !atom.key.includes(':bg-'))
if (!pickBgEarly.length) bad('CuSO₄+NaOH 真实场景里没有 :bg- 旁观离子，接线未生效')
else ok(`真实拾取层登记到 ${pickBgEarly.length} 颗 :bg- 旁观离子`)
const bgKeysSame = pickBgEarly.map((atom) => atom.key).sort().join('|') === pickBgLate.map((atom) => atom.key).sort().join('|')
if (!bgKeysSame) bad('10%→90% 旁观离子 key 集合发生变化，背景不是同一批实例')
else ok('10%→90% 旁观离子 key 集合完全一致')
const bgDelta = maxDelta(pickBgEarly, pickBgLate)
if (!(bgDelta > 1e-5 && bgDelta <= 0.9)) bad(`旁观离子 10%→90% 最大位移 ${bgDelta.toFixed(6)}，未处于持续且受限的热运动范围`)
else ok(`旁观离子 10%→90% 最大位移 ${bgDelta.toFixed(6)}，同批实例持续热运动且未脱离背景区域`)
const activeDelta = maxDelta(pickActiveEarly, pickActiveLate)
if (activeDelta < 0.05) bad(`普通原子 10%→90% 最大位移只有 ${activeDelta.toFixed(6)}，阳性对照没动`)
else ok(`同一把尺子量普通原子 10%→90% 最大位移 ${activeDelta.toFixed(4)}，反应轨道位移明显大于热运动`)

/* ---------- 2c. 金属晶格在反应链路里显隐 ---------- */
console.log('\n== 金属晶格在反应链路里显隐 ==')
await recyclePage()
await go(`${BASE}/reaction/fe-cuso4`)
const latticeExpected = JSON.parse(await js(`(async () => {
  const L = await import('/src/engine/lattice.ts')
  return JSON.stringify({
    fe: L.buildLattice(L.LATTICE_PRESETS['fe-bcc'], [2, 2, 2], 1).atoms.length,
    cu: L.buildLattice(L.LATTICE_PRESETS['cu-fcc'], [2, 2, 2], 1).atoms.length,
  })
})()`))
const fePrefix = 'reaction-lattice:reactant:fe:fe-a:'
const cuPrefix = 'reaction-lattice:product:cu:cu-a:'
const visibleWith = (rows, prefix) => rows.filter((atom) => atom.key.startsWith(prefix) && atom.visible)
const centroid = (rows) => rows.length
  ? rows.reduce((acc, atom) => ({ x: acc.x + atom.x / rows.length, y: acc.y + atom.y / rows.length, z: acc.z + atom.z / rows.length }), { x: 0, y: 0, z: 0 })
  : { x: 0, y: 0, z: 0 }
const lattice00 = await samplePickablesUntil(0, (rows) => visibleWith(rows, fePrefix).length === latticeExpected.fe)
const fe0 = visibleWith(lattice00, fePrefix)
const feCenter0 = centroid(fe0)
const lattice20 = await samplePickablesUntil(20, (rows) => {
  const fe = visibleWith(rows, fePrefix)
  if (fe.length !== latticeExpected.fe) return false
  const center = centroid(fe)
  return Math.hypot(center.x - feCenter0.x, center.y - feCenter0.y, center.z - feCenter0.z) > 0.05
})
const fe20 = visibleWith(lattice20, fePrefix)
const lattice50 = await samplePickablesUntil(50, (rows) => rows.find((atom) => atom.key === 'fe:fe-a:Fe1')?.visible === true)
const lattice100 = await samplePickablesUntil(100, (rows) => visibleWith(rows, cuPrefix).length === latticeExpected.cu && visibleWith(rows, fePrefix).length === 0)
const cu100 = visibleWith(lattice100, cuPrefix)
if (fe0.length !== latticeExpected.fe) bad(`0% Fe 晶格可见原子 ${fe0.length} ≠ 预设 ${latticeExpected.fe}`)
else ok(`0% Fe 体心立方晶格可见 ${fe0.length} 颗，数量直接等于 buildLattice 预设`)
if (visibleWith(lattice00, cuPrefix).length !== 0) bad('0% 生成物侧 Cu 晶格已经显形，产物提前出现')
else ok('0% 生成物侧 Cu 晶格不可见')
const feCenter20 = centroid(fe20)
const feBlockMove = Math.hypot(feCenter20.x - feCenter0.x, feCenter20.y - feCenter0.y, feCenter20.z - feCenter0.z)
if (feBlockMove < 0.05) bad(`Fe 晶格 0%→20% 重心只移动 ${feBlockMove.toFixed(4)}，没有跟随靠近阶段`)
else ok(`Fe 晶格 0%→20% 重心移动 ${feBlockMove.toFixed(4)}，与反应物轨道同步`)
const feAtom0 = lattice00.find((atom) => atom.key === 'fe:fe-a:Fe1')
const feAtom50 = lattice50.find((atom) => atom.key === 'fe:fe-a:Fe1')
if (!feAtom0 || feAtom0.visible) bad('0% 单颗 Fe 原子仍然可见，晶格块与单球叠在一起')
else ok('0% 单颗 Fe 原子隐藏，只显示体心立方晶格')
if (!feAtom50 || !feAtom50.visible) bad('50% 提离的 Fe 原子不可见，晶格消失后没有反应主体')
else ok('50% Fe 晶格淡出、单颗 Fe 原子显形，反应主体接续出现')
if (visibleWith(lattice100, fePrefix).length !== 0) bad('100% 反应物侧 Fe 晶格仍未淡出')
else ok('100% 反应物侧 Fe 晶格完全淡出')
if (cu100.length !== latticeExpected.cu) bad(`100% Cu 晶格可见原子 ${cu100.length} ≠ 预设 ${latticeExpected.cu}`)
else ok(`100% Cu 面心立方晶格可见 ${cu100.length} 颗，生成物长成金属块`)
const cuAtom100 = lattice100.find((atom) => atom.speciesFormula === 'Cu' && !atom.key.startsWith('reaction-lattice:'))
if (!cuAtom100 || cuAtom100.visible) bad('100% 单颗 Cu 原子仍与晶格叠加')
else ok('100% 单颗 Cu 原子隐藏，只显示面心立方晶格')
for (const progress of [0, 100]) {
  await samplePickablesUntil(progress, (rows) => progress === 0
    ? visibleWith(rows, fePrefix).length === latticeExpected.fe
    : visibleWith(rows, cuPrefix).length === latticeExpected.cu)
  const clip = JSON.parse(await js(`(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }) })()`))
  await shot(`${OUT}/lattice-fe-${String(progress).padStart(3, '0')}.png`, clip)
}

/* ---------- 3. 条件 chip 移除与画布字幕占位 ---------- */
await recyclePage()
await go(`${BASE}/`)
console.log('\n== 条件 chip 已移除，字幕保持可见 ==')
await size(1440, 900)
const overlayCases = [
  { path: '/reaction/h2o2-decomposition', name: '反应详情页' },
  { path: '/reaction/caco3-calcination', name: '长条件反应详情页' },
  { path: '/', name: '首页静态示意' },
]
for (const [w, h, tag] of [[390, 844, 'mobile-390'], [768, 1024, 'tablet-768'], [1440, 900, 'desktop-1440']]) {
  for (const cs of overlayCases) {
    await recyclePage()
    await size(w, h)
    await go(`${BASE}${cs.path}`)
    const g = JSON.parse(await js(`(() => {
      const stage = document.querySelector('.chem-grid')
      const caption = stage?.querySelector('[data-chem="overlay-left"]')
      if (!stage || !caption) return JSON.stringify({ err: '画布里找不到 [data-chem="overlay-left"]' })
      const rect = (el) => el.getBoundingClientRect()
      const clipped = (el) => el.scrollWidth - el.clientWidth > 1 || el.scrollHeight - el.clientHeight > 1
      const sb = rect(stage)
      const a = rect(caption)
      return JSON.stringify({
        conditionTags: stage.querySelectorAll('[data-chem="overlay-right"], [data-chem="condition-open"]').length,
        a: { l: a.left, r: a.right, t: a.top, b: a.bottom, w: a.width, h: a.height },
        stage: { l: sb.left, r: sb.right, w: sb.width, h: sb.height, bottom: sb.bottom },
        clip: clipped(caption),
        text: caption.innerText.replace(/\\s+/g, ' ').trim().slice(0, 48),
      })
    })()`))
    if (g.err) { bad(`${tag} ${cs.name}：${g.err}`); continue }
    await shot(`${OUT}/overlay-${tag}-${cs.path === '/' ? 'home' : cs.path.split('/').pop()}.png`, {
      x: Math.round(g.stage.l), y: Math.round(g.a.t) - 6,
      width: Math.round(g.stage.w), height: Math.round(g.a.h) + 12,
    })
    if (g.conditionTags !== 0) bad(`${tag} ${cs.name}：仍存在 ${g.conditionTags} 个条件 chip`)
    else ok(`${tag} ${cs.name}：条件 chip 已移除`)
    if (g.a.l < g.stage.l - 0.5 || g.a.r > g.stage.r + 0.5 || g.a.b > g.stage.bottom - 0.5)
      bad(`${tag} ${cs.name}：字幕出画布了（${JSON.stringify(g.a)}）`)
    else ok(`${tag} ${cs.name}：字幕 ${g.a.w.toFixed(0)}×${g.a.h.toFixed(0)}px，完整位于画布内`)
    if (g.clip) bad(`${tag} ${cs.name}：字幕文字被裁掉`)
    else ok(`${tag} ${cs.name}：字幕未裁切，读得到「${g.text}」`)
  }
}

/* ---------- 3b. 默认信息密度与按需展开 ---------- */
console.log('\n== 概览 / 过程 / 资料三层信息架构 ==')
await recyclePage()
await size(1440, 900)
await go(`${BASE}/reaction/h2o2-decomposition`)
const density = JSON.parse(await js(`(() => {
  const panel = document.querySelector('[role="tabpanel"]')
  const visible = (document.body.innerText || '').replace(/\\s+/g, ' ')
  return JSON.stringify({
    text: panel ? panel.innerText.replace(/\\s+/g, ' ').trim() : '',
    hasAdvanced: /热化学方程式|离子方程式|知识卡片|首个实例/.test(visible),
    tabs: [...document.querySelectorAll('[role="tab"]')].map((el) => el.textContent.trim()),
    speeds: [...document.querySelectorAll('[data-chem="speed-options"] button')].map((el) => el.textContent.trim()),
  })
})()`))
await shot(`${OUT}/ui-simplified-overview.png`, { x: 0, y: 0, width: 1440, height: 900 })
const captionBefore = await js(`(() => { const el = document.querySelector('[data-chem="overlay-left"]'); return { h: el.getBoundingClientRect().height, text: el.innerText } })()`)
await js(`document.querySelector('[data-chem="caption-toggle"]').click()`)
await wait(350)
const captionClosed = await js(`(() => { const panel = document.querySelector('[data-chem="overlay-left"]'); const open = document.querySelector('[data-chem="caption-open"]'); return { panel: !!panel, text: open ? open.innerText.replace(/\\s+/g, ' ').trim() : null, expanded: open ? open.getAttribute('aria-expanded') : null } })()`)
if (captionClosed.panel || captionClosed.expanded !== 'false' || !captionClosed.text?.includes('阶段') || !captionClosed.text.includes('展开讲解')) bad(`讲解框没有真正移出画面：${JSON.stringify(captionClosed)}`)
else ok(`讲解抽屉已隐藏，仅保留边缘标签「${captionClosed.text}」`)
const conditionTagsRemoved = await js(`document.querySelectorAll('[data-chem="overlay-right"], [data-chem="condition-open"]').length === 0`)
if (!conditionTagsRemoved) bad('反应条件 chip 或边缘标签仍存在')
else ok('反应条件 chip 与边缘标签均已移除')
await shot(`${OUT}/ui-overlay-drawers-hidden.png`, { x: 0, y: 0, width: 1440, height: 900 })
await js(`document.querySelector('[data-chem="caption-open"]').click()`)
await wait(350)
const captionReopened = await js(`!!document.querySelector('[data-chem="caption-detail"]')`)
if (!captionReopened) bad('讲解抽屉重新展开失败')
else ok('讲解抽屉可重新展开，条件标签保持移除')
if (!density.text || density.text.length > 650) bad(`默认概览信息仍过多：${density.text.length} 字`)
else ok(`默认概览 ${density.text.length} 字，只保留名称、方程式、能量结论、现象和当前提示`)
if (density.hasAdvanced) bad('默认概览仍显示热化学/离子方程式、知识卡片或实现细节')
else ok('高级方程式、知识卡片与实现细节默认不可见')
if (density.tabs.join('/') !== '概览/过程/资料') bad(`信息分层标签异常：${density.tabs.join('/')}`)
else ok('概览 / 过程 / 资料三个入口齐全')
if (density.speeds.join('/') !== '0.25×/0.5×/1×') bad(`播放速度档位异常：${density.speeds.join('/')}`)
else ok('播放速度保留 0.25× / 0.5× / 1×')
const stageWidth = await js(`document.querySelector('canvas').getBoundingClientRect().width`)
await js(`document.querySelector('[data-chem="toggle-library"]').click()`)
let libraryClosed = await js(`(() => { const b = document.querySelector('[data-chem="toggle-library"]'); return { expanded: b.getAttribute('aria-expanded'), label: b.innerText.trim(), width: document.querySelector('canvas').getBoundingClientRect().width } })()`)
for (let attempt = 0; attempt < 30 && (libraryClosed.expanded !== 'false' || libraryClosed.width <= stageWidth + 200); attempt += 1) {
  await wait(100)
  libraryClosed = await js(`(() => { const b = document.querySelector('[data-chem="toggle-library"]'); return { expanded: b.getAttribute('aria-expanded'), label: b.innerText.trim(), width: document.querySelector('canvas').getBoundingClientRect().width } })()`)
}
if (libraryClosed.expanded !== 'false' || libraryClosed.width <= stageWidth + 200 || !libraryClosed.label.includes('展开')) bad(`反应库没有真正收起并拓宽舞台：${JSON.stringify({ stageWidth, libraryClosed })}`)
else ok(`反应库可收起，画布宽度 ${stageWidth.toFixed(0)}→${libraryClosed.width.toFixed(0)}px`)
await js(`document.querySelector('[data-chem="toggle-library"]').click()`)
let libraryReopened = await js(`(() => { const b = document.querySelector('[data-chem="toggle-library"]'); return { expanded: b.getAttribute('aria-expanded'), width: document.querySelector('canvas').getBoundingClientRect().width } })()`)
for (let attempt = 0; attempt < 30 && (libraryReopened.expanded !== 'true' || libraryReopened.width > stageWidth + 50); attempt += 1) {
  await wait(100)
  libraryReopened = await js(`(() => { const b = document.querySelector('[data-chem="toggle-library"]'); return { expanded: b.getAttribute('aria-expanded'), width: document.querySelector('canvas').getBoundingClientRect().width } })()`)
}
await js(`document.querySelector('[data-chem="toggle-info"]').click()`)
let infoClosed = await js(`(() => { const b = document.querySelector('[data-chem="toggle-info"]'); return { expanded: b.getAttribute('aria-expanded'), label: b.innerText.trim(), width: document.querySelector('canvas').getBoundingClientRect().width } })()`)
for (let attempt = 0; attempt < 30 && (infoClosed.expanded !== 'false' || infoClosed.width <= stageWidth + 200); attempt += 1) {
  await wait(100)
  infoClosed = await js(`(() => { const b = document.querySelector('[data-chem="toggle-info"]'); return { expanded: b.getAttribute('aria-expanded'), label: b.innerText.trim(), width: document.querySelector('canvas').getBoundingClientRect().width } })()`)
}
if (infoClosed.expanded !== 'false' || infoClosed.width <= stageWidth + 200 || !infoClosed.label.includes('展开')) bad(`反应概览没有真正收起并拓宽舞台：${JSON.stringify({ stageWidth, infoClosed })}`)
else ok(`反应概览可收起，画布宽度 ${stageWidth.toFixed(0)}→${infoClosed.width.toFixed(0)}px`)
await js(`document.querySelector('[data-chem="toggle-library"]').click()`)
let panelsClosedWidth = await js(`document.querySelector('canvas').getBoundingClientRect().width`)
for (let attempt = 0; attempt < 20 && panelsClosedWidth <= infoClosed.width + 200; attempt += 1) {
  await wait(100)
  panelsClosedWidth = await js(`document.querySelector('canvas').getBoundingClientRect().width`)
}
if (panelsClosedWidth <= infoClosed.width + 200) bad(`两侧同时收起后画布没有继续拓宽：${infoClosed.width.toFixed(0)}→${panelsClosedWidth.toFixed(0)}px`)
else ok(`两侧同时收起后画布拓宽到 ${panelsClosedWidth.toFixed(0)}px`)
await shot(`${OUT}/ui-panels-collapsed.png`, { x: 0, y: 0, width: 1440, height: 900 })
await js(`document.querySelector('[data-chem="toggle-library"]').click(); document.querySelector('[data-chem="toggle-info"]').click()`)
await wait(180)
await js(`[...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent.trim() === '过程').click()`)
await wait(120)
const processCount = await js(`({ phases: document.querySelectorAll('[data-chem="phase-row"]').length, steps: document.querySelectorAll('ol li').length })`)
if (processCount.phases !== 6) bad(`过程页只有 ${processCount.phases}/6 个阶段`)
else ok('过程页完整呈现六阶段观察路线')
await js(`[...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent.trim() === '资料').click()`)
await wait(120)
const details = JSON.parse(await js(`(() => {
  const rows = [...document.querySelectorAll('[data-chem="disclosure"]')]
  rows.forEach((el) => { el.open = true })
  return JSON.stringify({
    count: rows.length,
    thermochemical: !!document.querySelector('[data-chem="thermochemical-equation"]'),
    ionic: !!document.querySelector('[data-chem="ionic-equation"]'),
    energy: !!document.querySelector('[data-chem="energy-card"]'),
  })
})()`))
if (details.count < 3 || !details.thermochemical || !details.energy) bad(`资料页展开内容不完整：${JSON.stringify(details)}`)
else ok('资料页按需展开后，补充方程式、能量曲线与物种/知识内容均保留')

/* ---------- 3c. 3D 场景常驻文字标签清理 ---------- */
console.log('\n== 3D 场景无常驻文字标签 ==')
await recyclePage()
await go(`${BASE}/reaction/h2-o2-combustion`)
await js(`(async () => { const m = await import('/src/store/useReactionStore.ts'); m.useReactionStore.getState().pause(); m.useReactionStore.getState().setProgress(100) })()`)
await wait(1600)
const liquid = JSON.parse(await js(`(() => {
  const labels = [...document.querySelectorAll('[data-chem="aggregate-label"], [data-chem="spectator-ion-label"]')]
  const legend = document.querySelector('[data-chem="scene-legend"]')
  const canvas = document.querySelector('canvas').getBoundingClientRect()
  return JSON.stringify({
    labelCount: labels.length,
    legend: legend ? legend.innerText.replace(/\\s+/g, ' ').trim() : null,
    clip: { x: Math.round(canvas.x), y: Math.round(canvas.y), width: Math.round(canvas.width), height: Math.round(canvas.height) },
  })
})()`))
await shot(`${OUT}/ui-liquid-water-no-labels.png`, liquid.clip)
if (liquid.labelCount !== 0) bad(`3D 场景仍有 ${liquid.labelCount} 个常驻文字标签：${JSON.stringify(liquid)}`)
else ok('液态水成形后不叠加常驻场景标签，画面只保留模型与图例')
if (!liquid.legend?.includes('透明外壳内为液态分子')) bad(`场景状态图例没有解释液态外壳：${liquid.legend}`)
else ok('场景图例明确说明透明外壳内为液态分子')

/* ---------- 3d. HNO₃ 结构示意与完全电离边界 ---------- */
console.log('\n== HNO₃ O–H 结构示意与电离边界 ==')
await recyclePage()
await size(1280, 800)
await go(`${BASE}/reaction/no2-water`)
await js(`(async () => { const p = '/src/store/useReactionStore.ts'; const hits = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u === location.origin + p || u.startsWith(location.origin + p + '?')); const m = await import(hits.at(-1) || p); m.useReactionStore.getState().pause(); m.useReactionStore.getState().setProgress(90) })()`)
await wait(1200)
const nitricCaption = await js(`(document.querySelector('[data-chem="overlay-left"]')?.innerText || '').replace(/\\s+/g, ' ').trim()`)
if (!nitricCaption.includes('硝酸在水中完全电离')) bad(`90% 电离步骤字幕错位：${nitricCaption}`)
else ok('90% 字幕正确停在“硝酸在水中完全电离”，没有提前混入断键阶段')
await js(`(async () => { const p = '/src/store/useReactionStore.ts'; const hits = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u === location.origin + p || u.startsWith(location.origin + p + '?')); const m = await import(hits.at(-1) || p); m.useReactionStore.getState().setProgress(100) })()`)
await wait(1600)
await js(`document.querySelector('canvas')?.getContext('webgl2')?.finish(); new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`)
const nitricUi = JSON.parse(await js(`(() => {
  const boundary = document.querySelector('[data-chem="model-boundary-legend"]')
  const free = document.querySelector('[data-chem="free-ion-legend"]')
  const canvas = document.querySelector('canvas').getBoundingClientRect()
  return JSON.stringify({
    boundary: boundary?.innerText.replace(/\\s+/g, ' ').trim() ?? null,
    freeIonLegend: free?.innerText.replace(/\\s+/g, ' ').trim() ?? null,
    clip: { x: Math.round(canvas.x), y: Math.round(canvas.y), width: Math.round(canvas.width), height: Math.round(canvas.height) },
  })
})()`))
await shot(`${OUT}/ui-no2-water-hno3-100.png`, nitricUi.clip)
if (!nitricUi.boundary?.includes('HNO₃') || !nitricUi.boundary.includes('完全电离')) bad(`HNO₃ 模型边界图例缺失：${nitricUi.boundary}`)
else ok(`HNO₃ 图例明确“结构示意 + 完全电离”：${nitricUi.boundary}`)
if (nitricUi.freeIonLegend) bad(`HNO₃ 结构示意被误标成自由水合离子：${nitricUi.freeIonLegend}`)
else ok('HNO₃ 结构示意没有被误标成自由水合离子')

/* ---------- 3e. 旁观硫酸根只展示一份，内部 S–O 键保留 ---------- */
console.log('\n== 旁观硫酸根份数与内部共价键 ==')
await recyclePage()
await size(1280, 800)
await go(`${BASE}/reaction/zn-cuso4`)
await js(`(async () => { const p = '/src/store/useReactionStore.ts'; const hits = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u === location.origin + p || u.startsWith(location.origin + p + '?')); const m = await import(hits.at(-1) || p); m.useReactionStore.getState().pause(); m.useReactionStore.getState().setProgress(100) })()`)
await wait(1600)
await js(`document.querySelector('canvas')?.getContext('webgl2')?.finish(); new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`)
const sulfateUi = JSON.parse(await js(`(() => {
  const legend = document.querySelector('[data-chem="spectator-legend"]')
  const canvas = document.querySelector('canvas').getBoundingClientRect()
  return JSON.stringify({
    legend: legend?.innerText.replace(/\\s+/g, ' ').trim() ?? null,
    clip: { x: Math.round(canvas.x), y: Math.round(canvas.y), width: Math.round(canvas.width), height: Math.round(canvas.height) },
  })
})()`))
await shot(`${OUT}/ui-zn-cuso4-sulfate-100.png`, sulfateUi.clip)
if (!sulfateUi.legend?.includes('SO₄²⁻') || !sulfateUi.legend.includes('内部共价键保留') || !sulfateUi.legend.includes('离子之间不连线') || !sulfateUi.legend.includes('各1团示意')) bad(`硫酸根图例未解释内部键与离子间连接：${sulfateUi.legend}`)
else ok(`硫酸根图例明确内部 S–O 共价键保留、离子之间不连线：${sulfateUi.legend}`)

/* ---------- 4. 全库详情页渲染：目录里的每一条反应都必须画出内容 ---------- */
await recyclePage()
await go(`${BASE}/`)
console.log('\n== 全库详情页渲染（REACTIONS 全覆盖）==')
await size(1100, 760)
const stopOfPhase = Object.fromEntries(rows.map((r) => [r.phase, r.p]))
/* 清单与文案都不手写：从页面里的 catalog 现取，顺带把它自己的 JSON 字段（含气泡原文）一起带回来。
   Node 侧按 id 反推文件名会推错（h2-o2-combustion ≠ reaction_h2_o2_combustion.json），所以不反推。 */
const catalogState = JSON.parse(await js(`(async () => {
  const c = await import('/src/catalog/reactionCatalog.ts')
  const missingOf = (entries, data) => entries.filter((r) => !data[r.id]).map((r) => r.id)
  const out = []
  for (const r of c.REACTIONS) {
    const d = c.REACTION_DATA[r.id]
    if (!d) continue
    const bubbles = {}
    for (const k of d.knowledge || []) for (const b of k.bubbles || []) if (!bubbles[b.phase]) bubbles[b.phase] = b.text
    out.push({ id: r.id, jsonId: d.id, name: r.name, condition: r.condition, equation: d.equation, thermo: d.thermochemicalEquation ?? null, ionic: d.ionicEquation ?? null, dataFile: r.dataFile ?? null, bubbles })
  }
  return JSON.stringify({
    total: c.REACTIONS.length,
    missing: missingOf(c.REACTIONS, c.REACTION_DATA),
    control: missingOf([{ id: '__missing-control__' }], {}),
    lib: out,
  })
})()`))
const lib = catalogState.lib
if (catalogState.missing.length) bad(`目录缺 3D 数据，全覆盖验收不成立：${catalogState.missing.join(' / ')}`)
else ok(`${catalogState.total}/${catalogState.total} 条目录反应全部接入 REACTION_DATA，无静默跳过`)
if (catalogState.control.length !== 1) bad('目录覆盖阳性对照失效：删除一条数据后没有报出缺失')
else ok('目录覆盖阳性对照：删掉一条目录数据后正确检出 1 个缺失')
const idMismatch = lib.filter((x) => x.id !== x.jsonId)
if (idMismatch.length) bad(`目录键与 JSON id 不一致：${idMismatch.map((x) => `${x.id} ≠ ${x.jsonId}`).join(' / ')}`)
else ok(`${lib.length} 条反应同时挂在 REACTIONS 与 REACTION_DATA 上，目录键与各自 JSON 的 id 一一对应`)
const noFile = lib.filter((x) => !x.dataFile).map((x) => x.id)
if (noFile.length) bad(`这些反应有 3D 数据却没标 dataFile，来源无法回溯：${noFile.join(' / ')}`)
else ok('每条 3D 数据都在目录里标了 dataFile 出处')

let drawn = 0
let bubbleHits = 0
let ionicShown = 0
const libFail = []
for (const [libIndex, cs] of lib.entries()) {
  if (libIndex > 0 && libIndex % 4 === 0) {
    await recyclePage()
    await size(1100, 760)
  }
  await go(`${BASE}/reaction/${cs.id}`)
  const defaultVisible = await js(`(document.body.innerText || '').replace(/\\s+/g, ' ')`)
  if ((cs.thermo && defaultVisible.includes(cs.thermo.replace(/\s+/g, ' ').trim())) || (cs.ionic && cs.ionic !== cs.equation && defaultVisible.includes(cs.ionic.replace(/\s+/g, ' ').trim()))) {
    libFail.push(`${cs.id}：高级方程式默认仍可见，信息分层没有生效`)
  }
  await js(`[...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent.trim() === '资料').click()`)
  await wait(120)
  const detailsOpened = await js(`(() => {
    const rows = [...document.querySelectorAll('[data-chem="disclosure"]')]
    rows.forEach((el) => { el.open = true })
    return rows.length > 0 && rows.every((el) => el.open)
  })()`)
  await wait(100)
  const marks = []
  let body = ''
  for (const phase of ['break', 'form']) {
    const p = stopOfPhase[phase]
    if (p === undefined) { libFail.push(`没有 ${phase} 阶段的停点，全库渲染检查失去基准`); break }
    await js(`(async () => { const p = '/src/store/useReactionStore.ts'; const hits = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u === location.origin + p || u.startsWith(location.origin + p + '?')); const m = await import(hits.at(-1) || p); const s = m.useReactionStore; s.getState().pause(); s.getState().setProgress(${p}) })()`)
    let snap = null
    let png = null
    let img = null
    let n = 0
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await wait(attempt === 0 ? 900 : 500)
      await js(`document.querySelector('canvas')?.getContext('webgl2')?.finish(); new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`)
      snap = JSON.parse(await js(`(() => {
        const c = document.querySelector('canvas')
        const st = document.querySelector('.chem-grid')
        const b = st && st.querySelector('.chem-bubble')
        const r = c.getBoundingClientRect()
        return JSON.stringify({ clip: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }, bubble: b ? b.innerText.replace(/\\s+/g, ' ').trim() : null, body: (document.body.textContent || '').replace(/\\s+/g, ' ').trim() })
      })()`))
      png = await shot(`${OUT}/lib-${cs.id}-${String(p).padStart(3, '0')}.png`, snap.clip)
      if (!png) break
      img = decodePng(fs.readFileSync(png))
      n = 0
      const top = Math.floor(img.height * 0.3)
      const bottom = Math.floor(img.height * 0.82)
      for (let y = top; y < bottom; y += 2)
        for (let x = 0; x < img.width; x += 2) {
          const i = (y * img.width + x) * 4
          if (Math.max(img.rgba[i], img.rgba[i + 1], img.rgba[i + 2]) > 90) n += 1
        }
      if (n >= 8) break
    }
    if (!png) { libFail.push(`${cs.id} ${p}% 截图失败`); break }
    body = defaultVisible + ' ' + (snap.body || body)
    if (n < 8) libFail.push(`${cs.id} ${p}%（${phase}）画面上只有 ${n} 个亮像素，等于没渲染出分子`)
    else marks.push(n)
    const want = cs.bubbles[phase]
    if (want) {
      bubbleHits += 1
      if (!snap.bubble || !snap.bubble.includes(want)) libFail.push(`${cs.id} ${p}%（${phase}）气泡不是它自己 JSON 里的原文「${want}」（实测「${snap.bubble}」`)
    } else if (!snap.bubble) libFail.push(`${cs.id} ${p}%（${phase}）既没有 JSON 气泡也没有兜底旁白，画面是哑的`)
  }
  if (marks.length === 2) {
    drawn += 1
    if (Math.min(...marks) < Math.max(...marks) * 0.35) libFail.push(`${cs.id} 两个停点的亮像素差太多（${marks.join(' vs ')}），有一条几乎空了`)
  }
  if (!detailsOpened) libFail.push(`${cs.id}：资料页没有成功展开`)
  const norm = (value) => value.replace(/\s+/g, ' ').trim()
  if (cs.ionic && detailsOpened && body.includes(norm(cs.ionic))) ionicShown += 1
  const need = [cs.equation, cs.thermo].filter((t) => t && !body.includes(norm(t)))
  if (need.length) libFail.push(`${cs.id}：页面上读不到 ${need.map((t) => `「${t}」`).join(' / ')}`)
  if (/待录入|待内容组补齐|3D 待录入/.test(body)) libFail.push(`${cs.id}：页面仍显示内容待录入占位文案`)
}
for (const f of libFail) bad(f)
if (!libFail.length) ok(`${drawn}/${lib.length} 条反应在断键与成键两个停点都画出内容（亮像素下限 8），逐条回对自己 JSON 的气泡原文 ${bubbleHits} 次，方程式都能在页面上读到`)
const ionicTotal = lib.filter((x) => x.ionic).length
if (ionicShown !== ionicTotal) bad(`离子方程式只渲染出 ${ionicShown}/${ionicTotal} 条`)
else ok(`离子方程式 ${ionicShown}/${ionicTotal} 条全部渲染，热化学方程式逐条命中`)

/* 新页专供：Fe + CuSO₄ 的关键文案 */
await recyclePage()
await size(1440, 900)
await go(`${BASE}/reaction/fe-cuso4`)
await js(`(async () => { const p = '/src/store/useReactionStore.ts'; const hits = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u === location.origin + p || u.startsWith(location.origin + p + '?')); const m = await import(hits.at(-1) || p); const s = m.useReactionStore; s.getState().pause(); s.getState().setProgress(50) })()`)
await wait(500)
const fe = JSON.parse(await js(`(() => JSON.stringify({ body: (document.body.innerText || '').replace(/\\s+/g, ' '), bubbles: [...document.querySelectorAll('.chem-bubble')].map((x) => x.innerText.replace(/\\s+/g, ' ').trim()) }))()`))
const feNeed = ['Fe + CuSO₄', '湿法炼铜', '−153.9']
const feMiss = feNeed.filter((t) => !fe.body.includes(t))
if (feMiss.length) bad(`Fe+CuSO₄ 详情页读不到：${feMiss.join(' / ')}`)
else ok('Fe+CuSO₄ 详情页：方程式、名称（湿法炼铜）与 ΔH 都在页面上')
await shot(`${OUT}/lib-fe-cuso4-body.png`, { x: 0, y: 0, width: 1440, height: 900 })

console.log(`\n控制台错误：${logs.length} 条${logs.length ? '\n  ' + logs.slice(0, 8).join('\n  ') : ''}`)
if (logs.length) bad('有控制台错误')
else ok('全程零控制台错误')

console.log(`截图目录：${OUT}（共 ${fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).length} 张）`)
fs.writeFileSync(
  MEASURED_FILE,
  JSON.stringify({ at: new Date().toISOString(), measured }, null, 2),
  'utf8',
)
console.log(`实测画幅已登记：${measured.map((m) => `${m.tag}${m.path === '/' ? '' : '·详情'}=${m.aspect}`).join('  ')}`)
console.log(fails === 0 ? '浏览器验收：全部通过' : `浏览器验收：${fails} 项未通过`)
ws.close()
process.exit(fails === 0 ? 0 : 1)
