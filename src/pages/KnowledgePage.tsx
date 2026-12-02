import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import ControlPanel from '@/components/ControlPanel'
import ReactionPlayer from '@/components/ReactionPlayer'
import { PHASE_LABELS, PHASE_STOPS, phaseIndexOf } from '@/animation/reactionTracks'
import { reactionDataOf } from '@/catalog/reactionCatalog'
import {
  PROCESS_CHAPTERS, PROCESS_TRACKS, REACTION_PROCESSES, reactionEquationOf, reactionProcessOf,
  type ProcessTrack,
} from '@/catalog/reactionProcessCatalog'
import usePlaybackClock from '@/hooks/usePlaybackClock'
import { PROGRESS_MAX, useReactionStore } from '@/store/useReactionStore'

const PHASE_GUIDE = [
  '反应物相互靠近，观察反应物状态、颜色和空间关系。',
  '旧化学键被拉伸，关注键长变化与活化能输入。',
  '旧键断裂，原子或离子开始分离，辨认电子转移方向。',
  '原子、离子或分子基团重新排列，形成新的组合方式。',
  '新化学键或离子组合生成，观察产物结构与计量关系。',
  '生成物分离，宏观上对应气泡、沉淀、液滴或新物质出现。',
]

export default function KnowledgePage() {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [chapter, setChapter] = useState<number | null>(null)
  const [track, setTrack] = useState<ProcessTrack | null>(null)
  const [navOpen, setNavOpen] = useState(true)
  const selected = reactionProcessOf(params.get('reaction'))
  const selectedId = selected.entry.id
  const reactionId = useReactionStore((state) => state.reactionId)
  const selectReaction = useReactionStore((state) => state.selectReaction)
  const progress = useReactionStore((state) => state.progress)
  const playing = useReactionStore((state) => state.isPlaying)
  const speed = useReactionStore((state) => state.speed)
  const togglePlay = useReactionStore((state) => state.togglePlay)
  const resetProgress = useReactionStore((state) => state.reset)
  const setSpeed = useReactionStore((state) => state.setSpeed)
  const setProgress = useReactionStore((state) => state.setProgress)
  const pause = useReactionStore((state) => state.pause)
  const normalized = query.trim().toLowerCase()

  useEffect(() => {
    if (reactionId !== selectedId) selectReaction(selectedId)
  }, [reactionId, selectedId, selectReaction])

  const filtered = useMemo(() => REACTION_PROCESSES.filter((process) => {
    const inChapter = chapter === null || process.chapters.includes(chapter)
    const inTrack = track === null || process.track === track
    const text = `${process.entry.name} ${reactionEquationOf(process.entry)} ${process.knowledge.map((item) => item.title).join(' ')}`.toLowerCase()
    return inChapter && inTrack && (!normalized || text.includes(normalized))
  }), [chapter, track, normalized])

  const durationMs = useMemo(
    () => reactionDataOf(selectedId)?.process.steps.reduce((total, step) => total + step.durationMs, 0) ?? 9500,
    [selectedId],
  )
  usePlaybackClock(durationMs)

  const select = (id: string) => {
    selectReaction(id)
    const next = new URLSearchParams(params)
    next.set('reaction', id)
    setParams(next, { replace: true })
  }

  const seekPhase = (index: number) => {
    pause()
    setProgress(PHASE_STOPS[index + 1] * PROGRESS_MAX)
  }

  const phaseIndex = phaseIndexOf(progress / PROGRESS_MAX)
  const activeChapter = PROCESS_CHAPTERS.find((item) => item.number === chapter)
  const equation = reactionEquationOf(selected.entry)

  return (
    <div className="chem-proto flex h-[100dvh] flex-col overflow-hidden bg-slate-950 text-slate-100">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
        <div className="flex items-center gap-3">
          <Link to="/" className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-cyan-500 font-bold text-slate-950" aria-label="返回反应库">C</Link>
          <div>
            <h1 className="text-base font-semibold">高中反应过程 <span className="ml-2 text-xs font-normal text-slate-500">教材章节驱动的 3D 微观过程</span></h1>
            <p className="mt-0.5 text-[10px] text-slate-500">{REACTION_PROCESSES.length} 个 3D 反应 · {PROCESS_CHAPTERS.length} 个教材章节 · 6 条过程轨道</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <label className="relative">
            <span className="sr-only">搜索反应过程</span>
            <input data-chem="process-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索反应、方程式、教材知识…" className="h-10 w-72 rounded-xl border border-slate-800 bg-slate-900 pl-9 pr-3 text-xs outline-none transition placeholder:text-slate-600 focus:border-sky-500/60" />
            <span className="pointer-events-none absolute left-3 top-2.5 text-slate-500">⌕</span>
          </label>
          <button data-chem="process-toggle-nav" type="button" aria-expanded={navOpen} onClick={() => setNavOpen((open) => !open)} className="h-10 rounded-xl border border-slate-800 bg-slate-900 px-3 text-xs text-slate-300">{navOpen ? '收起章节' : '展开章节'}</button>
          <Link to="/" className="hidden h-10 items-center rounded-xl border border-slate-800 bg-slate-900 px-3 text-xs text-slate-300 sm:inline-flex">反应库</Link>
          <Link to="/substances" className="inline-flex h-10 items-center rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 text-xs font-medium text-sky-200">物质结构库</Link>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-3 p-3">
        {navOpen && (
          <aside data-chem="process-chapters" className="chem-scroll hidden w-60 shrink-0 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/30 p-2 lg:block">
            <button type="button" data-chem="process-chapter" onClick={() => setChapter(null)} className={`mb-1 w-full rounded-lg px-3 py-2 text-left text-xs ${chapter === null ? 'bg-sky-500/15 text-sky-200' : 'text-slate-400 hover:bg-slate-800'}`}>
              <span className="font-semibold">全部教材章节</span><span className="float-right font-mono text-[10px] text-slate-500">{REACTION_PROCESSES.length}</span>
            </button>
            {PROCESS_CHAPTERS.map((item) => {
              const count = REACTION_PROCESSES.filter((process) => process.chapters.includes(item.number)).length
              return (
                <button key={item.number} data-chem="process-chapter" type="button" onClick={() => setChapter(item.number)} className={`w-full rounded-lg px-3 py-2 text-left text-[11px] leading-5 transition ${chapter === item.number ? 'bg-sky-500/15 text-sky-200' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'}`}>
                  <span className="mr-2 font-mono text-[10px] text-slate-600">{String(item.number).padStart(2, '0')}</span>{item.title.replace(/^[一二三四五六七八九十]+、/, '')}<span className="float-right ml-2 font-mono text-[9px] text-slate-600">{count}</span>
                </button>
              )
            })}
          </aside>
        )}

        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <nav data-chem="process-tracks" className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
            <button type="button" data-chem="process-track" onClick={() => setTrack(null)} className={`rounded-xl border px-3 py-2 text-left transition ${track === null ? 'border-sky-400 bg-sky-500/15 text-sky-100' : 'border-slate-800 bg-slate-900/50 text-slate-400 hover:border-slate-600'}`}>
              <span className="flex items-center justify-between gap-2 text-xs font-semibold">全部过程<span className="font-mono text-[10px] text-slate-500">{REACTION_PROCESSES.length}</span></span><span className="mt-0.5 block text-[9px] text-slate-500">40 个 3D 反应</span>
            </button>
            {PROCESS_TRACKS.map((item) => {
              const count = REACTION_PROCESSES.filter((process) => process.track === item.key).length
              return <button key={item.key} data-chem="process-track" type="button" onClick={() => setTrack(item.key)} title={item.hint} className={`rounded-xl border px-3 py-2 text-left transition ${track === item.key ? 'border-sky-400 bg-sky-500/15 text-sky-100' : 'border-slate-800 bg-slate-900/50 text-slate-400 hover:border-slate-600'}`}><span className="flex items-center justify-between gap-2 text-xs font-semibold">{item.label}<span className="font-mono text-[10px] text-slate-500">{count}</span></span><span className="mt-0.5 hidden truncate text-[9px] text-slate-500 2xl:block">{item.hint}</span></button>
            })}
          </nav>

          <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
            <section data-chem="process-results" className="chem-scroll w-full shrink-0 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/30 lg:w-[19rem]">
              <div className="sticky top-0 z-10 border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur">
                <div className="flex items-center justify-between"><h2 className="text-xs font-semibold text-slate-200">{activeChapter?.title ?? '全部反应过程'}</h2><span data-chem="process-count" className="font-mono text-[10px] text-slate-500">{filtered.length}</span></div>
                <p className="mt-1 text-[10px] text-slate-500">选择反应后，右侧直接播放微观过程</p>
              </div>
              <div className="space-y-1 p-2">
                {filtered.map((process) => (
                  <button key={process.entry.id} data-chem="process-reaction" type="button" onClick={() => select(process.entry.id)} className={`w-full rounded-xl border px-3 py-3 text-left transition ${selectedId === process.entry.id ? 'border-sky-500/50 bg-sky-500/10' : 'border-transparent hover:border-slate-800 hover:bg-slate-800/50'}`}>
                    <div className="flex items-center justify-between gap-2"><span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-400">{process.track}</span><span className="font-mono text-[9px] text-sky-400">3D</span></div>
                    <h3 className={`mt-2 text-xs font-medium leading-5 ${selectedId === process.entry.id ? 'text-sky-100' : 'text-slate-300'}`}>{process.entry.name}</h3>
                    <p className="mt-1 font-mono text-[10px] leading-4 text-slate-500">{reactionEquationOf(process.entry)}</p>
                    <div className="mt-2 flex flex-wrap gap-1">{process.chapters.slice(0, 3).map((number) => <span key={number} className="rounded border border-slate-800 px-1.5 py-0.5 text-[9px] text-slate-500">第{number}章</span>)}</div>
                  </button>
                ))}
                {!filtered.length && <div className="p-8 text-center text-xs text-slate-500">没有匹配的反应过程。</div>}
              </div>
            </section>

            <section data-chem="process-stage" className="flex w-full min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/20 p-3 lg:w-auto">
              <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/40 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[10px]"><span className="rounded-full bg-sky-500/10 px-3 py-1 text-sky-300">{selected.track}</span>{selected.chapters.map((number) => <span key={number} className="text-slate-500">第 {number} 章</span>)}</div>
                  <h2 data-chem="process-title" className="mt-2 text-lg font-semibold text-slate-100">{selected.entry.name}</h2>
                  <p data-chem="process-equation" className="mt-1 font-mono text-sm text-cyan-200">{equation}</p>
                </div>
                <Link data-chem="process-open-3d" to={`/reaction/${selectedId}`} className="inline-flex h-10 shrink-0 items-center rounded-xl bg-sky-500 px-4 text-xs font-semibold text-slate-950 transition hover:bg-sky-400">进入完整 3D 详情 →</Link>
              </div>

              <div data-chem="phase-rail" className="grid shrink-0 grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
                {PHASE_LABELS.map((label, index) => (
                  <button key={label} data-chem="phase-step" type="button" aria-pressed={phaseIndex === index} onClick={() => seekPhase(index)} className={`rounded-lg border px-3 py-2 text-left text-[11px] leading-5 transition ${phaseIndex === index ? 'border-sky-400 bg-sky-500/15 text-sky-100' : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-600'}`}>
                    <span className="mr-2 font-mono text-[9px] text-slate-600">{String(index + 1).padStart(2, '0')}</span>{label}
                  </button>
                ))}
              </div>

              <div className="grid min-h-0 flex-1 items-stretch gap-3 xl:grid-cols-[minmax(0,1fr)_20rem]">
                <div className="flex h-full min-w-0 flex-col gap-3">
                  <div data-chem="process-player" className="relative min-h-[500px] flex-1 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950">
                    <ReactionPlayer entry={selected.entry} />
                  </div>
                  <ControlPanel playing={playing} onToggle={togglePlay} onReset={resetProgress} speed={speed} onSpeed={setSpeed} progress={progress} onSeek={(percent) => { pause(); setProgress(percent) }} />
                </div>
                <aside data-chem="process-insights" className="grid content-start gap-3 xl:grid-cols-1">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                    <div className="flex items-center justify-between"><h3 className="text-xs font-semibold text-slate-300">当前过程观察点</h3><span className="font-mono text-[10px] text-sky-400">{Math.round(progress)}%</span></div>
                    <p data-chem="phase-guide" className="mt-3 text-sm leading-7 text-slate-200">{PHASE_GUIDE[phaseIndex]}</p>
                    <p className="mt-3 text-[11px] leading-5 text-slate-500">点击上方六个阶段可直接跳到对应关键帧；播放、暂停和倒放共用同一条 3D 时间轴。</p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                    <h3 className="text-xs font-semibold text-slate-300">教材过程说明</h3>
                    <p className="mt-3 text-[11px] leading-6 text-slate-400">{selected.knowledge[0]?.summary ?? '该反应已纳入高中反应过程轨道，可按上方六阶段观察微观变化。'}</p>
                    {!!selected.knowledge.length && <p className="mt-2 text-[10px] text-slate-600">关联：第 {selected.knowledge[0].chapter} 章 · PDF 第 {selected.knowledge[0].source.page} 页</p>}
                  </div>
                </aside>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  )
}
