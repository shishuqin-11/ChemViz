import { PROGRESS_MAX } from '@/store/useReactionStore'
import { SUBSTANCES, termText, type ProtoReaction } from '@/catalog/reactionCatalog'

export default function SceneStage({
  reaction,
  progress,
}: {
  reaction: ProtoReaction
  /** 0-100，来自 useReactionStore */
  progress: number
}) {
  const done = progress >= PROGRESS_MAX * 0.55
  return (
    <div className="chem-grid relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(56,189,248,0.16),transparent_60%)]" />

      <div className="absolute inset-x-4 top-4 flex">
        <div data-chem="overlay-left" className="flex min-w-0 items-center gap-2 self-start rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5">
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-cyan-400" />
          <span className="font-mono text-[11px] text-slate-300">静态示意 · 3D 见详情页</span>
        </div>
      </div>

      <div className="relative flex h-full items-center justify-center gap-6 px-6">
        <div className="flex max-w-[34%] flex-wrap justify-center gap-2">
          {reaction.lhs.map((s) => (
            <div
              key={s.f}
              data-chem="stage-term"
              data-side="lhs"
              style={{ opacity: done ? 0.25 : 1 }}
              className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-center transition-opacity duration-500"
            >
              <div className="font-mono text-sm text-sky-200">{termText(s)}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">{SUBSTANCES[s.f]?.n}</div>
            </div>
          ))}
        </div>

        <div className="flex flex-col items-center gap-1">
          <div className="text-2xl text-slate-500">{reaction.arrow ?? '→'}</div>
          <div className="text-[10px] text-amber-300/80">
            {reaction.condition}
          </div>
        </div>

        <div className="flex max-w-[34%] flex-wrap justify-center gap-2">
          {reaction.rhs.map((s) => (
            <div
              key={s.f}
              data-chem="stage-term"
              data-side="rhs"
              style={{ opacity: done ? 1 : 0.25 }}
              className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-center transition-opacity duration-500"
            >
              <div className="font-mono text-sm text-emerald-200">{termText(s)}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">{SUBSTANCES[s.f]?.n}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
        <div className="rounded-full border border-slate-800 bg-slate-900/80 px-4 py-1.5 text-xs text-slate-300">
          本页为宏观静态示意，断键 / 成键的球棍模型动画在反应详情页
        </div>
      </div>
    </div>
  )
}

