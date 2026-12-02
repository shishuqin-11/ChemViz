import elementsJson from '@/data/substances/elements.json'
import benzeneJson from '@/data/substances/benzene.json'
import hydrogenJson from '@/data/molecules/hydrogen.json'
import oxygenJson from '@/data/molecules/oxygen.json'
import nitrogenJson from '@/data/molecules/nitrogen.json'
import waterJson from '@/data/water.json'
import { REACTIONS, REACTION_DATA, SUBSTANCES, reactionDataOf } from '@/catalog/reactionCatalog'
import type { MatterState, ReactionData } from '@/types/reaction'
import type { MoleculeData } from '@/types/molecule'
import type { ElementSeed } from '@/types/element'

export type SubstanceCategory = '元素原子' | '非金属单质' | '金属单质' | '化合物' | '有机物' | '离子' | '单原子物质'
export type SubstanceSource = 'reaction-data' | 'standalone' | 'element-table'

export interface SubstanceRecord {
  id: string
  kind: 'element' | 'substance'
  name: string
  formula: string
  category: SubstanceCategory
  state: MatterState
  observedStates: MatterState[]
  color: string
  appearance: string
  description: string
  composition: { element: string; count: number }[]
  geometry: string
  tags: string[]
  source: SubstanceSource
  relatedReactionIds: string[]
  molecule: MoleculeData
  element?: ElementSeed
}

export const PERIODIC_ELEMENTS = elementsJson as ElementSeed[]

export const STATE_LABEL: Record<MatterState, string> = { s: '固态', l: '液态', g: '气态', aq: '水溶液' }
const elementSeeds = PERIODIC_ELEMENTS
const benzene = benzeneJson as unknown as MoleculeData
const formulaKey = (formula: string) => formula
  .replace(/[\s·^]/g, '')
  .replace(/([+-])(\d+)$/g, (_, sign: string, magnitude: string) => magnitude === '1' ? sign : `${magnitude}${sign}`)
const substanceMeta = new Map(Object.entries(SUBSTANCES).map(([formula, info]) => [formulaKey(formula), info]))
const formulaId = (formula: string) => {
  const key = formulaKey(formula)
  const slug = key.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ion'
  const hash = [...key].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7).toString(36)
  return `substance-${slug}-${hash}`
}

function compositionOf(molecule: MoleculeData) {
  const counts = new Map<string, number>()
  for (const atom of molecule.atoms) counts.set(atom.element, (counts.get(atom.element) ?? 0) + 1)
  return [...counts.entries()].map(([element, count]) => ({ element, count }))
}

function categoryOf(molecule: MoleculeData): SubstanceCategory {
  if ((molecule.netCharge ?? 0) !== 0) return '离子'
  if (molecule.atoms.length === 1) return '单原子物质'
  const elements = new Set(molecule.atoms.map((atom) => atom.element))
  if (elements.size === 1) return '非金属单质'
  if (elements.has('C') && elements.has('H')) return '有机物'
  return '化合物'
}

function geometryOf(molecule: MoleculeData) {
  if (molecule.bondAngleDegrees !== undefined) return `特征键角 ${molecule.bondAngleDegrees}°`
  if (molecule.atoms.length === 1) return '单原子模型'
  if (!molecule.bonds.length) return '无键原子集合'
  return molecule.bonds.some((bond) => bond.style === 'dashed') ? '含离子键或配位键虚线' : '球棍结构模型'
}

const derived = new Map<string, SubstanceRecord>()
for (const reaction of Object.values(REACTION_DATA) as ReactionData[]) {
  for (const species of [...reaction.reactants, ...reaction.products]) {
    const key = formulaKey(species.molecule.formula)
    const existing = derived.get(key)
    if (existing) {
      if (!existing.observedStates.includes(species.state)) existing.observedStates.push(species.state)
      if (!existing.relatedReactionIds.includes(reaction.id)) existing.relatedReactionIds.push(reaction.id)
      if (species.color && !existing.color.includes(species.color)) existing.color = `${existing.color} / ${species.color}`
      continue
    }
    const info = substanceMeta.get(key)
    derived.set(key, {
      id: formulaId(species.molecule.formula),
      kind: 'substance',
      name: info?.n ?? species.molecule.name,
      formula: species.molecule.formula,
      category: categoryOf(species.molecule),
      state: species.state,
      observedStates: [species.state],
      color: species.color ?? info?.color ?? '未标注',
      appearance: species.phenomena ?? info?.color ?? '以 3D 结构与基础状态数据为准',
      description: species.molecule.description ?? `${species.molecule.name}的原子坐标、元素组成与化学键数据。`,
      composition: compositionOf(species.molecule),
      geometry: geometryOf(species.molecule),
      tags: [categoryOf(species.molecule), STATE_LABEL[species.state]],
      source: 'reaction-data',
      relatedReactionIds: [reaction.id],
      molecule: species.molecule,
    })
  }
}

