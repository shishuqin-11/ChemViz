import { useMemo } from 'react'
import { DEFAULT_HINT_TEXT, PHASE_KEYS, phaseKeyAt, speakingBubbles } from '@/animation/phaseHints'
import { PHASE_LABELS } from '@/animation/reactionTracks'
import { useReactionStore } from '@/store/useReactionStore'
import type { ReactionData } from '@/types/reaction'

export interface PhaseHintBoardProps {
  reaction: ReactionData
}

export default function PhaseHintBoard({ reaction }: PhaseHintBoardProps) {
  const progress = useReactionStore((s) => s.progress)
  const active = phaseKeyAt(progress)
  const bubbles = useMemo(() => speakingBubbles(reaction), [reaction])
  const steps = useMemo(() => [...reaction.process.steps].sort((a, b) => a.index - b.index), [reaction])

  return (
    <div className="space-y-4">
      <section>
        <h3 className="text-[11px] font-semibold text-slate-500">六阶段观察路线</h3>
        <ol className="mt-2 space-y-1.5">
          {PHASE_KEYS.map((phase, index) => {
            const on = phase === active
            const texts = bubbles.filter((row) => row.bubble.phase === phase).map((row) => row.bubble.text)
            const text = texts[0] ?? DEFAULT_HINT_TEXT[phase]
            return (
              <li
                key={phase}
                data-chem="phase-row"
                className={`rounded-xl border px-3 py-2.5 ${
                  on ? 'border-sky-400/50 bg-sky-500/10' : 'border-slate-800 bg-slate-950/40'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`font-mono text-[10px] ${on ? 'text-sky-300' : 'text-slate-600'}`}>0{index + 1}</span>
                  <span className={`text-xs font-medium ${on ? 'text-slate-100' : 'text-slate-400'}`}>{PHASE_LABELS[index]}</span>
                </div>
                {text && <p className="mt-1 pl-6 text-[11px] leading-relaxed text-slate-400">{text}</p>}
              </li>
            )
          })}
        </ol>
      </section>

      <section>
        <h3 className="text-[11px] font-semibold text-slate-500">微观步骤</h3>
        <ol className="mt-2 space-y-2">
          {steps.map((step, index) => (
            <li key={step.id} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-slate-600">{String(index + 1).padStart(2, '0')}</span>
                <h4 className="text-xs font-medium text-slate-200">{step.title}</h4>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">{step.description}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
