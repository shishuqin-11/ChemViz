import type { ElementSeed } from '@/types/element'

interface PeriodicTableProps {
  elements: ElementSeed[]
  selectedSymbol: string
  onSelect: (symbol: string) => void
}

export default function PeriodicTable({ elements, selectedSymbol, onSelect }: PeriodicTableProps) {
  const main = elements.filter((element) => element.atomicNumber < 57 || element.atomicNumber > 71 && element.atomicNumber < 89 || element.atomicNumber > 103)
  const lanthanides = elements.filter((element) => element.atomicNumber >= 57 && element.atomicNumber <= 71)
  const actinides = elements.filter((element) => element.atomicNumber >= 89 && element.atomicNumber <= 103)
  const families = [...new Set(elements.map((element) => element.family))]
  const cell = (element: ElementSeed, row: number, column: number) => (
    <button
      key={element.symbol}
      data-chem="periodic-element"
      type="button"
      onClick={() => onSelect(element.symbol)}
      aria-label={`${element.atomicNumber} ${element.name} ${element.symbol}`}
      title={`${element.name}（${element.symbol}）· ${element.family} · 第 ${element.period} 周期`}
      className={`relative flex min-h-11 flex-col items-center justify-center rounded-md border px-0.5 py-1 transition ${selectedSymbol === element.symbol ? 'border-sky-300 bg-sky-400/20 ring-2 ring-sky-400/30' : 'border-slate-700 hover:border-slate-400'}`}
      style={{ gridRow: row, gridColumn: column, backgroundColor: selectedSymbol === element.symbol ? undefined : `${element.modelColor}16` }}
    >
      <span className="absolute left-1 top-0.5 font-mono text-[8px] text-slate-500">{element.atomicNumber}</span>
      <span className="font-mono text-sm font-semibold text-slate-100">{element.symbol}</span>
      <span className="max-w-full truncate text-[8px] text-slate-400">{element.name}</span>
      {element.dataStatus === 'predicted' && <span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-amber-300" title="含理论预测" />}
    </button>
  )

  return (
    <section data-chem="periodic-table" className="rounded-2xl border border-slate-800 bg-slate-950/45 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="text-sm font-semibold text-slate-100">元素周期表</h3><p className="mt-1 text-[11px] text-slate-500">118 种已命名元素 · 点击方格查看原子结构；右上角黄点表示数据含理论预测</p></div>
        <span className="rounded-lg bg-slate-900 px-3 py-2 font-mono text-[11px] text-slate-400">Z = 1—118</span>
      </div>
      <div className="chem-scroll mt-5 overflow-x-auto pb-2">
        <div className="grid min-w-[760px] gap-1" style={{ gridTemplateColumns: 'repeat(18, minmax(0, 1fr))', gridTemplateRows: 'repeat(9, minmax(44px, auto))' }}>
          {main.map((element) => cell(element, element.period, element.group ?? 3))}
          {[6, 7].map((period) => <div key={period} className="flex items-center justify-center rounded-md border border-dashed border-slate-800 text-center text-[9px] leading-3 text-slate-600" style={{ gridRow: period, gridColumn: 3 }}>{period === 6 ? '57–71' : '89–103'}</div>)}
          {lanthanides.map((element, index) => cell(element, 8, index + 3))}
          {actinides.map((element, index) => cell(element, 9, index + 3))}
          <span className="self-center pr-2 text-right text-[10px] text-violet-300" style={{ gridRow: 8, gridColumn: 1 }}>镧系</span>
          <span className="self-center pr-2 text-right text-[10px] text-pink-300" style={{ gridRow: 9, gridColumn: 1 }}>锕系</span>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">{families.map((family) => {
        const sample = elements.find((element) => element.family === family)
        return <span key={family} className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/60 px-2 py-1 text-[10px] text-slate-400"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: sample?.modelColor }} />{family}</span>
      })}</div>
    </section>
  )
}
