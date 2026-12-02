import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.CHEMVIZ_BASE ?? 'http://localhost:5182'
const PORT = Number(process.env.CHEMVIZ_CDP_PORT ?? 9335)
const OUT = path.join(ROOT, 'scripts', 'evidence')
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true })
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
const page = target.find((entry) => entry.type === 'page') ?? await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json()
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))
let mid = 0
const pending = new Map()
const errors = []
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const request = pending.get(message.id)
    clearTimeout(request.timer)
    pending.delete(message.id)
    request.resolve(message)
  }
  if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
  if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map((arg) => arg.value ?? arg.description).join(' '))
})
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++mid
  const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timeout`)) }, 60000)
  pending.set(id, { resolve, timer })
  ws.send(JSON.stringify({ id, method, params }))
})
const js = async (expression) => {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (response.result?.exceptionDetails) throw new Error(JSON.stringify(response.result.exceptionDetails).slice(0, 500))
  return response.result?.result?.value
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const fails = []
const check = (condition, message) => { if (!condition) fails.push(message) }
await send('Runtime.enable')
await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: `${BASE}/knowledge` })
for (let attempt = 0; attempt < 100; attempt += 1) {
  if (await js(`document.readyState === 'complete' && !!document.querySelector('[data-chem="process-stage"]')`)) break
  await wait(100)
}
await wait(400)
const live = JSON.parse(await js(`(async () => {
  const m = await import('/src/catalog/reactionProcessCatalog.ts')
  const r = await import('/src/catalog/reactionCatalog.ts')
  return JSON.stringify({
    reactions: m.REACTION_PROCESSES.length,
    chapters: m.PROCESS_CHAPTERS.length,
    tracks: m.PROCESS_TRACKS.length,
    data: Object.keys(r.REACTION_DATA).length,
    missingChapters: m.REACTION_PROCESSES.filter((p) => !p.chapters.length).map((p) => p.entry.id),
  })
})()`))
check(live.reactions === 40, `反应过程数 ${live.reactions} != 40`)
check(live.data === 40, `3D 数据数 ${live.data} != 40`)
check(live.tracks === 6, `过程轨道数 ${live.tracks} != 6`)
check(!live.missingChapters.length, `无教材章节映射：${live.missingChapters.join(',')}`)
for (let attempt = 0; attempt < 100; attempt += 1) {
  if (await js(`document.querySelectorAll('[data-chem="process-reaction"]').length === 40`)) break
  await wait(100)
}
const buttonCount = await js(`document.querySelectorAll('[data-chem="process-reaction"]').length`)
check(buttonCount === 40, `反应列表 ${buttonCount} != 40`)
check(await js(`document.querySelectorAll('[data-chem="phase-step"]').length === 6`), '六阶段轨道未渲染')
const sideLayout = await js(`(() => { const player = document.querySelector('[data-chem="process-player"]').getBoundingClientRect(); const insights = document.querySelector('[data-chem="process-insights"]').getBoundingClientRect(); return { sideBySide: insights.left >= player.right - 2, playerWidth: Math.round(player.width), insightsWidth: Math.round(insights.width) } })()`)
check(sideLayout.sideBySide, '宽屏下3D舞台与观察卡片未左右分栏')
check(sideLayout.playerWidth > 700 && sideLayout.insightsWidth >= 280, `宽屏分栏宽度异常 ${JSON.stringify(sideLayout)}`)
const auxiliaryFigureRemoved = await js(`!document.body.innerText.includes('展开教材知识辅助图')`)
check(auxiliaryFigureRemoved, '教材知识辅助图区块仍存在')
const conditionTagsRemoved = await js(`document.querySelectorAll('[data-chem="process-player"] [data-chem="overlay-right"], [data-chem="process-player"] [data-chem="condition-open"]').length === 0`)
check(conditionTagsRemoved, '过程页播放器仍显示条件 chip 或边缘标签')
const verticalLayout = await js(`(() => {
  const stage = document.querySelector('[data-chem="process-stage"]').getBoundingClientRect()
  const controls = document.querySelector('[role="slider"]').closest('.shrink-0').getBoundingClientRect()
  const player = document.querySelector('[data-chem="process-player"]').getBoundingClientRect()
  const canvas = document.querySelector('[data-chem="process-player"] canvas').getBoundingClientRect()
  return { bottomGap: Math.round(stage.bottom - controls.bottom), playerHeight: Math.round(player.height), canvasHeight: Math.round(canvas.height) }
})()`)
check(verticalLayout.bottomGap <= 24, `阶段面板底部空档过大 ${JSON.stringify(verticalLayout)}`)
check(verticalLayout.playerHeight >= 500, `3D舞台高度异常 ${JSON.stringify(verticalLayout)}`)
check(verticalLayout.canvasHeight >= verticalLayout.playerHeight - 4, `3D Canvas未撑满播放器 ${JSON.stringify(verticalLayout)}`)

const trackCounts = JSON.parse(await js(`(async () => {
  const m = await import('/src/catalog/reactionProcessCatalog.ts')
  const result = {}
  for (const track of m.PROCESS_TRACKS) {
    const button = [...document.querySelectorAll('[data-chem="process-track"]')].find((node) => node.textContent.includes(track.label))
    if (!button) { result[track.key] = { shown: -1, expected: m.REACTION_PROCESSES.filter((process) => process.track === track.key).length }; continue }
    button.click()
    await new Promise((resolve) => setTimeout(resolve, 120))
    result[track.key] = {
      shown: document.querySelectorAll('[data-chem="process-reaction"]').length,
      expected: m.REACTION_PROCESSES.filter((process) => process.track === track.key).length,
    }
  }
  document.querySelector('[data-chem="process-track"]')?.click()
  await new Promise((resolve) => setTimeout(resolve, 120))
  return JSON.stringify(result)
})()`))
for (const [track, value] of Object.entries(trackCounts)) check(value.shown === value.expected, `${track} 筛选 ${value.shown} != ${value.expected}`)

const chapterCount = await js(`document.querySelectorAll('[data-chem="process-chapter"]')[1].click(), new Promise(resolve => setTimeout(() => resolve(document.querySelectorAll('[data-chem="process-reaction"]').length), 150))`)
check(chapterCount > 0 && chapterCount < 40, `章节筛选异常 ${chapterCount}`)
await js(`document.querySelectorAll('[data-chem="process-chapter"]')[0].click()`)
await wait(150)

const setSearch = (value) => js(`(() => {
  const input = document.querySelector('[data-chem="process-search"]')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)})
  input.dispatchEvent(new Event('input', { bubbles: true }))
})()`)
await setSearch('电解水')
await wait(150)
const positive = await js(`document.querySelectorAll('[data-chem="process-reaction"]').length`)
check(positive > 0, '“电解水”阳性搜索无结果')
await setSearch('不存在反应ZXQQ')
await wait(150)
const negative = await js(`document.querySelectorAll('[data-chem="process-reaction"]').length`)
check(negative === 0, `阴性搜索应0条，实测${negative}`)
await setSearch('')
await wait(150)

const phaseClicks = []
const phaseStops = [20, 35, 50, 70, 80, 100]
for (let index = 0; index < 6; index += 1) {
  await js(`document.querySelectorAll('[data-chem="phase-step"]')[${index}].click()`)
  await wait(150)
  const row = await js(`(() => {
    const buttons = [...document.querySelectorAll('[data-chem="phase-step"]')]
    const slider = document.querySelector('[role="slider"]')
    const caption = document.querySelector('[data-chem="process-player"] [data-chem="overlay-left"]')
    const rects = buttons.map((button) => button.getBoundingClientRect())
    return {
      active: buttons.findIndex((button) => button.getAttribute('aria-pressed') === 'true') + 1,
      progress: slider.getAttribute('aria-valuenow'),
      control: slider.getAttribute('aria-valuetext'),
      caption: caption?.innerText.split('\\n')[0] ?? '',
      guide: document.querySelector('[data-chem="phase-guide"]')?.innerText ?? '',
      label: buttons[${index}]?.innerText.replace(/^\\d+/, '').trim() ?? '',
      aligned: rects.every((rect) => Math.abs(rect.top - rects[0].top) < 0.5 && Math.abs(rect.height - rects[0].height) < 0.5),
      overflow: buttons.some((button) => button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1),
    }
  })()`)
  phaseClicks.push(row)
  check(row.active === index + 1, `点击阶段${index + 1}后高亮阶段${row.active}`)
  check(row.progress === String(phaseStops[index]), `点击阶段${index + 1}应到${phaseStops[index]}%，实测${row.progress}%`)
  check(row.control.includes(row.label) && row.caption.includes(`阶段 ${index + 1}/6 · ${row.label}`), `阶段${index + 1}的字幕/控制条不一致：${JSON.stringify(row)}`)
  check(!!row.guide, `阶段${index + 1}观察点为空`)
  check(row.aligned, `阶段${index + 1}按钮行发生错位`)
  check(!row.overflow, `阶段${index + 1}按钮文字被裁切`)
}
const phase4Progress = phaseClicks[3].progress
await js(`[...document.querySelectorAll('button')].find((button) => button.textContent.includes('播放'))?.click()`)
await wait(300)

const overflow = await js(`document.documentElement.scrollWidth > window.innerWidth`)
check(!overflow, '反应过程页横向溢出')

const representatives = JSON.parse(await js(`(async () => {
  const m = await import('/src/catalog/reactionProcessCatalog.ts')
  return JSON.stringify(m.PROCESS_TRACKS.map((track) => {
    const process = m.REACTION_PROCESSES.find((item) => item.track === track.key)
    return { track: track.key, id: process.entry.id, title: process.entry.name }
  }))
})()`))
const rendered = []
for (const item of representatives) {
  await send('Page.navigate', { url: `${BASE}/knowledge?reaction=${item.id}` })
  let title = ''
  for (let attempt = 0; attempt < 100; attempt += 1) {
    title = await js(`document.querySelector('[data-chem="process-title"]')?.textContent ?? ''`)
    if (title === item.title && await js(`!!document.querySelector('[data-chem="process-player"] canvas')`)) break
    await wait(100)
  }
  if (title !== item.title) rendered.push(`${item.id}: title`)
  if (!await js(`!!document.querySelector('[data-chem="process-player"] canvas')`)) rendered.push(`${item.id}: canvas`)
  if (!await js(`!!document.querySelector('[data-chem="process-equation"]')?.textContent`)) rendered.push(`${item.id}: equation`)
}
check(!rendered.length, `代表反应渲染失败：${rendered.slice(0, 8).join(' | ')}`)

const ionThermal = JSON.parse(await js(`(async () => {
  const [{ buildTracks }, { reactionDataOf }] = await Promise.all([
    import('/src/animation/reactionTracks.ts'),
    import('/src/catalog/reactionCatalog.ts'),
  ])
  const neutralization = buildTracks(reactionDataOf('hcl-naoh-neutralization')).atoms
  const precipitation = buildTracks(reactionDataOf('cuso4-naoh')).atoms
  const sulfate = precipitation.filter((atom) => atom.speciesFormula === 'SO4-2' && atom.thermal)
  const sulfateGroups = [...new Set(sulfate.map((atom) => atom.thermal.group))]
  const backgrounds = (atoms) => {
    const groupsPerFormula = new Map()
    for (const atom of atoms.filter((item) => item.key.includes(':bg-'))) {
      const key = \`\${atom.speciesFormula}:\${atom.charge ?? 0}\`
      const set = groupsPerFormula.get(key) ?? new Set()
      set.add(atom.thermal ? atom.thermal.group : atom.key)
      groupsPerFormula.set(key, set)
    }
    return [...groupsPerFormula].filter(([, set]) => set.size > 1).map(([key, set]) => \`\${key} → \${set.size} 团\`)
  }
  return JSON.stringify({
    neutralizationIons: neutralization.filter((atom) => atom.thermal).length,
    neutralizationGroups: new Set(neutralization.filter((atom) => atom.thermal).map((atom) => atom.thermal.group)).size,
    waterHasThermal: neutralization.some((atom) => atom.speciesFormula === 'H2O' && atom.thermal),
    sulfateAtoms: sulfate.length,
    sulfateGroups: sulfateGroups.length,
    sulfateGroupSizes: sulfateGroups.map((group) => sulfate.filter((atom) => atom.thermal.group === group).length),
    duplicatedFormulas: [...backgrounds(neutralization), ...backgrounds(precipitation)],
  })
})()`))
// 2026-11-30 起旁观离子按「化学式 + 净电荷」各画 1 团结构示意，真实份数只写在图例里
check(ionThermal.neutralizationIons === 2, `中和终态旁观离子应各留 1 团（Na⁺ + Cl⁻ 共 2 颗），实测 ${ionThermal.neutralizationIons} 颗`)
check(ionThermal.neutralizationGroups === 2, `中和终态两种离子各有独立热运动组，实测 ${ionThermal.neutralizationGroups} 组`)
check(!ionThermal.waterHasThermal, '中性水分子不应被标成离子热运动')
check(ionThermal.sulfateAtoms === 5 && ionThermal.sulfateGroups === 1 && ionThermal.sulfateGroupSizes.every((size) => size === 5), `反应物与生成物的硫酸根应并成 1 团 5 原子整体热运动：${JSON.stringify(ionThermal)}`)
check(!ionThermal.duplicatedFormulas.length, `同化学式同电荷的旁观离子被画成多团：${ionThermal.duplicatedFormulas.join('、')}`)

await send('Page.navigate', { url: `${BASE}/knowledge?reaction=hcl-naoh-neutralization` })
for (let attempt = 0; attempt < 100; attempt += 1) {
  if (await js(`document.readyState === 'complete' && !!document.querySelector('[data-chem="process-player"] canvas') && document.querySelector('[data-chem="process-title"]')?.textContent.includes('盐酸与氢氧化钠')`)) break
  await wait(100)
}
await js(`(async () => {
  const { useReactionStore } = await import('/src/store/useReactionStore.ts')
  useReactionStore.getState().pause()
  useReactionStore.getState().setProgress(100)
})()`)
await wait(700)
const pausedProgress = await js(`document.querySelector('[role="slider"]').getAttribute('aria-valuenow')`)
check(pausedProgress === '100', `电离终态验收进度应停在100%，实测${pausedProgress}%`)
const spectatorLegend = await js(`document.querySelector('[data-chem="spectator-legend"]')?.textContent ?? ''`)
const legendItems = spectatorLegend.replace(/^旁观离子\s*/, '').split(' · ')[0].split(' / ')
check(spectatorLegend.includes('各1团示意') && legendItems.length === 2 && new Set(legendItems).size === 2,
  `旁观离子图例应各写一次并标注单团示意：${spectatorLegend || '（页面缺少 spectator-legend）'}`)
const playerClip = JSON.parse(await js(`(() => {
  const box = document.querySelector('[data-chem="process-player"]').getBoundingClientRect()
  return JSON.stringify({ x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height), scale: 1 })
})()`))
const thermalShotA = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, clip: playerClip })
await wait(500)
const thermalShotB = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, clip: playerClip })
const thermalBufferA = Buffer.from(thermalShotA.result.data, 'base64')
const thermalBufferB = Buffer.from(thermalShotB.result.data, 'base64')
fs.writeFileSync(path.join(OUT, 'shots', 'ion-thermal-paused-a.png'), thermalBufferA)
fs.writeFileSync(path.join(OUT, 'shots', 'ion-thermal-paused-b.png'), thermalBufferB)
check(!thermalBufferA.equals(thermalBufferB), '暂停在100%时电离终态画面完全静止，自由离子热运动未生效')

await send('Page.navigate', { url: `${BASE}/knowledge` })
for (let attempt = 0; attempt < 80; attempt += 1) {
  if (await js(`document.readyState === 'complete' && !!document.querySelector('[data-chem="process-stage"]')`)) break
  await wait(100)
}
await wait(300)
const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
fs.writeFileSync(path.join(OUT, 'shots', 'reaction-process.png'), Buffer.from(screenshot.result.data, 'base64'))
check(!errors.length, `控制台错误：${errors.slice(0, 3).join(' | ')}`)
const report = { checkedAt: new Date().toISOString(), live, renderedReactions: representatives.length, renderedTracks: representatives.map((item) => item.track), trackCounts, chapterFilterCount: chapterCount, positiveSearch: positive, negativeSearch: negative, phase4Progress, phaseClicks, sideLayout, verticalLayout, auxiliaryFigureRemoved, conditionTagsRemoved, ionThermal, pausedIonMotion: !thermalBufferA.equals(thermalBufferB), consoleErrors: errors, fails, passed: fails.length === 0 }
fs.writeFileSync(path.join(OUT, 'reaction-process-ui-audit.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
console.log(JSON.stringify(report, null, 2))
ws.close()
if (!report.passed) process.exitCode = 1
