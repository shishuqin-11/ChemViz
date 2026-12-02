import { REACTIONS, reactionDataOf, type ProtoReaction } from '@/catalog/reactionCatalog'
import { KNOWLEDGE_ITEMS } from '@/catalog/knowledgeCatalog'
import type { KnowledgeItem } from '@/types/knowledge'

export type ProcessTrack = '氧化还原' | '离子反应' | '分解与制备' | '金属活动与置换' | '有机转化' | '工业与电化学'

export const PROCESS_TRACKS: { key: ProcessTrack; label: string; hint: string }[] = [
  { key: '氧化还原', label: '氧化还原', hint: '电子转移与价态变化' },
  { key: '离子反应', label: '离子反应', hint: '电离、沉淀与气体生成' },
  { key: '分解与制备', label: '分解与制备', hint: '单一反应物分解与气体制备' },
  { key: '金属活动与置换', label: '金属活动与置换', hint: '金属性、活动性与盐溶液' },
  { key: '有机转化', label: '有机转化', hint: '官能团与有机物转化' },
  { key: '工业与电化学', label: '工业与电化学', hint: '催化、电解与条件控制' },
]

const MANUAL_CHAPTERS: Record<string, number[]> = {
  'fe-o2-combustion': [3, 32],
  'zn-h2so4-displacement': [5, 14],
  'hcl-naoh-neutralization': [4, 8],
  'caco3-hcl': [5, 8],
  'cuso4-naoh': [5, 8],
  'fecl3-naoh-precipitation': [5, 8],
  'co-fe2o3': [5, 6],
  'caclo2-hcl': [5, 6],
  'mg-hcl': [5, 14],
  'cao-water': [5],
  'kmno4-decomposition': [5, 6],
  'no2-water': [5, 7],
}

const ORGANIC = new Set(['esterification', 'acetate-hydrolysis'])
const INDUSTRIAL = new Set(['water-electrolysis', 'haber-process', 'so2-oxidation', 'nh3-catalytic-oxidation'])
const DECOMPOSITION = new Set(['caco3-calcination', 'nahco3-decomposition', 'kmno4-decomposition', 'kclo3-decomposition', 'h2o2-decomposition'])
const METATHESIS = new Set(['hcl-naoh-neutralization', 'caco3-hcl', 'cuso4-naoh', 'fecl3-naoh-precipitation', 'na2co3-hcl', 'no2-water', 'caclo2-hcl'])
const DISPLACEMENT = new Set(['zn-h2so4-displacement', 'zn-cuso4', 'mg-hcl', 'fe-cuso4'])

function trackOf(entry: ProtoReaction): ProcessTrack {
  if (ORGANIC.has(entry.id)) return '有机转化'
  if (INDUSTRIAL.has(entry.id)) return '工业与电化学'
  if (DECOMPOSITION.has(entry.id)) return '分解与制备'
  if (METATHESIS.has(entry.id)) return '离子反应'
  if (DISPLACEMENT.has(entry.id)) return '金属活动与置换'
  return '氧化还原'
}

export interface ReactionProcess {
  entry: ProtoReaction
  chapters: number[]
  track: ProcessTrack
  knowledge: KnowledgeItem[]
}

export const REACTION_PROCESSES: ReactionProcess[] = REACTIONS.map((entry) => {
  const knowledge = KNOWLEDGE_ITEMS.filter((item) => item.visual.reactionIds?.includes(entry.id))
  const inferred = knowledge.flatMap((item) => item.visual.reactionIds?.includes(entry.id) ? [item.chapter] : [])
  return {
    entry,
    chapters: [...new Set([...inferred, ...(MANUAL_CHAPTERS[entry.id] ?? [])])].sort((a, b) => a - b),
    track: trackOf(entry),
    knowledge,
  }
})

export const PROCESS_CHAPTERS = [...new Map(
  REACTION_PROCESSES.flatMap((process) => process.chapters.map((chapter) => {
    const item = KNOWLEDGE_ITEMS.find((entry) => entry.chapter === chapter)
    return [chapter, { number: chapter, title: item?.chapterTitle ?? `第 ${chapter} 章` }] as const
  })),
).values()].sort((a, b) => a.number - b.number)

export function reactionProcessOf(id: string | null) {
  return REACTION_PROCESSES.find((process) => process.entry.id === id) ?? REACTION_PROCESSES[0]
}

export function reactionEquationOf(entry: ProtoReaction) {
  return reactionDataOf(entry.id)?.equation ?? ''
}
