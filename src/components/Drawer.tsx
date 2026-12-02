import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'

/**
 * ChemViz · 移动端底部抽屉
 * ------------------------------------------------------------
 * 竖屏放不下第三栏，反应库与信息卡片改成从底部弹出的抽屉。
 * 三条边界要和 3D 画布和平共处：
 *   1) 关闭态整块设 inert —— 既让离屏的列表退出 Tab 顺序，也让它彻底不吃指针，
 *      否则覆盖在画布上的透明遮罩会吞掉单指旋转；
 *   2) 下拉手势只绑在把手条上（touch-action:none），列表区留给系统原生惯性滚动，
 *      抽屉自己不做 second-scroller，也就不会和画布抢 touchmove;
 *   3) overscroll-contain 挡住滚动链，列表滚到顶不会把整页带下去。
 */

/** 下拉超过这个距离判为「要关」 */
const CLOSE_DISTANCE = 96
/** 或者慢拖动不足、但甩得快（像素/毫秒）也判为「要关」 */
const CLOSE_VELOCITY = 0.6

export interface DrawerProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}

export default function Drawer({ open, title, onClose, children }: DrawerProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  /** 拖把手时的下移量，松手后归零或触发关闭 */
  const [dragged, setDragged] = useState(0)
  const grab = useRef<{ y: number; t: number } | null>(null)

  useEffect(() => {
    rootRef.current?.toggleAttribute('inert', !open)
    if (open) return
    setDragged(0)
    grab.current = null
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const onHandleDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    grab.current = { y: e.clientY, t: e.timeStamp }
  }

  const onHandleMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!grab.current) return
    // 只许向下：向上拖不生效，否则一使劲就把键盘/地址栏方向的位移当成手势
    setDragged(Math.max(0, e.clientY - grab.current.y))
  }

  const onHandleUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = grab.current
    grab.current = null
    if (!start) return
    const dy = Math.max(0, e.clientY - start.y)
    const dt = Math.max(1, e.timeStamp - start.t)
    if (dy > CLOSE_DISTANCE || dy / dt > CLOSE_VELOCITY) onClose()
    else setDragged(0)
  }

  const offset = dragged > 0 ? `${Math.round(dragged)}px` : open ? '0px' : '100%'

  return (
    <div ref={rootRef} className="fixed inset-0 z-40 flex flex-col justify-end">
      <div
        onClick={onClose}
        className={`absolute inset-0 bg-slate-950/70 transition-opacity duration-300 ${
          open ? 'opacity-100' : 'opacity-0'
        }`}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ transform: `translateY(${offset})` }}
        className={`relative flex h-[78dvh] min-h-0 flex-col rounded-t-3xl border-t border-slate-800 bg-slate-950 shadow-[0_-24px_48px_rgba(2,6,23,0.75)] transition-transform duration-300 ease-out ${
          dragged > 0 ? 'duration-0 ease-linear' : ''
        }`}
      >
        <div
          className="shrink-0 cursor-grab touch-none px-4 pb-1 pt-2 active:cursor-grabbing"
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleUp}
          onPointerCancel={() => {
            grab.current = null
            setDragged(0)
          }}
        >
          <span className="mx-auto block h-1.5 w-12 rounded-full bg-slate-700" />
        </div>

        <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-1">
          <h2 className="text-sm font-semibold text-slate-200">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center rounded-xl border border-slate-800 px-4 text-xs text-slate-300 transition active:border-slate-500 active:text-slate-100"
          >
            收起
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overscroll-contain px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </section>
    </div>
  )
}
