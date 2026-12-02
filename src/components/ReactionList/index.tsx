import { useMemo, useState } from 'react'
import { Panel, PanelTitle } from '@/components/Panel'
import {
  CATALOG,
  GRADE_LABEL,
  REACTIONS,
  equationText,
  filterReactions,
  type CatKey,
  type Grade,
} from '@/catalog/reactionCatalog'

/**
 * ChemViz · 反应库左栏
 * ------------------------------------------------------------
 * 只负责「筛选 + 选中态展示」，选中哪个反应由调用方决定：
 * 首页用它做本地预览，详情页用它做路由跳转。
 */

export interface ReactionListProps {
  /** 当前高亮的反应 id */
  selectedId: string
  /** 点击列表项时回传 id */
  onPick: (id: string) => void
  className?: string
}

export default function ReactionList({ selectedId, onPick, className }: ReactionListProps) {
  const [grade, setGrade] = useState<Grade | 'all'>('all')
  const [cat, setCat] = useState<CatKey | 'all'>('all')

  const filtered = useMemo(() => filterReactions(grade, cat), [grade, cat])

  return (
    <Panel className={className ?? 'min-h-0 flex-1 lg:flex-none lg:w-72'}>
      <PanelTitle
        text="反应库"
        extra={
          <span className="font-mono text-[11px] text-slate-500">
            {filtered.length} / {REACTIONS.length}
          </span>
        }
      />

      <div className="shrink-0 space-y-3 border-b border-slate-800 p-3">
        <div className="flex rounded-xl bg-slate-950/60 p-1 ring-1 ring-slate-800">
          {(['all', 'junior', 'senior'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGrade(g)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                grade === g
                  ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {g === 'all' ? '全部学段' : GRADE_LABEL[g]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setCat('all')}
            className={`rounded-lg px-2 py-1 text-[11px] ring-1 transition ${
              cat === 'all'
                ? 'bg-slate-100 text-slate-900 ring-slate-100'
                : 'bg-slate-950/50 text-slate-400 ring-slate-800 hover:text-slate-200'
            }`}
          >
            全部类型
          </button>
          {(Object.keys(CATALOG) as CatKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setCat(key)}
              className={`rounded-lg px-2 py-1 text-[11px] ring-1 transition ${
                cat === key
                  ? CATALOG[key].chip
                  : 'bg-slate-950/50 text-slate-400 ring-slate-800 hover:text-slate-200'
              }`}
            >
              {CATALOG[key].label}
            </button>
          ))}
        </div>
      </div>

      <ul className="chem-scroll min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {filtered.map((r) => {
          const active = r.id === selectedId
          return (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => onPick(r.id)}
                className={`w-full rounded-xl border px-3 py-3 text-left transition ${
                  active
                    ? 'border-sky-500/50 bg-sky-500/10'
                    : 'border-slate-800 bg-slate-950/40 hover:border-slate-700 hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-sky-300' : 'bg-slate-700'}`} />
                  <span className={`text-sm font-medium ${active ? 'text-sky-100' : 'text-slate-200'}`}>
                    {r.name}
                  </span>
                </div>
                <p className="mt-1.5 truncate pl-3.5 font-mono text-[11px] text-slate-400">{equationText(r)}</p>
              </button>
            </li>
          )
        })}
        {filtered.length === 0 && (
          <li className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
            当前筛选条件下没有反应
          </li>
        )}
      </ul>
    </Panel>
  )
}
