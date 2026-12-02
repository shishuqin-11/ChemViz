import { useMemo } from 'react'
import { hintAt, type PhaseKey } from '@/animation/phaseHints'
import { useReactionStore } from '@/store/useReactionStore'
import type { ReactionData } from '@/types/reaction'

/**
 * ChemViz · 播放中的知识点气泡
 * ------------------------------------------------------------
 * 只订阅 progress：播放头走到断键（35%-50%）或成键（70%-80%）阶段时，
 * 把该阶段该注意的一句话顶到画面上，文案优先取 reaction.knowledge[].bubbles，
 * 内容没写时退到通用的「断键吸热 / 成键放热」。
 * 浮层一律 pointer-events-none，否则会和 OrbitControls 抢同一根手指。
 */

interface Tone {
  chip: string
  bubble: string
  /** 阶段本身的能量属性，用来决定配色 */
  mark: string
}

const TONE: Partial<Record<PhaseKey, Tone>> & { fallback: Tone } = {
  break: {
    chip: 'bg-sky-500/15 text-sky-200 ring-sky-400/40',
    bubble: 'border-sky-400/40 bg-sky-950/85',
    mark: '吸热',
  },
  form: {
    chip: 'bg-rose-500/15 text-rose-200 ring-rose-400/40',
    bubble: 'border-rose-400/40 bg-rose-950/85',
    mark: '放热',
  },
  fallback: {
    chip: 'bg-slate-800 text-slate-200 ring-slate-600',
    bubble: 'border-slate-700 bg-slate-900/85',
    mark: '讲解',
  },
}

export interface PhaseHintProps {
  reaction: ReactionData
  /** 竖屏时舞台窄，气泡占满整行；宽屏只占左侧，不去挡右边的手势区 */
  compact: boolean
}

export default function PhaseHint({ reaction, compact }: PhaseHintProps) {
  const progress = useReactionStore((s) => s.progress)
  const hint = useMemo(() => hintAt(reaction, progress), [reaction, progress])
  if (!hint) return null

  const tone = TONE[hint.phase] ?? TONE.fallback
  return (
    <div
      className={`pointer-events-none absolute bottom-12 left-3 right-3 sm:bottom-14 sm:left-4 ${
        compact ? 'sm:right-3' : 'sm:right-auto sm:max-w-[21rem]'
      }`}
    >
      {/* key 换阶段时重挂载，气泡每次开口都重新弹一次，而不是淡在原地不动 */}
      <div
        key={hint.phase}
        className={`chem-bubble relative rounded-xl rounded-bl-sm border px-3 py-2 shadow-lg shadow-slate-950/60 backdrop-blur-sm ${tone.bubble}`}
      >
        <div className="flex items-center gap-2">
          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ${tone.chip}`}>
            {hint.authored ? '知识点标注' : '阶段提示'} · {tone.mark}
          </span>
          <span className="truncate font-mono text-[10px] text-slate-400">{hint.label}</span>
        </div>
        <p className="mt-1 text-xs font-medium leading-relaxed text-slate-50">{hint.text}</p>
        {hint.noteTitle && (
          <p className="mt-1 truncate text-[10px] text-slate-400">出自卡片「{hint.noteTitle}」</p>
        )}
        <span
          className={`absolute -bottom-1 left-4 h-2 w-2 rotate-45 border-b border-r ${tone.bubble}`}
        />
      </div>
    </div>
  )
}