const canonicalMolecules = [hydrogenJson, oxygenJson, nitrogenJson, waterJson] as unknown as MoleculeData[]
for (const molecule of canonicalMolecules) {
  const key = formulaKey(molecule.formula)
  const existing = derived.get(key)
  derived.set(key, {
    ...(existing ?? {
      id: `substance-${molecule.id}`,
      kind: 'substance' as const,
      name: molecule.name,
      formula: molecule.formula,
      category: categoryOf(molecule),
      state: molecule.formula === 'H2O' ? 'l' as const : 'g' as const,
      observedStates: [molecule.formula === 'H2O' ? 'l' as const : 'g' as const],
      color: molecule.formula === 'H2O' ? '无色' : '无色',
      appearance: molecule.description ?? '',
      composition: compositionOf(molecule),
      geometry: geometryOf(molecule),
      tags: [],
      relatedReactionIds: [],
    }),
    id: `substance-${molecule.id}`,
    name: molecule.name,
    molecule,
    description: molecule.description ?? existing?.description ?? '',
    composition: compositionOf(molecule),
    geometry: geometryOf(molecule),
    source: 'standalone',
  })
}

const elementRecords: SubstanceRecord[] = elementSeeds.map((seed) => ({
  id: `element-${seed.symbol.toLowerCase()}`,
  kind: 'element',
  name: `${seed.name}元素`,
  formula: seed.symbol,
  category: '元素原子',
  state: seed.state,
  observedStates: [seed.state],
  color: seed.color,
  appearance: seed.appearance,
  description: seed.description,
  composition: [{ element: seed.symbol, count: 1 }],
  geometry: '核外电子分层模型',
  tags: ['元素', seed.name, seed.englishName, seed.family, `第${seed.period}周期`, seed.group ? `第${seed.group}族` : 'f 区', STATE_LABEL[seed.state]],
  source: 'element-table',
  relatedReactionIds: REACTIONS.filter((reaction) => {
    const data = reactionDataOf(reaction.id)
    return data && [...data.reactants, ...data.products].some((species) => species.molecule.atoms.some((atom) => atom.element === seed.symbol))
  }).map((reaction) => reaction.id),
  element: seed,
  molecule: {
    schemaVersion: 2,
    id: `element-${seed.symbol.toLowerCase()}`,
    name: `${seed.name}原子`,
    formula: seed.symbol,
    description: seed.description,
    units: 'angstrom',
    netCharge: 0,
    atoms: [{ id: `${seed.symbol}1`, element: seed.symbol, label: seed.name, position: [0, 0, 0], oxidationState: 0, charge: 0 }],
    bonds: [],
  },
}))

const benzeneRecord: SubstanceRecord = {
  id: 'substance-benzene',
  kind: 'substance',
  name: '苯',
  formula: 'C6H6',
  category: '有机物',
  state: 'l',
  observedStates: ['l'],
  color: '无色',
  appearance: '无色液体，具有特殊气味',
  description: benzene.description ?? '苯环结构模型',
  composition: compositionOf(benzene),
  geometry: geometryOf(benzene),
  tags: ['有机物', '芳香烃', '苯环', '液态'],
  source: 'standalone',
  relatedReactionIds: [],
  molecule: benzene,
}

export const SUBSTANCES_LIBRARY: SubstanceRecord[] = [...elementRecords, ...derived.values(), benzeneRecord]
  .sort((a, b) => {
    if (a.kind === 'element' && b.kind === 'element') return (a.element?.atomicNumber ?? 0) - (b.element?.atomicNumber ?? 0)
    if (a.kind === 'element') return -1
    if (b.kind === 'element') return 1
    return a.name.localeCompare(b.name, 'zh-CN')
  })

export const SUBSTANCE_CATEGORIES = [...new Set(SUBSTANCES_LIBRARY.map((item) => item.category))]

export function findSubstance(id: string | null, formula?: string | null): SubstanceRecord | undefined {
  if (id) return SUBSTANCES_LIBRARY.find((item) => item.id === id)
  if (formula) {
    const matches = (item: SubstanceRecord) => formulaKey(item.formula) === formulaKey(formula)
    return SUBSTANCES_LIBRARY.find((item) => item.kind === 'substance' && matches(item))
      ?? SUBSTANCES_LIBRARY.find((item) => item.kind === 'element' && matches(item))
  }
  return SUBSTANCES_LIBRARY[0]
}
