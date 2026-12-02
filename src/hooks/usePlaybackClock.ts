import { useEffect } from 'react'
import { BASE_DURATION_MS, useReactionStore } from '@/store/useReactionStore'

/**
 * ChemViz · 播放时钟
 * ------------------------------------------------------------
 * 把 useReactionStore 的 isPlaying / speed 变成 progress 的增量。
 * 时长按需取：已有 JSON 时用 process.steps 的时长之和，否则回退到方案 4.3 的基准时长。
 */

const TICK_MS = 50

export default function usePlaybackClock(durationMs = BASE_DURATION_MS) {
  const isPlaying = useReactionStore((s) => s.isPlaying)
  const speed = useReactionStore((s) => s.speed)
  const advance = useReactionStore((s) => s.advance)

  useEffect(() => {
    if (!isPlaying) return
    const id = window.setInterval(
      () => advance(((TICK_MS / durationMs) * 100 * speed)),
      TICK_MS,
    )
    return () => window.clearInterval(id)
  }, [isPlaying, speed, durationMs, advance])
}
