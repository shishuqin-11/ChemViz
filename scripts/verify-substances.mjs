import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const evidence = path.join(root, 'scripts', 'evidence')
const catalogSource = fs.readFileSync(path.join(root, 'src', 'catalog', 'reactionCatalog.ts'), 'utf8')
const reactionIds = new Set([...catalogSource.matchAll(/id:\s*'([^']+)'/g)].map((match) => match[1]))
const key = (formula) => formula
  .replace(/[\s·^]/g, '')
  .replace(/([+-])(\d+)$/g, (_, sign, magnitude) => magnitude === '1' ? sign : `${magnitude}${sign}`)
const errors = []

async function readViaEsbuild() {
  const esbuild = await import('esbuild')
  const result = await esbuild.build({
    stdin: {
      contents: `import { SUBSTANCES_LIBRARY, PERIODIC_ELEMENTS } from './src/catalog/substanceCatalog.ts'; import { REACTION_DATA } from './src/catalog/reactionCatalog.ts'; import { ELEMENT_SYMBOLS } from './src/engine/elements.ts'; export default { items: SUBSTANCES_LIBRARY, reactions: Object.values(REACTION_DATA), elements: PERIODIC_ELEMENTS, engineSymbols: ELEMENT_SYMBOLS }`,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    alias: { '@': path.join(root, 'src') },
    logLevel: 'silent',
  })
  const module = await import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`)
  return module.default
}

const { items: records, reactions, elements: elementSeeds, engineSymbols } = await readViaEsbuild()
const formulas = new Set(records.map((item) => key(item.formula)))
const reactionFormulas = new Set()
const ids = new Set()
const elements = new Set(records.filter((item) => item.kind === 'element').map((item) => item.formula))
for (const item of records) {
  const prefix = `${item.id}: `
  if (ids.has(item.id)) errors.push(`${prefix}id 重复`)
  ids.add(item.id)
  if (!item.name || !item.formula || !item.state || !item.category) errors.push(`${prefix}基础字段缺失`)
  if (!Array.isArray(item.molecule?.atoms) || !item.molecule.atoms.length) errors.push(`${prefix}没有原子数据`)
  if (!Array.isArray(item.molecule?.bonds)) errors.push(`${prefix}没有键数组`)
  const atomIds = new Set(item.molecule.atoms.map((atom) => atom.id))
  for (const bond of item.molecule.bonds) for (const atom of bond.atoms) if (!atomIds.has(atom)) errors.push(`${prefix}键 ${bond.id} 引用不存在原子 ${atom}`)
  const counts = new Map()
  for (const atom of item.molecule.atoms) counts.set(atom.element, (counts.get(atom.element) ?? 0) + 1)
  for (const part of item.composition) if (counts.get(part.element) !== part.count) errors.push(`${prefix}组成 ${part.element} 与原子表不一致`)
  for (const id of item.relatedReactionIds) if (!reactionIds.has(id)) errors.push(`${prefix}关联反应 ${id} 不存在`)
}
if (elementSeeds.length !== 118) errors.push(`元素周期表 ${elementSeeds.length} != 118`)
elementSeeds.forEach((element, index) => {
  if (element.atomicNumber !== index + 1) errors.push(`${element.symbol}: 原子序数不连续`)
  if (element.shells.reduce((sum, count) => sum + count, 0) !== element.atomicNumber) errors.push(`${element.symbol}: 中性原子电子数 != 原子序数`)
  const orbitalShells = Array.from({ length: 7 }, () => 0)
  for (const match of element.electronConfiguration.matchAll(/([1-7])([spdf])(\d+)/g)) orbitalShells[Number(match[1]) - 1] += Number(match[3])
  while (orbitalShells.length && orbitalShells.at(-1) === 0) orbitalShells.pop()
  if (orbitalShells.join(',') !== element.shells.join(',')) errors.push(`${element.symbol}: 电子排布式与电子层计数不一致`)
  element.shells.forEach((count, shellIndex) => {
    if (count > 2 * (shellIndex + 1) ** 2) errors.push(`${element.symbol}: 第 ${shellIndex + 1} 层超过理论容量`)
  })
  for (const ion of element.commonIons) {
    if (ion.shells.reduce((sum, count) => sum + count, 0) !== element.atomicNumber - ion.charge) errors.push(`${ion.label}: 离子电子数与电荷不一致`)
    ion.shells.forEach((count, shellIndex) => {
      if (count > 2 * (shellIndex + 1) ** 2) errors.push(`${ion.label}: 第 ${shellIndex + 1} 层超过理论容量`)
    })
  }
})
for (const symbol of engineSymbols) if (!elements.has(symbol)) errors.push(`元素 ${symbol} 未进入物质库`)
for (const element of elementSeeds) {
  if (!elements.has(element.symbol)) errors.push(`周期表元素 ${element.symbol} 未进入物质库`)
  if (!engineSymbols.includes(element.symbol)) errors.push(`周期表元素 ${element.symbol} 未进入全局配色表`)
}
for (const reaction of reactions) {
  for (const species of [...reaction.reactants, ...reaction.products]) {
    reactionFormulas.add(key(species.molecule.formula))
    if (!formulas.has(key(species.molecule.formula))) errors.push(`${reaction.id}: 物种 ${species.molecule.formula} 未进入物质库`)
  }
}
const benzene = records.find((item) => item.formula === 'C6H6')
if (!benzene || benzene.molecule.atoms.length !== 12 || benzene.molecule.bonds.length !== 12) errors.push('苯环必须包含6个C、6个H和12条键')
const report = {
  checkedAt: new Date().toISOString(),
  records: records.length,
  elements: elements.size,
  periods: [...new Set(elementSeeds.map((element) => element.period))].length,
  families: [...new Set(elementSeeds.map((element) => element.family))].length,
  ionExamples: elementSeeds.reduce((sum, element) => sum + element.commonIons.length, 0),
  predictedElements: elementSeeds.filter((element) => element.dataStatus === 'predicted').length,
  reactionSpeciesFormulas: reactionFormulas.size,
  reactionCount: reactions.length,
  benzene: benzene ? { atoms: benzene.molecule.atoms.length, bonds: benzene.molecule.bonds.length } : null,
  errors,
  passed: errors.length === 0,
}
fs.writeFileSync(path.join(evidence, 'substance-audit.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
console.log(JSON.stringify(report, null, 2))
if (!report.passed) process.exitCode = 1
