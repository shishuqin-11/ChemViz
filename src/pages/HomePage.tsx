import { useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import SceneStage from '@/components/SceneStage'
import Workbench from '@/components/Workbench'
import usePlaybackClock from '@/hooks/usePlaybackClock'
import { REACTIONS, findReaction, reactionDataOf } from '@/catalog/reactionCatalog'
import { useReactionStore } from '@/store/useReactionStore'

/**
 * ChemViz · 首页 /
 * ------------------------------------------------------------
 * 反应库总览：左栏可筛选，中间是宏观静态示意，右栏信息卡片。
 * 选中项写进 useReactionStore，因此从详情页返回首页时高亮与进度都还在。
 */

export default function HomePage() {
  const selectedId = useReactionStore((s) => s.reactionId)
  const progress = useReactionStore((s) => s.progress)
  const selectReaction = useReactionStore((s) => s.selectReaction)

  const entry = findReaction(selectedId) ?? REACTIONS[0]
  const data = reactionDataOf(entry.id)
  const durationMs = useMemo(
    () => data?.process.steps.reduce((total, step) => total + step.durationMs, 0),
    [data],
  )

  useEffect(() => {
    if (!selectedId) selectReaction(entry.id, reactionDataOf(entry.id))
  }, [selectedId, entry, selectReaction])

  usePlaybackClock(durationMs)

  return (
    <Workbench
      entry={entry}
      selectedId={entry.id}
      onSelect={(id) => selectReaction(id, reactionDataOf(id))}
      subtitle={`首页 · 反应库总览（初高中 ${REACTIONS.length} 个核心反应）`}
      stage={<SceneStage reaction={entry} progress={progress} />}
      action={
        <Link
          to={`/reaction/${entry.id}`}
          className="inline-flex min-h-11 items-center rounded-full bg-sky-500 px-4 text-xs font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400"
        >
          进入 3D 详情页 →
        </Link>
      }
    />
  )
}
