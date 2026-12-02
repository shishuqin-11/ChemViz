import * as THREE from 'three'

/**
 * ChemViz · 可拾取原子注册表
 * ------------------------------------------------------------
 * 实例化之后场景里不再有「一个原子一个 mesh」，three 自带的 mesh 射线检测也就会命中缩放为 0 的
 * 隐藏实例。所以拾取改走这条通道：渲染层把自己那批原子的实时位置登记进来，
 * PickingLayer 拿 THREE.Raycaster 的射线对这些球做解析求交，命中最近的一颗。
 *
 * 登记的数组由渲染层持有并逐帧改写，注册表只存「怎么拿到它」的函数，不复制数据。
 *
 * 只服务晶格与反应场景：分子页（/engine?mode=molecule、MoleculeViewer）改由 InstancedMesh 自己的
 * 指针事件 + event.instanceId 报悬停，一个页面只留一套拾取，不会出现两张卡片抢同一颗原子。
 */

/**
 * 卡片上的结构化三行（元素符号 / 中文名 / 化合价）。
 * 分子页的悬停卡片按教材读法分行显示；反应与晶格页没填，卡片退回 title + detail 两行。
 */
export interface PickableCardLines {
  symbol: string
  name: string
  valence: string
}

export interface PickableAtom {
  /** 全局唯一：`${物种}:${实例}:${原子}` 或晶格格位 key */
  key: string
  /** 卡片首行，如「氧（O）」 */
  title: string
  /** 卡片次行，如「氧化数 +1 · H₂O 里的 H」 */
  detail?: string
  /**
   * 这颗球在进度末端归到哪个物种（生成物侧分子式），来自 AtomTrack.speciesFormula。
   * 归因只认这个结构化字段：卡片次行那句「属于 H₂O」是给人看的文案，判据不该去解析它。
   */
  speciesFormula?: string
  /** 结构化卡片行，填了就优先按符号 / 中文名 / 化合价三行渲染 */
  card?: PickableCardLines
  /** 实时世界坐标，渲染层每帧改写 */
  position: THREE.Vector3
  /** 原子半径（场景单位） */
  radius: number
  /** 淡出中的原子不该被拾到 */
  visible: boolean
}

export type PickableProvider = () => PickableAtom[]

const providers = new Set<PickableProvider>()

export function registerPickables(provider: PickableProvider) {
  providers.add(provider)
  return () => {
    providers.delete(provider)
  }
}

/** 遍历所有登记批次；回调返回 false 可以提前结束 */
export function forEachPickable(fn: (item: PickableAtom) => void) {
  for (const provider of providers) {
    for (const item of provider()) fn(item)
  }
}

/** 拾取用的球体：位置即原子中心，半径取原子半径（外面再乘放大系数） */
export const pickSphere = (item: PickableAtom, scale: number, out: THREE.Sphere) => {
  out.center.copy(item.position)
  out.radius = Math.max(0.06, item.radius * scale)
  return out
}
