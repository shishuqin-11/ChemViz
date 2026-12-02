import { create } from 'zustand'
import type { PickableAtom } from '@/engine/picking'

/**
 * ChemViz · 场景拾取状态（隐式交互）
 * ------------------------------------------------------------
 * 3D 场景没有控件，只有「看哪儿」这一件事需要状态：悬停中的原子与点选固定的原子。
 * 渲染层在逐帧写入时读 hover / selected 的 key 做高亮，卡片层读同一份状态决定弹不弹——
 * 两边只认 key 与那份只读描述，不互相持有引用，切换原子时不会留下半个悬空对象。
 */

export interface PickingState {
  /** 鼠标正压着的那颗原子，null = 没有 */
  hover: PickableAtom | null
  /** 点击固定住的原子；再点空白处取消 */
  selected: PickableAtom | null
}

export interface PickingActions {
  setHover: (item: PickableAtom | null) => void
  /** 点击：同一颗再点一次取消固定 */
  toggleSelect: (item: PickableAtom | null) => void
  clear: () => void
}

export type PickingStore = PickingState & PickingActions

export const usePickingStore = create<PickingStore>()((set, get) => ({
  hover: null,
  selected: null,

  // 每帧都会调用，key 没变时原样返回 state，免得整棵 DOM 跟着鼠标重渲染
  setHover: (item) =>
    set((s) => (s.hover?.key === (item?.key ?? null) ? s : { hover: item })),

  toggleSelect: (item) =>
    set(
      get().selected?.key === item?.key || item === null
        ? { selected: null }
        : { selected: item },
    ),

  clear: () => set({ hover: null, selected: null }),
}))

/** 当前该高亮哪些原子：固定选中的优先，其次才是悬停 */
export const highlightedKeysOf = (state: PickingStore) => {
  const out = new Set<string>()
  if (state.hover?.visible) out.add(state.hover.key)
  if (state.selected?.visible) out.add(state.selected.key)
  return out
}
