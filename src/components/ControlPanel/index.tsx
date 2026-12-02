import { useRef } from 'react'
import { PHASE_LABELS, PHASE_STOPS, phaseIndexOf } from '@/animation/reactionTracks'
import { PROGRESS_MAX, SPEED_OPTIONS } from '@/store/useReactionStore'

/**
 * ChemViz · 播放控制条
 * ------------------------------------------------------------
 * 宽屏一行摆满，窄屏把「按钮 + 倍速」和进度条拆成两行：
 * 进度条在手指下必须够厚（可视轨道仍只有 8px，但命中区撑到 44px），
 * 拖拽用 pointer capture + dragging 标志，而不是判断 e.buttons —— 手指抬起时
 * buttons 已经归零，靠它会在最后一段位移上丢帧。
 */

export default function ControlPanel({
  playing,
  onToggle,
  onReset,
  speed,
  onSpeed,
  progress,
  onSeek,
}: {
  playing: boolean
  onToggle: () => void
  onReset: () => void
  speed: number
  onSpeed: (v: number) => void
  /** 0-100，来自 useReactionStore */
  progress: number
  /** 拖拽进度条：直接写 store 的 progress，正放与倒放走同一条时间轴 */
  onSeek: (percent: number) => void
}) {
  const barRef = useRef<HTMLDivElement>(null)
  /** 手指/鼠标是否正按在进度条上 */
  const dragging = useRef(false)
  const phaseIndex = phaseIndexOf(progress / PROGRESS_MAX)

  const seekAt = (clientX: number) => {
    const el = barRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    onSeek(((clientX - box.left) / Math.max(1, box.width)) * PROGRESS_MAX)
  }

  return (
    <div data-chem="control-panel" className="shrink-0 rounded-2xl border border-slate-800 bg-slate-900/60 px-3 py-2.5 backdrop-blur-sm lg:px-4 lg:py-3">
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggle}
            className="inline-flex h-11 min-w-[4.5rem] items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 active:scale-95 lg:w-24"
          >
            {playing ? '❙❙ 暂停' : '▶ 播放'}
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-slate-700 px-3 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:text-slate-100 active:scale-95"
          >
            ↺ <span className="hidden sm:inline">重置</span>
          </button>

          {/* 竖屏改成实心药丸而不是描边：描边会吃掉 2px，让 h-full 的倍速键只剩 42px 命中区 */}
          <div data-chem="speed-options" className="ml-auto flex h-11 items-center gap-1 rounded-xl bg-slate-800/70 px-1 lg:ml-0 lg:h-10 lg:border lg:border-slate-800 lg:bg-slate-950/50">
            <span className="hidden px-2 text-[11px] text-slate-500 lg:inline">速度</span>
            {SPEED_OPTIONS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => onSpeed(v)}
                className={`h-full min-w-11 rounded-lg px-2 font-mono text-xs transition lg:h-8 lg:px-2.5 ${
                  speed === v
                    ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {v}×
              </button>
            ))}
          </div>
        </div>

        <div className="w-full lg:min-w-[12rem] lg:flex-1">
          <div className="flex justify-between font-mono text-[11px] text-slate-400">
            <span>
              阶段 {phaseIndex + 1}/{PHASE_LABELS.length} · {PHASE_LABELS[phaseIndex]}
            </span>
            <span>{Math.round(progress)}%</span>
          </div>
          {/* 外层只管命中面积（44px 高），里层才是轨道；两者同宽，所以按外层矩形换算进度不会偏 */}
          <div
            ref={barRef}
            className="relative mt-1 flex h-11 cursor-pointer touch-none items-center lg:mt-1.5 lg:h-8"
            role="slider"
            aria-label="播放进度"
            aria-valuemin={0}
            aria-valuemax={PROGRESS_MAX}
            aria-valuenow={Math.round(progress)}
            aria-valuetext={`${PHASE_LABELS[phaseIndex]} · ${Math.round(progress)}%`}
            tabIndex={0}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 10 : 2
              if (e.key === 'ArrowLeft') onSeek(progress - step)
              else if (e.key === 'ArrowRight') onSeek(progress + step)
              else return
              e.preventDefault()
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              dragging.current = true
              seekAt(e.clientX)
            }}
            onPointerMove={(e) => {
              if (dragging.current) seekAt(e.clientX)
            }}
            onPointerUp={(e) => {
              dragging.current = false
              e.currentTarget.releasePointerCapture(e.pointerId)
            }}
            onPointerCancel={() => {
              dragging.current = false
            }}
          >
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300"
                style={{ width: `${progress}%` }}
              />
              {/* 刻度落在 PHASE_STOPS 上：拖到刻度线就是拖到动画关键帧，正着拖和倒着拖都停在同一姿态 */}
              {PHASE_STOPS.slice(1, -1).map((stop) => (
                <span
                  key={stop}
                  className="absolute top-0 h-full w-px bg-slate-950/80"
                  style={{ left: `${stop * 100}%` }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
