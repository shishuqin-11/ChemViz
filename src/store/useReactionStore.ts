import { create } from 'zustand'
import type { ReactionData } from '@/types/reaction'

/**
 * ChemViz · 反应播放状态（技术方案 4.4 数据流设计）
 * ------------------------------------------------------------
 * 用户操作 → ControlPanel（纯 UI）→ 本 Store（全局状态）
 *                                  ├─→ ReactionAnimator：按 progress 驱动动画
 *                                  ├─→ MoleculeBuilder ：按 reaction.reactants / products 渲染
 *                                  └─→ EnergyChart     ：按 progress 同步能量曲线
 */

/** 播放进度单位是百分比，0 表示反应前，100 表示生成物完全形成 */
export const PROGRESS_MIN = 0
export const PROGRESS_MAX = 100

/** 1× 倍速下完整跑完一次反应动画的时长，对齐方案 4.3 的六步动画流程（2+1+0.5+2+1+2 ≈ 9.5s） */
export const BASE_DURATION_MS = 9500

/** 播放控制条只保留慢放与正常速度，避免不常用的加速档分散注意力 */
export const SPEED_OPTIONS = [0.25, 0.5, 1] as const

export interface ReactionSelection {
  /** 选中反应的 id，始终有值，用于列表高亮 */
  reactionId: string
  /**
   * 选中反应的完整 JSON（含 reactants / products 的分子结构与 instances 坐标）。
   * 内容还没生产出来的反应为 null，此时界面只展示方程式，不进入 3D 场景。
   */
  reaction: ReactionData | null
}

interface ReactionStoreState extends ReactionSelection {
  /** 动画进度 0-100 */
  progress: number
  isPlaying: boolean
  /** 播放倍速 */
  speed: number
}

interface ReactionStoreActions {
  /** 切换反应：进度归零并暂停，避免带着上一个反应的终态播放 */
  selectReaction: (reactionId: string, reaction?: ReactionData | null) => void
  play: () => void
  pause: () => void
  togglePlay: () => void
  /** 只重置进度与播放状态，保留当前反应与倍速 */
  reset: () => void
  setSpeed: (speed: number) => void
  /** 供进度条拖拽使用 */
  setProgress: (percent: number) => void
  /** 供动画循环按帧调用；到 100% 自动停止播放 */
  advance: (deltaPercent: number) => void
}

export type ReactionStore = ReactionStoreState & ReactionStoreActions

const clampProgress = (percent: number) =>
  Math.min(PROGRESS_MAX, Math.max(PROGRESS_MIN, percent))

export const useReactionStore = create<ReactionStore>()((set, get) => ({
  reactionId: '',
  reaction: null,
  progress: PROGRESS_MIN,
  isPlaying: false,
  speed: 1,

  selectReaction: (reactionId, reaction = null) =>
    set({ reactionId, reaction, progress: PROGRESS_MIN, isPlaying: false }),

  // 播到结尾后再按播放，等同于重新播放
  play: () =>
    set((s) =>
      s.progress >= PROGRESS_MAX
        ? { progress: PROGRESS_MIN, isPlaying: true }
        : { isPlaying: true },
    ),

  pause: () => set({ isPlaying: false }),

  togglePlay: () => {
    const { isPlaying, play, pause } = get()
    isPlaying ? pause() : play()
  },

  reset: () => set({ progress: PROGRESS_MIN, isPlaying: false }),

  setSpeed: (speed) => set({ speed }),

  setProgress: (percent) => set({ progress: clampProgress(percent) }),

  advance: (deltaPercent) =>
    set((s) => {
      const progress = clampProgress(s.progress + deltaPercent)
      return { progress, isPlaying: progress >= PROGRESS_MAX ? false : s.isPlaying }
    }),
}))
