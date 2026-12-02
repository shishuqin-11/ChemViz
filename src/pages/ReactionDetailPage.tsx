import { useEffect, useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ReactionPlayer from '@/components/ReactionPlayer'
import Workbench from '@/components/Workbench'
import usePlaybackClock from '@/hooks/usePlaybackClock'
import { findReaction, reactionDataOf } from '@/catalog/reactionCatalog'
import { useReactionStore } from '@/store/useReactionStore'

/**
 * ChemViz · 反应详情页 /reaction/:id
 * ------------------------------------------------------------
 * 路由参数是唯一入口：直接深链进来也会把选中反应同步进 Store。
 * 左栏保留（切换即换路由），中间是真实 3D 场景，右栏是信息卡片。
 */

export default function ReactionDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const entry = findReaction(id)
  const selectedId = useReactionStore((s) => s.reactionId)
  const selectReaction = useReactionStore((s) => s.selectReaction)

  const data = reactionDataOf(entry?.id)
  const durationMs = useMemo(
    () => data?.process.steps.reduce((total, step) => total + step.durationMs, 0),
    [data],
  )

  // 深链、前进后退等入口都靠这条兜底；列表点击已在 onSelect 里提前写好 Store
  useEffect(() => {
    if (entry && selectedId !== entry.id) selectReaction(entry.id, reactionDataOf(entry.id))
  }, [entry, selectedId, selectReaction])

  usePlaybackClock(durationMs)

  if (!entry) {
    return (
      <div className="chem-proto flex h-[100dvh] flex-col items-center justify-center gap-4 bg-slate-950 px-6 text-center text-slate-100">
        <p className="text-2xl font-semibold text-slate-200">没有找到这个反应</p>
        <p className="max-w-md font-mono text-xs text-slate-500">
          /reaction/{id ?? ''} 不在反应库中，请从反应库列表进入。
        </p>
        <Link
          to="/"
          className="rounded-full bg-sky-500 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-sky-400"
        >
          返回反应库
        </Link>
      </div>
    )
  }

  return (
    <Workbench
      entry={entry}
      selectedId={entry.id}
      onSelect={(next) => {
        if (next === entry.id) return
        // 先写 Store 再跳路由：新反应物在切换的那一帧就能渲染出来
        selectReaction(next, reactionDataOf(next))
        navigate(`/reaction/${next}`)
      }}
      subtitle={`反应详情页 · /reaction/${entry.id}`}
      stage={<ReactionPlayer entry={entry} />}
      action={
        <Link
          to="/"
          className="inline-flex min-h-11 items-center rounded-full border border-slate-700 bg-slate-900/80 px-4 text-[11px] text-slate-300 transition hover:border-slate-500 hover:text-slate-100"
        >
          ← 反应库总览
        </Link>
      }
    />
  )
}
