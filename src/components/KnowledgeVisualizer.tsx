import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import ReactionPlayer from '@/components/ReactionPlayer'
import { findReaction } from '@/catalog/reactionCatalog'
import type { KnowledgeItem, KnowledgeVisual, KnowledgeVisualType } from '@/types/knowledge'

const TYPE_LABEL: Record<KnowledgeVisualType, string> = {
  concept: '概念关系图', comparison: '对比矩阵', color: '颜色与状态', formula: '公式关系图',
  reaction: '反应关联', flow: '过程路线', chart: '数据分布', experiment: '实验装置',
  periodic: '周期表定位', molecule: '微粒结构',
}

const PERIODS = [
  ['H', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'He'],
  ['Li', 'Be', '', '', '', '', '', '', '', '', '', '', 'B', 'C', 'N', 'O', 'F', 'Ne'],
  ['Na', 'Mg', '', '', '', '', '', '', '', '', '', '', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar'],
  ['K', 'Ca', 'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr'],
  ['Rb', 'Sr', 'Y', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn', 'Sb', 'Te', 'I', 'Xe'],
  ['Cs', 'Ba', 'La', 'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg', 'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn'],
  ['Fr', 'Ra', 'Ac', 'Rf', 'Db', 'Sg', 'Bh', 'Hs', 'Mt', 'Ds', 'Rg', 'Cn', 'Nh', 'Fl', 'Mc', 'Lv', 'Ts', 'Og'],
]
const LANTHANIDES = 'La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu'.split(' ')
const ACTINIDES = 'Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr'.split(' ')

function nodeColor(index: number, visual: KnowledgeVisual) {
  const palette = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#fb7185', '#22d3ee']
  return visual.nodes?.[index]?.color ?? palette[index % palette.length]
}

function ConceptGraph({ visual }: { visual: KnowledgeVisual }) {
  const nodes = visual.nodes ?? []
  const [active, setActive] = useState(0)
  const positions = nodes.map((_, index) => {
    if (nodes.length > 8) return [55 + (index % 5) * 92, 50 + Math.floor(index / 5) * 75]
    const angle = -Math.PI / 2 + index * Math.PI * 2 / Math.max(nodes.length, 1)
    const radius = nodes.length === 1 ? 0 : 118
    return [240 + Math.cos(angle) * radius, 170 + Math.sin(angle) * radius]
  })
  const byId = new Map(nodes.map((node, index) => [node.id, index]))
  const edges = (visual.edges ?? []).map((edge) => {
    const [from, to] = edge.split('>')
    return { from: byId.get(from), to: byId.get(to), label: edge.split('>').slice(2).join(' › ') }
  }).filter((edge) => edge.from !== undefined && edge.to !== undefined)

  if (!nodes.length) return <EmptyVisual />

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
      <svg data-chem="knowledge-graph" viewBox="0 0 480 340" className="h-[340px] w-full" role="img" aria-label="知识点关系图">
        <defs>
          <marker id="chem-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#64748b" /></marker>
          <filter id="chem-glow"><feGaussianBlur stdDeviation="4" result="blur" /><feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
        </defs>
        {edges.map((edge, index) => {
          const a = positions[edge.from!], b = positions[edge.to!]
          return <g key={index}>
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#475569" strokeWidth="1.5" markerEnd="url(#chem-arrow)" />
            {edge.label && <text x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2 - 7} textAnchor="middle" fill="#94a3b8" fontSize="10">{edge.label}</text>}
          </g>
        })}
        {nodes.length > 2 && nodes.map((node, index) => <line key={`spoke-${node.id}`} x1="240" y1="170" x2={positions[index][0]} y2={positions[index][1]} stroke="#334155" strokeDasharray="4 5" />)}
        {nodes.map((node, index) => {
          const [x, y] = positions[index]
          const selected = active === index
          return <g key={node.id} data-chem="knowledge-node" onClick={() => setActive(index)} className="cursor-pointer" tabIndex={0} role="button" aria-label={node.label} onKeyDown={(event) => event.key === 'Enter' && setActive(index)}>
            <circle cx={x} cy={y} r={selected ? 54 : 48} fill={`${nodeColor(index, visual)}18`} stroke={nodeColor(index, visual)} strokeWidth={selected ? 3 : 1.4} filter={selected ? 'url(#chem-glow)' : undefined} />
            <text x={x} y={y - 3} textAnchor="middle" fill="#e2e8f0" fontSize="12" fontWeight="600">{node.label.slice(0, 12)}</text>
            {node.label.length > 12 && <text x={x} y={y + 13} textAnchor="middle" fill="#94a3b8" fontSize="9">{node.label.slice(12, 24)}</text>}
          </g>
        })}
      </svg>
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <p className="text-[10px] uppercase tracking-widest text-slate-500">当前节点</p>
        <h3 className="mt-2 text-sm font-semibold" style={{ color: nodeColor(active, visual) }}>{nodes[active]?.label}</h3>
        <p className="mt-3 text-xs leading-6 text-slate-400">点击图中节点切换焦点；箭头表示推导、转化或因果关系。</p>
        {!!visual.steps?.length && <ol className="mt-4 space-y-2 text-[11px] leading-5 text-slate-300">{visual.steps.map((step, index) => <li key={index}>{index + 1}. {step}</li>)}</ol>}
      </div>
    </div>
  )
}

