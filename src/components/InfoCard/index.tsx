import { CatChip, Panel, PanelTitle } from '@/components/Panel'
import PhaseHintBoard from '@/components/InfoCard/PhaseHintBoard'
import { EnergyCard, ReactionKnowledgeCard, SpeciesRow } from '@/components/InfoCard/parts'
import { useEffect, useState, type ReactNode } from 'react'
import { hintAt, PHASE_KEYS, phaseKeyAt } from '@/animation/phaseHints'
import {
  GRADE_LABEL,
  reactionDataOf,
  type ProtoReaction,
} from '@/catalog/reactionCatalog'
import { useReactionStore } from '@/store/useReactionStore'

type InfoTab = 'overview' | 'process' | 'details'

const TABS: { key: InfoTab; label: string }[] = [
  { key: 'overview', label: '概览' },
  { key: 'process', label: '过程' },
  { key: 'details', label: '资料' },
]

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details data-chem="disclosure" className="group rounded-xl border border-slate-800 bg-slate-950/40">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-xs font-medium text-slate-300 [&::-webkit-details-marker]:hidden">
        {title}
        <span className="text-slate-500 transition group-open:rotate-45" aria-hidden="true">＋</span>
      </summary>
      <div className="border-t border-slate-800 p-3">{children}</div>
    </details>
  )
}

export interface InfoCardProps {
  reaction: ProtoReaction
  className?: string
}

export default function InfoCard({ reaction: r, className }: InfoCardProps) {
  const data = reactionDataOf(r.id)!
  const [tab, setTab] = useState<InfoTab>('overview')
  const progress = useReactionStore((s) => s.progress)
  const hint = hintAt(data, progress)
  const activePhase = phaseKeyAt(progress)
  const exothermic = data.energy.flow === 'exothermic'

  useEffect(() => setTab('overview'), [r.id])

  return (
    <Panel className={className ?? 'min-h-0 flex-1 lg:flex-none lg:w-[21rem]'}>
      <PanelTitle text="反应概览" />
      <div className="grid shrink-0 grid-cols-3 gap-1 border-b border-slate-800 p-2" role="tablist" aria-label="反应信息">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
              tab === item.key
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="chem-scroll min-h-0 flex-1 overflow-y-auto p-3">
        {tab === 'overview' && (
          <div className="space-y-3" role="tabpanel">
            <section>
              <h3 className="text-base font-semibold leading-snug text-slate-100">{r.name}</h3>
              <p className="mt-2 break-words rounded-xl bg-slate-950/70 px-3 py-2.5 text-center font-mono text-sm leading-relaxed text-sky-200">
                {data.equation}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">{GRADE_LABEL[r.grade]}</span>
                {r.cats.map((cat) => <CatChip key={cat} cat={cat} />)}
              </div>
            </section>

            <section data-chem="overview-energy" className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
              <div className="flex items-center justify-between gap-3">
                <span className={`text-xs font-medium ${exothermic ? 'text-rose-300' : 'text-sky-300'}`}>
                  {exothermic ? '放热反应' : '吸热反应'}
                </span>
                <span className="font-mono text-sm text-slate-100">
                  ΔH {`${data.energy.reactionHeat.value > 0 ? '+' : ''}${data.energy.reactionHeat.value}`.replace('-', '−')}
                  <span className="ml-1 text-[10px] text-slate-500">{data.energy.reactionHeat.unit}</span>
                </span>
              </div>
            </section>

            <section data-chem="macro-observation" className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
              <h4 className="text-[11px] font-semibold text-slate-500">看到什么</h4>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">{data.macroscopic.products}</p>
            </section>

            <section className="rounded-xl border border-sky-900/60 bg-sky-950/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[11px] font-semibold text-sky-300">此刻观察</h4>
                <span className="font-mono text-[10px] text-slate-500">{hint?.label ?? '准备'}</span>
              </div>
              <p data-chem="active-hint" className="mt-1.5 text-xs leading-relaxed text-slate-100">
                {hint?.text ?? data.process.summary}
              </p>
              <div className="mt-2.5 flex gap-1" aria-label="六个动画阶段">
                {PHASE_KEYS.map((phase) => (
                  <span
                    key={phase}
                    className={`h-1 flex-1 rounded-full ${phase === activePhase ? 'bg-sky-400' : 'bg-slate-800'}`}
                  />
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'process' && <PhaseHintBoard reaction={data} />}

        {tab === 'details' && (
          <div className="space-y-3" role="tabpanel">
            {(data.thermochemicalEquation || data.ionicEquation) && (
              <Disclosure title="补充方程式">
                <div className="space-y-3">
                  {data.thermochemicalEquation && (
                    <div data-chem="thermochemical-equation">
                      <div className="text-[10px] text-slate-500">热化学方程式</div>
                      <p className="mt-1 break-words font-mono text-[11px] leading-relaxed text-slate-300">{data.thermochemicalEquation}</p>
                    </div>
                  )}
                  {data.ionicEquation && (
                    <div data-chem="ionic-equation">
                      <div className="text-[10px] text-cyan-400">离子方程式</div>
                      <p className="mt-1 break-words font-mono text-[11px] leading-relaxed text-cyan-100">{data.ionicEquation}</p>
                    </div>
                  )}
                </div>
              </Disclosure>
            )}

            <Disclosure title="能量变化">
              <EnergyCard energy={data.energy} />
            </Disclosure>

            <Disclosure title={`参与物质 · ${r.lhs.length + r.rhs.length} 种`}>
              <div className="space-y-4">
                <div>
                  <h4 className="mb-2 text-[10px] font-semibold text-slate-500">反应物</h4>
                  <ul className="space-y-2">{r.lhs.map((species) => <SpeciesRow key={species.f} species={species} />)}</ul>
                </div>
                <div>
                  <h4 className="mb-2 text-[10px] font-semibold text-slate-500">生成物</h4>
                  <ul className="space-y-2">{r.rhs.map((species) => <SpeciesRow key={species.f} species={species} />)}</ul>
                </div>
              </div>
            </Disclosure>

            <Disclosure title={`知识卡片 · ${data.knowledge.length} 张`}>
              <ul className="space-y-2">{data.knowledge.map((note) => <ReactionKnowledgeCard key={note.id} note={note} />)}</ul>
            </Disclosure>

            <p className="pb-1 text-center text-[10px] text-slate-600">数据源 {r.dataFile}</p>
          </div>
        )}
      </div>
    </Panel>
  )
}
