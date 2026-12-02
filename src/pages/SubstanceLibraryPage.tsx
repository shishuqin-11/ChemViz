import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import SubstanceStructureViewer from '@/components/SubstanceStructureViewer'
import AtomicStructureViewer from '@/components/AtomicStructureViewer'
import PeriodicTable from '@/components/PeriodicTable'
import { SUBSTANCES_LIBRARY, SUBSTANCE_CATEGORIES, PERIODIC_ELEMENTS, STATE_LABEL, findSubstance, type SubstanceRecord } from '@/catalog/substanceCatalog'
import { GRADE_LABEL, REACTIONS, molecularMass, prettyFormula, reactionDataOf } from '@/catalog/reactionCatalog'

type DetailTab = 'structure' | 'atom' | 'periodic' | 'state'
const SOURCE_LABEL: Record<SubstanceRecord['source'], string> = {
  'reaction-data': '反应数据仓',
  standalone: '独立结构数据',
  'element-table': '元素基础数据',
}

function Composition({ item }: { item: SubstanceRecord }) {
  return <div className="flex flex-wrap gap-2">{item.composition.map((part) => <span key={part.element} className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-1.5 text-xs text-slate-300"><span className="mr-2 font-mono text-sky-300">{part.element}</span>× {part.count}</span>)}</div>
}

export default function SubstanceLibraryPage() {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [tab, setTab] = useState<DetailTab>(() => findSubstance(params.get('id'), params.get('formula'))?.kind === 'element' ? 'atom' : 'structure')
  const [filtersOpen, setFiltersOpen] = useState(true)
  const selected = findSubstance(params.get('id'), params.get('formula'))
  const normalized = query.trim().toLowerCase()
  const filtered = useMemo(() => SUBSTANCES_LIBRARY.filter((item) => {
    const inCategory = category === null || item.category === category
    const elementText = item.element ? `${item.element.englishName} ${item.element.family} ${item.element.atomicNumber} ${item.element.electronConfiguration} 第${item.element.period}周期 ${item.element.group ? `第${item.element.group}族` : ''}` : ''
    const text = `${item.name} ${item.formula} ${item.appearance} ${item.description} ${item.tags.join(' ')} ${elementText}`.toLowerCase()
    return inCategory && (!normalized || text.includes(normalized))
  }), [category, normalized])

  useEffect(() => {
    setTab(selected?.kind === 'element' ? 'atom' : 'structure')
  }, [selected?.id])

  if (!selected) {
    return <div className="chem-proto flex h-[100dvh] items-center justify-center bg-slate-950 p-6 text-slate-100"><div className="max-w-md text-center"><h1 className="text-xl font-semibold">未找到该物质</h1><p className="mt-3 text-sm leading-6 text-slate-400">请求的 id 或化学式不在物质结构库中，未用其他物质代替显示。</p><Link to="/substances" className="mt-5 inline-flex rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950">返回物质库</Link></div></div>
  }

  const select = (id: string) => {
    const next = new URLSearchParams(params)
    next.delete('formula')
    next.set('id', id)
    setParams(next, { replace: true })
    setTab('structure')
  }

  const selectElement = (symbol: string) => {
    const item = SUBSTANCES_LIBRARY.find((entry) => entry.kind === 'element' && entry.formula === symbol)
    if (item) select(item.id)
  }

  const mass = selected.element?.atomicMass ?? molecularMass(selected.formula)
  const massText = selected.element
    ? selected.element.atomicMassBasis === 'mass-number' ? `[${selected.element.atomicMass}]` : mass.toFixed(3)
    : Number.isNaN(mass) ? '—' : mass.toFixed(3)
  const selectedCharge = selected.molecule.netCharge ?? selected.molecule.atoms.reduce((sum, atom) => sum + (atom.charge ?? 0), 0)
  const relatedReactions = selected.relatedReactionIds.flatMap((id) => {
    const entry = REACTIONS.find((reaction) => reaction.id === id)
    if (!entry) return []
    const data = reactionDataOf(id)
    return [{ id, name: entry.name, equation: data?.equation ?? '', grade: GRADE_LABEL[entry.grade], typeLabel: entry.typeLabel }]
  })
  return (
    <div className="chem-proto flex h-[100dvh] flex-col overflow-hidden bg-slate-950 text-slate-100">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
        <div className="flex items-center gap-3">
          <Link to="/" className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-cyan-500 font-bold text-slate-950" aria-label="返回反应库">C</Link>
          <div><h1 className="text-base font-semibold">物质与结构库 <span className="ml-2 text-xs font-normal text-slate-500">反应物与生成物的基础状态仓</span></h1><p className="mt-0.5 text-[10px] text-slate-500">{SUBSTANCES_LIBRARY.length} 个物质与元素条目 · 组成、相态、颜色与结构</p></div>
        </div>
        <div className="flex items-center gap-2">
          <label className="relative"><span className="sr-only">搜索物质</span><input data-chem="substance-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索名称、化学式、状态…" className="h-10 w-64 rounded-xl border border-slate-800 bg-slate-900 pl-9 pr-3 text-xs outline-none placeholder:text-slate-600 focus:border-sky-500/60" /><span className="pointer-events-none absolute left-3 top-2.5 text-slate-500">⌕</span></label>
          <button data-chem="substance-toggle-filters" type="button" onClick={() => setFiltersOpen((open) => !open)} className="h-10 rounded-xl border border-slate-800 bg-slate-900 px-3 text-xs text-slate-300">{filtersOpen ? '收起分类' : '展开分类'}</button>
          <Link to="/knowledge" className="hidden h-10 items-center rounded-xl border border-slate-800 bg-slate-900 px-3 text-xs text-slate-300 sm:inline-flex">反应过程</Link>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-3 p-3">
        {filtersOpen && <aside data-chem="substance-categories" className="chem-scroll hidden w-52 shrink-0 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/30 p-2 lg:block">
          <button type="button" data-chem="substance-category" onClick={() => setCategory(null)} className={`mb-1 w-full rounded-lg px-3 py-2 text-left text-xs ${category === null ? 'bg-sky-500/15 text-sky-200' : 'text-slate-400 hover:bg-slate-800'}`}><span className="font-semibold">全部物质</span><span className="float-right font-mono text-[10px] text-slate-500">{SUBSTANCES_LIBRARY.length}</span></button>
          {SUBSTANCE_CATEGORIES.map((item) => <button key={item} data-chem="substance-category" type="button" onClick={() => setCategory(item)} className={`w-full rounded-lg px-3 py-2 text-left text-xs ${category === item ? 'bg-sky-500/15 text-sky-200' : 'text-slate-400 hover:bg-slate-800'}`}>{item}<span className="float-right font-mono text-[10px] text-slate-600">{SUBSTANCES_LIBRARY.filter((entry) => entry.category === item).length}</span></button>)}
        </aside>}

        <section data-chem="substance-results" className="chem-scroll w-full shrink-0 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/30 lg:w-[21rem]">
          <div className="sticky top-0 z-10 border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur"><div className="flex items-center justify-between"><h2 className="text-xs font-semibold">{category ?? '全部物质'}</h2><span data-chem="substance-count" className="font-mono text-[10px] text-slate-500">{filtered.length}</span></div><p className="mt-1 text-[10px] text-slate-500">元素原子与具体物质分开标注</p></div>
          <div className="space-y-1 p-2">{filtered.map((item) => <button key={item.id} data-chem="substance-item" type="button" onClick={() => select(item.id)} className={`w-full rounded-xl border px-3 py-3 text-left transition ${selected.id === item.id ? 'border-sky-500/50 bg-sky-500/10' : 'border-transparent hover:border-slate-800 hover:bg-slate-800/50'}`}>
            <div className="flex items-center justify-between"><span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-400">{item.category}</span><span className="text-[9px] text-slate-500">{STATE_LABEL[item.state]}</span></div>
            <div className="mt-2 flex items-baseline gap-2"><h3 className={`text-sm font-semibold ${selected.id === item.id ? 'text-sky-100' : 'text-slate-200'}`}>{item.name}</h3><span className="font-mono text-xs text-sky-300">{prettyFormula(item.formula)}</span>{item.element && <span className="ml-auto font-mono text-[9px] text-slate-600">Z={item.element.atomicNumber}</span>}</div>
            <p className="mt-1 line-clamp-1 text-[10px] text-slate-500">{item.appearance}</p>
            <p className="mt-2 font-mono text-[9px] text-slate-600">{item.composition.map((part) => `${part.element}${part.count}`).join(' · ')}</p>
          </button>)}{!filtered.length && <div className="p-8 text-center text-xs text-slate-500">没有匹配物质。</div>}</div>
        </section>

        <main data-chem="substance-detail" className="chem-scroll min-w-0 flex-1 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900/20 p-4 sm:p-5">
          <div className="mx-auto w-full max-w-[1600px]">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><div className="flex flex-wrap items-center gap-2 text-[10px]"><span className="rounded-full bg-sky-500/10 px-3 py-1 text-sky-300">{selected.category}</span><span className="rounded-full bg-slate-800 px-3 py-1 text-slate-400">{STATE_LABEL[selected.state]}</span><span className="text-slate-500">{SOURCE_LABEL[selected.source]}</span></div><h2 data-chem="substance-title" className="mt-3 text-2xl font-semibold">{selected.name}</h2><p data-chem="substance-formula" className="mt-1 font-mono text-xl text-cyan-200">{prettyFormula(selected.formula)}</p></div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/50 px-4 py-3 text-right"><p className="text-[10px] text-slate-500">{selected.element ? selected.element.atomicMassBasis === 'mass-number' ? '相对原子质量 / 代表同位素质量数' : '相对原子质量' : '相对分子质量 / 相对原子质量'}</p><p className="mt-1 font-mono text-lg text-slate-200">{massText}</p></div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2 border-b border-slate-800 pb-3">
              {(selected.kind === 'element'
                ? [['atom','原子结构'],['periodic','周期表'],['state','基础状态']] as const
                : [['structure','3D 结构'],['state','基础状态']] as const
              ).map(([key,label]) => <button key={key} data-chem="substance-tab" type="button" onClick={() => setTab(key)} className={`rounded-lg px-4 py-2 text-xs ${tab === key ? 'bg-sky-500/15 text-sky-200 ring-1 ring-sky-500/30' : 'text-slate-400 hover:bg-slate-800'}`}>{label}</button>)}
            </div>

            {tab === 'atom' && selected.element && <div className="mt-5 space-y-4"><AtomicStructureViewer key={selected.id} element={selected.element} /><div className="grid gap-4 xl:grid-cols-2"><div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4"><h3 className="text-xs font-semibold text-slate-300">元素基础说明</h3><p className="mt-3 text-sm leading-7 text-slate-300">{selected.description}</p><p className="mt-3 text-[11px] text-slate-500">第 {selected.element.period} 周期 · {selected.element.group ? `第 ${selected.element.group} 族` : 'f 区'} · {selected.element.block} 区 · {selected.element.family}</p></div><div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4"><h3 className="text-xs font-semibold text-slate-300">原子组成</h3><div className="mt-3"><Composition item={selected} /></div><p className="mt-4 text-[11px] leading-5 text-slate-500">原子序数 {selected.element.atomicNumber}；中性原子含 {selected.element.atomicNumber} 个质子和 {selected.element.atomicNumber} 个电子。单原子球模型不表示金属晶格。</p></div></div></div>}

            {tab === 'periodic' && <div className="mt-5"><PeriodicTable elements={PERIODIC_ELEMENTS} selectedSymbol={selected.formula} onSelect={selectElement} /></div>}

            {tab === 'structure' && <div className="mt-5 grid items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.75fr)]"><div className="space-y-3"><SubstanceStructureViewer key={selected.id} data={selected.molecule} />{selected.molecule.resonance && <div data-chem="resonance-note" className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-4"><div className="flex flex-wrap items-center gap-3"><h3 className="text-xs font-semibold text-amber-100">{selected.molecule.resonance.label}</h3><span className="font-mono text-sm text-amber-200">{selected.molecule.resonance.forms.join(' ↔ ')}</span></div><p className="mt-2 text-xs leading-6 text-amber-100/80">{selected.molecule.resonance.note}</p></div>}</div><div className="space-y-4"><div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4"><h3 className="text-xs font-semibold text-slate-300">结构说明</h3><p className="mt-3 text-sm leading-7 text-slate-300">{selected.description}</p><p className="mt-3 text-[11px] leading-5 text-slate-500">{selected.geometry}。元素球颜色由全局元素表决定，数据仓不重复存储渲染色。</p></div><div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4"><h3 className="text-xs font-semibold text-slate-300">原子组成</h3><div className="mt-3"><Composition item={selected} /></div><p className="mt-4 text-[11px] leading-5 text-slate-500">共 {selected.molecule.atoms.length} 个原子、{selected.molecule.bonds.length} 条化学键；坐标单位：{selected.molecule.units === 'angstrom' ? '埃（Å）' : '场景单位'}。</p>{!!selectedCharge && <p data-chem="ion-charge-explanation" className={`mt-2 text-[11px] leading-5 ${selectedCharge < 0 ? 'text-cyan-300' : 'text-orange-300'}`}>净电荷 {selectedCharge > 0 ? `+${selectedCharge}` : selectedCharge}：相比中性粒子{selectedCharge < 0 ? `多 ${Math.abs(selectedCharge)} 个电子` : `缺少 ${selectedCharge} 个电子`}。3D 光晕与电荷标记用于区分离子和中性分子。</p>}</div></div></div>}

            {tab === 'state' && <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[
                ['物质名称',selected.name],
                ['化学式',prettyFormula(selected.formula)],
                ['通常状态',selected.observedStates.map((state) => STATE_LABEL[state]).join(' / ')],
                ['颜色与外观',selected.color],
                ['宏观形态',selected.appearance],
                ['结构类型',selected.geometry],
                ['净电荷',selectedCharge ? `${selectedCharge > 0 ? `+${selectedCharge}` : selectedCharge}（${selectedCharge < 0 ? '阴离子' : '阳离子'}）` : '0（中性）'],
                ['数据来源',SOURCE_LABEL[selected.source]],
                ['关联反应',`${selected.relatedReactionIds.length} 条`],
                ...(selected.element ? [
                  ['原子序数',String(selected.element.atomicNumber)],
                  ['周期 / 族 / 区',`第 ${selected.element.period} 周期 · ${selected.element.group ? `第 ${selected.element.group} 族` : 'f 区'} · ${selected.element.block} 区`],
                  ['元素分类',selected.element.family],
                  ['电子层排布',selected.element.shells.join(' → ')],
                  ['电子排布式',selected.element.electronConfiguration],
                  ['数据性质',selected.element.dataStatus === 'predicted' ? '含理论预测' : '已确认基础数据'],
                ] : []),
              ].map(([label,value]) => <div key={label} className="rounded-xl border border-slate-800 bg-slate-950/40 p-4"><p className="text-[10px] text-slate-500">{label}</p><p className="mt-2 break-words text-sm leading-6 text-slate-200">{value}</p></div>)}
              <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 md:col-span-2 xl:col-span-3"><h3 className="text-xs font-semibold text-slate-300">基础状态说明</h3><p className="mt-3 text-sm leading-7 text-slate-300">{selected.description}</p><div className="mt-4"><Composition item={selected} /></div></div>
            </div>}

            {!!relatedReactions.length && <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-950/40 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-semibold text-slate-300">参与的反应</h3><span className="text-[10px] text-slate-500">共 {relatedReactions.length} 条 · 显示真实反应名称与方程式</span></div><div className="mt-3 grid gap-3 xl:grid-cols-2">{relatedReactions.map((reaction) => <Link key={reaction.id} data-chem="substance-reaction" to={`/reaction/${reaction.id}`} className="group rounded-xl border border-slate-800 bg-slate-900/45 p-4 transition hover:border-sky-500/50 hover:bg-sky-500/5"><div className="flex flex-wrap items-center gap-2 text-[10px]"><span className="rounded-md bg-sky-500/10 px-2 py-0.5 text-sky-300">{reaction.grade}</span></div><h4 className="mt-2 text-sm font-semibold leading-6 text-slate-100 group-hover:text-sky-100">{reaction.name}</h4><p className="mt-2 break-words font-mono text-xs leading-6 text-cyan-100">{reaction.equation}</p><p className="mt-2 text-[10px] leading-5 text-slate-500">{reaction.typeLabel}</p><span className="mt-3 inline-flex text-[11px] text-sky-300">查看 3D 反应 →</span></Link>)}</div></section>}
          </div>
        </main>
      </div>
    </div>
  )
}