function ComparisonView({ visual }: { visual: KnowledgeVisual }) {
  const nodes = visual.nodes ?? []
  return (
    <div data-chem="comparison-view" className="grid gap-3 md:grid-cols-2">
      {nodes.map((node, index) => <div key={node.id} className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"><div className="flex items-center gap-3"><span className="h-3 w-3 rounded-full" style={{ background: nodeColor(index, visual) }} /><h3 className="text-sm font-semibold text-slate-200">{node.label}</h3></div><p className="mt-3 text-xs leading-6 text-slate-500">对照条目 {index + 1} / {nodes.length}；结合正文比较条件、现象、结构或性质。</p></div>)}
      {!nodes.length && <EmptyVisual />}
    </div>
  )
}

function FormulaView({ visual }: { visual: KnowledgeVisual }) {
  return (
    <div data-chem="formula-view" className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        {(visual.equations ?? []).map((equation, index) => (
          <div key={index} className="rounded-xl border border-sky-500/20 bg-sky-500/5 p-5 text-center font-mono text-lg leading-8 text-sky-100">{equation}</div>
        ))}
      </div>
      {!!visual.nodes?.length && <ConceptGraph visual={visual} />}
      {!!visual.steps?.length && <FlowView visual={visual} />}
    </div>
  )
}

function FlowView({ visual }: { visual: KnowledgeVisual }) {
  const steps = visual.steps ?? visual.nodes?.map((node) => node.label) ?? []
  const [active, setActive] = useState(0)
  return (
    <div data-chem="flow-view" className="rounded-xl border border-slate-800 bg-slate-950/50 p-5">
      <div className="flex items-center gap-2 overflow-x-auto pb-2">
        {steps.map((step, index) => <div key={index} className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => setActive(index)} className={`rounded-lg border px-3 py-2 text-left text-xs transition ${active === index ? 'border-sky-400 bg-sky-500/15 text-sky-100' : 'border-slate-700 bg-slate-900 text-slate-400'}`}>
            <span className="mr-2 font-mono text-[10px] text-slate-500">{String(index + 1).padStart(2, '0')}</span>{step.length > 18 ? `${step.slice(0, 18)}…` : step}
          </button>
          {index < steps.length - 1 && <span className="text-slate-600">→</span>}
        </div>)}
      </div>
      {steps[active] && <div className="mt-4 min-h-20 rounded-lg bg-slate-900/70 p-4 text-sm leading-7 text-slate-200">{steps[active]}</div>}
    </div>
  )
}

function ChartView({ visual }: { visual: KnowledgeVisual }) {
  const data = visual.series ?? visual.nodes?.map((node) => ({ label: node.label, value: 1 })) ?? []
  const max = Math.max(...data.map((point) => Math.abs(point.value)), 1)
  return (
    <div data-chem="chart-view" className="rounded-xl border border-slate-800 bg-slate-950/50 p-5">
      <div className="flex h-56 items-end gap-3 border-b border-slate-700">
        {data.map((point, index) => <div key={index} className="flex h-full min-w-10 flex-1 flex-col items-center justify-end gap-2">
          <span className="font-mono text-[10px] text-slate-400">{point.value}</span>
          <div className="w-full max-w-16 rounded-t-md bg-gradient-to-t from-sky-600 to-cyan-300 transition-all hover:brightness-125" style={{ height: `${Math.max(4, Math.abs(point.value) / max * 75)}%` }} title={`${point.label}: ${point.value}`} />
          <span className="h-8 shrink-0 text-center text-[10px] leading-4 text-slate-400">{point.label}</span>
        </div>)}
      </div>
      <p className="mt-3 text-[10px] text-slate-500">柱高按条目相对值归一化；具体数值以卡片说明为准。</p>
    </div>
  )
}

function PeriodicView({ item }: { item: KnowledgeItem }) {
  const text = `${item.title} ${item.summary} ${item.visual.nodes?.map((node) => node.label).join(' ')}`
  const mentioned = PERIODS.flat().filter((symbol, index, array) => symbol && array.indexOf(symbol) === index && new RegExp(`(^|[^A-Za-z])${symbol}([^A-Za-z]|$)`).test(text))
  const highlighted = mentioned.length ? mentioned : ['H', 'C', 'N', 'O', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ca', 'Fe', 'Cu']
  return (
    <div data-chem="periodic-view" className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/50 p-4">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-[repeat(18,minmax(0,1fr))] gap-1">
          {PERIODS.flatMap((row, rowIndex) => row.map((symbol, column) => <div key={`${rowIndex}-${column}-${symbol}`} className={`flex h-9 items-center justify-center rounded border font-mono text-[11px] ${!symbol ? 'border-transparent' : highlighted.includes(symbol) ? 'border-amber-400 bg-amber-400/20 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,.12)]' : 'border-slate-800 bg-slate-900/70 text-slate-500'}`} title={symbol ? `第${rowIndex + 1}周期 第${column + 1}族` : ''}>{symbol}</div>))}
        </div>
        <div className="mt-2 grid grid-cols-[repeat(15,minmax(0,1fr))] gap-1 pl-[9.5%]">
          {[...LANTHANIDES, ...ACTINIDES].map((symbol, index) => <div key={symbol} className={`flex h-7 items-center justify-center rounded border font-mono text-[9px] ${highlighted.includes(symbol) ? 'border-amber-400 bg-amber-400/20 text-amber-200' : 'border-slate-800 bg-slate-900 text-slate-600'} ${index >= 15 ? 'mt-5' : ''}`}>{symbol}</div>)}
        </div>
        <p className="mt-4 text-xs text-slate-400">高亮：{highlighted.join('、')}。横向比较金属性/非金属性，纵向比较电子层数与价电子。</p>
      </div>
    </div>
  )
}

function ExperimentView({ visual }: { visual: KnowledgeVisual }) {
  const [step, setStep] = useState(0)
  return (
    <div data-chem="experiment-view" className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <div className="relative flex h-72 items-end justify-center overflow-hidden rounded-xl border border-slate-800 bg-slate-950/50 pb-7">
        <svg viewBox="0 0 420 260" className="h-full w-full" aria-label="实验装置示意">
          <defs><linearGradient id="liquid" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#38bdf8" stopOpacity=".65" /><stop offset="1" stopColor="#2563eb" stopOpacity=".3" /></linearGradient></defs>
          <path d="M145 25H275V210Q275 230 255 230H165Q145 230 145 210Z" fill="#0f172a" stroke="#64748b" strokeWidth="3" />
          <path d="M149 155Q210 {step ? 145 : 162} 271 155V208Q271 225 252 225H168Q149 225 149 208Z" fill="url(#liquid)" />
          <path d="M210 25V155M178 55H242" stroke="#94a3b8" strokeWidth="3" />
          <rect x="203" y="40" width="14" height="25" rx="4" fill={step ? '#fbbf24' : '#475569'} />
          <path d="M145 115H88V230M275 115H332V230" fill="none" stroke="#64748b" strokeWidth="5" />
          <circle cx="145" cy="115" r="7" fill="#94a3b8" /><circle cx="275" cy="115" r="7" fill="#94a3b8" />
          {[0, 1, 2, 3, 4].map((index) => <circle key={index} cx={index % 2 ? 232 : 190} cy={175 - index * 11 - (step ? index * 5 : 0)} r={4 + index % 3} fill="#bae6fd" opacity={0.35 + index * 0.1} />)}
          <text x="210" y="249" textAnchor="middle" fill="#94a3b8" fontSize="12">{visual.type === 'experiment' ? '操作步骤与现象联动示意' : '微粒状态示意'}</text>
        </svg>
      </div>
      <div className="space-y-2">
        {(visual.steps ?? visual.nodes?.map((node) => node.label) ?? ['观察装置', '控制变量', '记录现象']).map((label, index) => <button type="button" key={index} onClick={() => setStep(index)} className={`w-full rounded-lg border p-3 text-left text-xs leading-6 ${step === index ? 'border-amber-400/60 bg-amber-400/10 text-amber-100' : 'border-slate-800 bg-slate-900/60 text-slate-400'}`}><span className="mr-3 font-mono text-slate-500">{index + 1}</span>{label}</button>)}
      </div>
    </div>
  )
}

function ColorView({ visual }: { visual: KnowledgeVisual }) {
  const nodes = visual.nodes ?? []
  const palette = ['#f8fafc', '#facc15', '#3b82f6', '#111827', '#b91c1c', '#65a30d', '#7e22ce']
  return (
    <div data-chem="color-view" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {nodes.map((node, index) => {
        const raw = node.color ?? ''
        const hex = /^#[0-9a-f]{6}$/i.test(raw) ? raw : palette[index % palette.length]
        return <div key={node.id} className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900">
          <div className="h-20" style={{ background: hex }} />
          <div className="p-3"><p className="text-xs font-medium text-slate-200">{node.label}</p>{raw && <p className="mt-1 text-[10px] text-slate-500">{raw}</p>}</div>
        </div>
      })}
    </div>
  )
}

function MoleculeView({ visual }: { visual: KnowledgeVisual }) {
  const atoms = visual.nodes ?? []
  const [active, setActive] = useState(0)
  return (
    <div data-chem="molecule-view" className="grid gap-4 lg:grid-cols-[1fr_16rem]">
      <svg viewBox="0 0 480 320" className="h-[320px] w-full" role="img" aria-label="微粒结构示意">
        <circle cx="240" cy="160" r="112" fill="none" stroke="#334155" strokeDasharray="5 7" />
        <circle cx="240" cy="160" r="72" fill="#38bdf808" stroke="#38bdf855" />
        {atoms.map((atom, index) => {
          const angle = -Math.PI / 2 + index * Math.PI * 2 / Math.max(atoms.length, 1)
          const x = 240 + Math.cos(angle) * 112, y = 160 + Math.sin(angle) * 112
          return <g key={atom.id} className="cursor-pointer" onClick={() => setActive(index)}>
            <line x1="240" y1="160" x2={x} y2={y} stroke="#64748b" strokeWidth="4" />
            <circle cx={x} cy={y} r={index === 0 ? 32 : 25} fill={`${nodeColor(index, visual)}30`} stroke={nodeColor(index, visual)} strokeWidth={active === index ? 3 : 1.5} />
            <text x={x} y={y + 5} textAnchor="middle" fill="#e2e8f0" fontSize={atom.label.length > 4 ? 9 : 14} fontWeight="600">{atom.label.slice(0, 6)}</text>
          </g>
        })}
        <circle cx="240" cy="160" r="20" fill="#0f172a" stroke="#94a3b8" />
        <text x="240" y="165" textAnchor="middle" fill="#cbd5e1" fontSize="11">核</text>
      </svg>
      <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4"><p className="text-[10px] text-slate-500">结构要点</p><h3 className="mt-2 text-sm font-semibold text-sky-200">{atoms[active]?.label ?? '原子微粒'}</h3><p className="mt-3 text-xs leading-6 text-slate-400">内层表示原子核，环上节点表示组成微粒；连线只表达组成关系，不代表真实键长或空间构型。</p>{!!visual.equations?.length && <code className="mt-4 block rounded bg-slate-800 p-2 text-xs text-cyan-200">{visual.equations[0]}</code>}</div>
    </div>
  )
}

function EmptyVisual() {
  return <div data-chem="knowledge-empty" className="rounded-xl border border-dashed border-slate-700 p-10 text-center text-sm text-slate-500">此条目使用右侧结构化说明呈现。</div>
}

function ReactionView({ item }: { item: KnowledgeItem }) {
  const ids = item.visual.reactionIds ?? []
  const [playingId, setPlayingId] = useState<string | null>(null)
  if (!ids.length) return <EmptyVisual />
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {ids.map((id) => {
          const reaction = findReaction(id)
          if (!reaction) return null
          return <button key={id} type="button" data-chem="related-reaction" onClick={() => setPlayingId(id)} className={`rounded-lg border px-3 py-2 text-xs ${playingId === id ? 'border-sky-400 bg-sky-500/15 text-sky-100' : 'border-slate-700 bg-slate-900 text-slate-300'}`}>{reaction.name}</button>
        })}
      </div>
      {playingId && <div data-chem="knowledge-3d" className="h-[430px]"><ReactionPlayer entry={findReaction(playingId)!} /></div>}
      <Link to={`/reaction/${playingId ?? ids[0]}`} className="inline-flex rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950">进入完整 3D 反应页 →</Link>
    </div>
  )
}

function VisualBody({ item }: { item: KnowledgeItem }) {
  const visual = item.visual
  switch (visual.type) {
    case 'periodic': return <PeriodicView item={item} />
    case 'color': return <ColorView visual={visual} />
    case 'chart': return <ChartView visual={visual} />
    case 'flow': return <FlowView visual={visual} />
    case 'formula': return <FormulaView visual={visual} />
    case 'experiment': return <ExperimentView visual={visual} />
    case 'molecule': return <MoleculeView visual={visual} />
    case 'reaction': return item.visual.reactionIds?.length ? <ReactionView item={item} /> : <FormulaView visual={visual} />
    case 'comparison': return <ComparisonView visual={visual} />
    case 'concept':
    default:
      if (visual.steps?.length && !visual.nodes?.length) return <FlowView visual={visual} />
      return <ConceptGraph visual={visual} />
  }
}

export default function KnowledgeVisualizer({ item }: { item: KnowledgeItem }) {
  const equations = useMemo(() => item.visual.equations ?? [], [item])
  return (
    <section data-chem="knowledge-visualizer" className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/30">
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
        <div><p className="text-[10px] uppercase tracking-[.2em] text-slate-500">Interactive model</p><h2 className="mt-1 text-sm font-semibold text-slate-200">{TYPE_LABEL[item.visual.type]}</h2></div>
        <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-[10px] text-sky-300">可交互示意</span>
      </div>
      <div className="p-4 sm:p-5"><VisualBody item={item} /></div>
      {!!equations.length && item.visual.type !== 'formula' && <div className="border-t border-slate-800 bg-slate-950/40 px-5 py-4"><p className="mb-2 text-[10px] text-slate-500">关联表达式</p><div className="flex flex-wrap gap-2">{equations.map((equation, index) => <code key={index} className="rounded bg-slate-800 px-2 py-1 text-xs text-cyan-200">{equation}</code>)}</div></div>}
    </section>
  )
}
