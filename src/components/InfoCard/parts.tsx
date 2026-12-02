import { Link } from 'react-router-dom'
import {
  STATE_META,
  SUBSTANCES,
  molecularMass,
  prettyFormula,
  type Knowledge,
  type Species,
} from '@/catalog/reactionCatalog'
import type { EnergyProfile, EnergyQuantity, KnowledgeCategory, KnowledgeLevel, KnowledgeNote } from '@/types/reaction'

export function SpeciesRow({ species: s }: { species: Species }) {
  const info = SUBSTANCES[s.f]
  const mass = molecularMass(s.f)
  const state = STATE_META[info?.s ?? 's']
  return (
    <li className="flex items-center gap-3 rounded-xl border border-slate-800/80 bg-slate-950/40 px-3 py-2.5">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${state.dot}`} title={state.label} />
      <span className="w-6 shrink-0 text-center font-mono text-xs text-slate-500">
        {s.c && s.c > 1 ? `${s.c}×` : '1×'}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-sm font-medium text-slate-100">{info?.n ?? s.f}</span>
          <Link data-chem="species-structure-link" to={`/substances?formula=${encodeURIComponent(s.f)}`} className="font-mono text-sm text-sky-300 hover:text-cyan-200 hover:underline">{prettyFormula(s.f)}</Link>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px] text-slate-400">
          <span>M = {Number.isNaN(mass) ? '待补' : mass.toFixed(3)}</span>
          <span>{state.label}</span>
          {info?.color && <span>颜色：{info.color}</span>}
        </div>
      </div>
    </li>
  )
}

const TAG_STYLE: Record<Knowledge['tag'], string> = {
  概念: 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
  规律: 'bg-cyan-500/15 text-cyan-300 ring-cyan-500/30',
  实验: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  易错: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
  考法: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
  拓展: 'bg-violet-500/15 text-violet-300 ring-violet-500/30',
}

export function KnowledgeCard({ note }: { note: Knowledge }) {
  return (
    <li className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
      <div className="flex items-center gap-2">
        <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ${TAG_STYLE[note.tag]}`}>
          {note.tag}
        </span>
        <h4 className="text-sm font-semibold text-slate-100">{note.title}</h4>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{note.body}</p>
    </li>
  )
}

const CATEGORY_LABEL: Record<KnowledgeCategory, string> = {
  concept: '核心概念',
  law: '规律原理',
  classification: '分类判断',
  experiment: '实验现象',
  safety: '安全提示',
  pitfall: '易错点',
  exam: '考法',
  life: '生活应用',
}

const LEVEL_LABEL: Record<KnowledgeLevel, string> = {
  core: '必须掌握',
  important: '重点',
  extension: '拓展',
}

export function ReactionKnowledgeCard({ note }: { note: KnowledgeNote }) {
  return (
    <li
      data-chem="json-knowledge"
      className="rounded-xl border border-slate-800 bg-slate-950/40 p-3"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-medium text-sky-300 ring-1 ring-sky-500/30">
          {CATEGORY_LABEL[note.category]}
        </span>
        <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
          {LEVEL_LABEL[note.level]}
        </span>
      </div>
      <h4 className="mt-1.5 text-sm font-semibold text-slate-100">{note.title}</h4>
      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-400">{note.body}</p>
    </li>
  )
}

function EnergyValue({ label, value }: { label: string; value: EnergyQuantity }) {
  return (
    <div className="rounded-lg bg-slate-900/80 px-2.5 py-2">
      <div className="text-[10px] text-slate-500">{label}</div>
      <div className="mt-0.5 font-mono text-xs text-slate-200">
        {`${value.value > 0 ? '+' : ''}${value.value}`.replace('-', '−')} {value.unit}
      </div>
    </div>
  )
}

export function EnergyCard({ energy }: { energy: EnergyProfile }) {
  const curve = energy.curves.find((item) => item.isDefault) ?? energy.curves[0]
  if (!curve) return null
  const values = curve.points.map((point) => point.energy)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const pad = Math.max(1, (max - min) * 0.15)
  const low = min - pad
  const high = max + pad
  const points = curve.points.map((point) => ({
    ...point,
    x: 16 + point.progress * 288,
    y: 112 - ((point.energy - low) / (high - low)) * 96,
  }))

  return (
    <section
      data-chem="energy-card"
      className="rounded-xl border border-slate-800 bg-slate-950/40 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">能量变化</h3>
        <span className={`rounded-md px-1.5 py-0.5 text-[10px] ring-1 ${energy.flow === 'exothermic' ? 'bg-rose-500/10 text-rose-200 ring-rose-500/30' : 'bg-sky-500/10 text-sky-200 ring-sky-500/30'}`}>
          {energy.flow === 'exothermic' ? '放热' : '吸热'}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <EnergyValue label="反应热 ΔH" value={energy.reactionHeat} />
        <EnergyValue label="活化能 Ea" value={energy.activationEnergy.uncatalyzed} />
        {energy.activationEnergy.catalyzed && <EnergyValue label="催化后 Ea" value={energy.activationEnergy.catalyzed} />}
        {energy.activationEnergy.reverse && <EnergyValue label="逆反应 Ea" value={energy.activationEnergy.reverse} />}
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-slate-500">{energy.reactionHeat.basis}</p>
      <svg
        className="mt-2 w-full"
        viewBox="0 0 320 128"
        role="img"
        aria-label={`${curve.label}能量曲线`}
      >
        <line x1="16" y1="112" x2="304" y2="112" stroke="#334155" strokeWidth="1" />
        <line x1="16" y1="16" x2="16" y2="112" stroke="#334155" strokeWidth="1" />
        <polyline
          points={points.map((point) => `${point.x},${point.y}`).join(' ')}
          fill="none"
          stroke={energy.flow === 'exothermic' ? '#fb7185' : '#38bdf8'}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        {points.map((point) => (
          <circle key={`${point.progress}-${point.kind}`} cx={point.x} cy={point.y} r="3" fill="#e2e8f0">
            <title>{point.label}</title>
          </circle>
        ))}
      </svg>
      <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{curve.label}</p>
      {energy.observation && <p className="mt-2 text-[11px] leading-relaxed text-slate-400">{energy.observation}</p>}
    </section>
  )
}
