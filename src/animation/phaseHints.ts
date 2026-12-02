import { PHASE_LABELS, PHASE_STOPS, phaseIndexOf } from './reactionTracks'
import type { AnimationPhase, KnowledgeBubble, KnowledgeNote, ReactionData, ReactionStep } from '@/types/reaction'

/**
 * ChemViz · 播放中的知识点旁白（气泡）取数逻辑
 * ------------------------------------------------------------
 * 阶段划分只认引擎的 PHASE_STOPS：断键 = 35%-50%，成键 = 70%-80%，
 * 这样字幕、控制条与气泡三个阶段号永远一致，不会各写一套百分比。
 */

/** 六段动画的阶段标识，顺序与 PHASE_LABELS 严格对齐 */
export const PHASE_KEYS = ['approach', 'stretch', 'break', 'rearrange', 'form', 'separate'] as const
export type PhaseKey = (typeof PHASE_KEYS)[number]

export const isAnimationPhase = (value: string): value is AnimationPhase =>
  (PHASE_KEYS as readonly string[]).includes(value)

/**
 * 内容组没标注时兜底的两句通用旁白。
 * 「断键吸热、成键放热」对任何反应都成立，所以缺数据也能讲；
 * 但溶液里的离子反应其实没有旧键可拆，这类反应必须由 JSON 覆盖文案。
 */
export const DEFAULT_HINT_TEXT: Partial<Record<PhaseKey, string>> = {
  break: '注意：化学键正在吸收能量断裂',
  form: '注意：新键正在形成，能量正在释放出来',
}

export interface SpeakingBubble {
  note: KnowledgeNote
  bubble: KnowledgeBubble
}

export interface ActiveHint {
  phase: PhaseKey
  /** 阶段中文名，取自引擎的 PHASE_LABELS，与左上角字幕同源 */
  label: string
  text: string
  /** 开口的那张知识点卡片；兜底文案没有对应卡片 */
  noteId?: string
  noteTitle?: string
  /** true = 来自 JSON 的 knowledge.bubbles，false = 通用兜底 */
  authored: boolean
}

/** 0-100 的播放进度落在哪个动画阶段 */
export function phaseKeyAt(progress: number): PhaseKey {
  return PHASE_KEYS[phaseIndexOf(progress / 100)]
}

export interface ActiveStep {
  phase: PhaseKey
  step: ReactionStep | null
  stepIndex: number
}

function stepPhase(step: ReactionStep, index: number, firstBreak: number, firstForm: number): PhaseKey {
  if (step.type === 'break') return 'break'
  if (step.type === 'form') return 'form'
  if (step.type === 'ionize') return firstForm >= 0 && index > firstForm ? 'separate' : 'break'
  if (firstForm < 0) return 'rearrange'
  if (index < firstBreak) return 'approach'
  return index < firstForm ? 'rearrange' : 'separate'
}

/** 步骤字幕只读当前动画阶段对应的步骤，避免 0-20% 靠近时提前显示断键 */
export function stepAt(reaction: ReactionData, progress: number): ActiveStep {
  const steps = [...reaction.process.steps].sort((a, b) => a.index - b.index)
  const phaseIndex = phaseIndexOf(progress / 100)
  const phase = PHASE_KEYS[phaseIndex]
  const firstBreak = steps.findIndex((step) => step.type === 'break' || step.type === 'ionize')
  const firstForm = steps.findIndex((step) => step.type === 'form')
  const candidates = steps
    .map((step, index) => ({ step, index, phase: stepPhase(step, index, firstBreak, firstForm) }))
    .filter((row) => row.phase === phase)

  if (!candidates.length) return { phase, step: null, stepIndex: -1 }

  const start = PHASE_STOPS[phaseIndex] * 100
  const end = PHASE_STOPS[phaseIndex + 1] * 100
  const local = Math.min(1, Math.max(0, (progress - start) / (end - start)))
  const total = candidates.reduce((sum, row) => sum + row.step.durationMs, 0) || 1
  let elapsed = local * total
  for (const row of candidates) {
    if (elapsed <= row.step.durationMs) return { phase, step: row.step, stepIndex: row.index }
    elapsed -= row.step.durationMs
  }
  const last = candidates[candidates.length - 1]
  return { phase, step: last.step, stepIndex: last.index }
}

/** 本反应授权的全部气泡，按 knowledge 的书写顺序返回，供右栏列出 */
export function speakingBubbles(reaction: ReactionData | null | undefined): SpeakingBubble[] {
  if (!reaction) return []
  return (reaction.knowledge ?? []).flatMap((note) =>
    (note.bubbles ?? []).map((bubble) => ({ note, bubble })),
  )
}

/** 播放到 progress 时该说哪一句 */
export function hintAt(
  reaction: ReactionData | null | undefined,
  progress: number,
): ActiveHint | null {
  // 没有反应数据就没有动画可讲，兜底文案也不该凭空冒出来
  if (!reaction) return null
  const index = phaseIndexOf(progress / 100)
  const phase = PHASE_KEYS[index]
  const hit = speakingBubbles(reaction).find((s) => s.bubble.phase === phase)
  const text = hit?.bubble.text ?? DEFAULT_HINT_TEXT[phase]
  if (!text) return null
  return {
    phase,
    label: PHASE_LABELS[index],
    text,
    noteId: hit?.note.id,
    noteTitle: hit?.note.title,
    authored: !!hit,
  }
}
