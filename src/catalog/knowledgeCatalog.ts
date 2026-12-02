import part01 from '@/data/knowledge/knowledge-01-08.json'
import part02 from '@/data/knowledge/knowledge-09-15.json'
import part03 from '@/data/knowledge/knowledge-16-22.json'
import part04 from '@/data/knowledge/knowledge-23-29.json'
import part05 from '@/data/knowledge/knowledge-30-37.json'
import part06 from '@/data/knowledge/knowledge-38-45.json'
import type { KnowledgeItem } from '@/types/knowledge'

export const KNOWLEDGE_ITEMS = [
  ...part01, ...part02, ...part03, ...part04, ...part05, ...part06,
] as KnowledgeItem[]

export const KNOWLEDGE_CHAPTERS = [...new Map(
  KNOWLEDGE_ITEMS.map((item) => [item.chapter, { number: item.chapter, title: item.chapterTitle }]),
).values()].sort((a, b) => a.number - b.number)

export function findKnowledge(id: string | null) {
  return KNOWLEDGE_ITEMS.find((item) => item.id === id) ?? KNOWLEDGE_ITEMS[0]
}
