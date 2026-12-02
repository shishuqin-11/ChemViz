import type { ReactNode } from 'react'
import { CATALOG, type CatKey } from '@/catalog/reactionCatalog'

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`flex min-h-0 flex-col rounded-2xl border border-slate-800 bg-slate-900/60 backdrop-blur-sm ${className}`}
    >
      {children}
    </div>
  )
}

export function PanelTitle({ text, extra }: { text: string; extra?: ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
      <h2 className="text-sm font-semibold tracking-wide text-slate-200">{text}</h2>
      {extra}
    </div>
  )
}

export function CatChip({ cat }: { cat: CatKey }) {
  return (
    <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ${CATALOG[cat].chip}`}>
      {CATALOG[cat].label}
    </span>
  )
}
