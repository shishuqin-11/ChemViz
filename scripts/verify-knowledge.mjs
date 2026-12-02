import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const evidence = path.join(root, 'scripts', 'evidence')
const files = [
  'knowledge-01-08.json', 'knowledge-09-15.json', 'knowledge-16-22.json',
  'knowledge-23-29.json', 'knowledge-30-37.json', 'knowledge-38-45.json',
]
const errors = []
const expectedMinimum = {
  1: 12, 2: 7, 3: 18, 4: 30, 5: 14, 6: 6, 7: 12, 8: 8, 9: 19, 10: 7,
  11: 10, 12: 4, 13: 3, 14: 7, 15: 6, 16: 12, 17: 5, 18: 14, 19: 3, 20: 6,
  21: 4, 22: 12, 23: 10, 24: 6, 25: 7, 26: 8, 27: 9, 28: 2, 29: 16, 30: 15,
  31: 12, 32: 4, 33: 4, 34: 5, 35: 5, 36: 4, 37: 5, 38: 2, 39: 6, 40: 5,
  41: 5, 42: 6, 43: 5, 44: 8, 45: 12,
}
const chapterPages = {
  1: [1], 2: [1, 2], 3: [2], 4: [2, 3, 4], 5: [4, 5, 6, 7], 6: [6, 7], 7: [7, 8], 8: [7, 8, 9],
  9: [9], 10: [10], 11: [10], 12: [10], 13: [10], 14: [10], 15: [10], 16: [11],
  17: [11], 18: [11], 19: [11], 20: [11, 12], 21: [12], 22: [12], 23: [12, 13, 14],
  24: [14], 25: [14], 26: [14], 27: [15], 28: [15], 29: [15, 16, 17], 30: [17, 18],
  31: [18, 19], 32: [19], 33: [19], 34: [20], 35: [20], 36: [20], 37: [20], 38: [20],
  39: [20, 21], 40: [21], 41: [21], 42: [21], 43: [21, 22], 44: [22, 23], 45: [24],
}
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'knowledge', file), 'utf8'))
const items = files.flatMap(readJson)
const pdf = JSON.parse(fs.readFileSync(path.join(evidence, 'high-school-pdf-pages.json'), 'utf8'))
const reactionSource = fs.readFileSync(path.join(root, 'src', 'catalog', 'reactionCatalog.ts'), 'utf8')
const reactionIds = new Set([...reactionSource.matchAll(/id:\s*'([^']+)'/g)].map((match) => match[1]))
const normalize = (text) => String(text).replace(/[\s·•．。，,；;：:“”‘’'"（）()【】\[\]<>《》—\-=+↑↓⇌→△]/g, '').toLowerCase()
const ids = new Set()
const chapters = new Map()
const pages = new Set()
const visualTypes = new Map()

for (const item of items) {
  const prefix = `${item.id}: `
  if (!/^k\d{2}-[a-z]\d{2,}$/.test(item.id)) errors.push(`${prefix}id 格式无效`)
  if (ids.has(item.id)) errors.push(`${prefix}id 重复`)
  ids.add(item.id)
  if (!Number.isInteger(item.chapter) || item.chapter < 1 || item.chapter > 45) errors.push(`${prefix}章节超出 1—45`)
  if (!item.chapterTitle || !item.title || !item.summary) errors.push(`${prefix}缺少标题或摘要`)
  if (!Array.isArray(item.tags) || !item.tags.length) errors.push(`${prefix}缺少标签`)
  const page = pdf.pages.find((entry) => entry.page === item.source?.page)
  if (!page) errors.push(`${prefix}来源页码不存在`)
  else {
    pages.add(page.page)
    const excerpt = normalize(item.source.excerpt ?? '')
    if (excerpt.length < 3) errors.push(`${prefix}原文定位摘要过短`)
    else if (!chapterPages[item.chapter]?.includes(page.page)) errors.push(`${prefix}页码 ${page.page} 不属于第 ${item.chapter} 章`)
  }
  const visual = item.visual
  const allowed = new Set(['concept', 'comparison', 'color', 'formula', 'reaction', 'flow', 'chart', 'experiment', 'periodic', 'molecule'])
  if (!allowed.has(visual?.type)) errors.push(`${prefix}可视化类型无效`)
  const payloads = [visual?.nodes?.length, visual?.steps?.length, visual?.equations?.length, visual?.series?.length, visual?.reactionIds?.length].filter(Boolean)
  if (!payloads.length) errors.push(`${prefix}没有可视化内容`)
  for (const id of visual?.reactionIds ?? []) if (!reactionIds.has(id)) errors.push(`${prefix}关联反应 ${id} 不存在`)
  visualTypes.set(visual.type, (visualTypes.get(visual.type) ?? 0) + 1)
  if (!chapters.has(item.chapter)) chapters.set(item.chapter, { title: item.chapterTitle, count: 0, pages: new Set() })
  const chapter = chapters.get(item.chapter)
  chapter.count += 1
  chapter.pages.add(item.source.page)
  if (chapter.title !== item.chapterTitle) errors.push(`${prefix}同章标题不一致`)
}

for (let chapter = 1; chapter <= 45; chapter += 1) {
  if (!chapters.has(chapter)) errors.push(`第 ${chapter} 章没有条目`)
  else {
    const data = chapters.get(chapter)
    if (data.count < expectedMinimum[chapter]) errors.push(`第 ${chapter} 章仅 ${data.count} 条，少于原文拆解下限 ${expectedMinimum[chapter]}`)
    const heading = normalize(data.title.replace(/^[一二三四五六七八九十]+、/, ''))
    if (heading.length > 2 && !normalize(pdf.pages.map((page) => page.text).join('\n')).includes(heading)) errors.push(`第 ${chapter} 章标题无法在 PDF 原文定位`)
  }
}
for (let page = 1; page <= pdf.pageCount; page += 1) if (!pages.has(page)) errors.push(`PDF 第 ${page} 页没有条目引用`)

const report = {
  checkedAt: new Date().toISOString(),
  source: { file: '高中知识点大全.pdf', sha256: '', pageCount: pdf.pageCount, extractedCharacters: pdf.pages.reduce((sum, page) => sum + page.text.length, 0) },
  files: files.length,
  items: items.length,
  chapters: [...chapters.entries()].sort(([a], [b]) => a - b).map(([number, data]) => ({ number, title: data.title, items: data.count, pages: [...data.pages].sort((a, b) => a - b) })),
  coveredPages: [...pages].sort((a, b) => a - b),
  visualTypes: Object.fromEntries([...visualTypes.entries()].sort()),
  reactionReferences: items.reduce((sum, item) => sum + (item.visual.reactionIds?.length ?? 0), 0),
  errors,
  passed: errors.length === 0,
}
const crypto = await import('node:crypto')
const pdfPath = path.resolve(root, '..', '高中知识点大全.pdf')
report.source.sha256 = crypto.createHash('sha256').update(fs.readFileSync(pdfPath)).digest('hex')
fs.writeFileSync(path.join(evidence, 'knowledge-audit.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
const summary = [
  `ChemViz 高中知识全覆盖审计`,
  `PDF：${report.source.pageCount} 页 / ${report.source.extractedCharacters} 字符 / SHA256 ${report.source.sha256}`,
  `数据：${report.files} 个分卷 / ${items.length} 个知识点 / ${chapters.size} 章 / ${pages.size} 页有来源`,
  `可视化：${JSON.stringify(report.visualTypes)}`,
  `关联反应：${report.reactionReferences} 次引用`,
  `结果：${report.passed ? 'PASS' : 'FAIL'} / ${errors.length} 个错误`,
  ...errors.map((error) => `- ${error}`),
].join('\n')
fs.writeFileSync(path.join(evidence, 'knowledge-audit.txt'), `${summary}\n`, 'utf8')
console.log(summary)
if (!report.passed) process.exitCode = 1
