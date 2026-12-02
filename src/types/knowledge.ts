export type KnowledgeVisualType =
  | 'concept' | 'comparison' | 'color' | 'formula' | 'reaction'
  | 'flow' | 'chart' | 'experiment' | 'periodic' | 'molecule'

export interface KnowledgeNode {
  id: string
  label: string
  color?: string
}

export interface KnowledgeVisual {
  type: KnowledgeVisualType
  nodes?: KnowledgeNode[]
  edges?: string[]
  equations?: string[]
  steps?: string[]
  series?: { label: string; value: number }[]
  reactionIds?: string[]
}

export interface KnowledgeItem {
  id: string
  chapter: number
  chapterTitle: string
  title: string
  summary: string
  source: { page: number; excerpt: string }
  tags: string[]
  visual: KnowledgeVisual
}
