import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import ControlPanel from '@/components/ControlPanel'
import Drawer from '@/components/Drawer'
import InfoCard from '@/components/InfoCard'
import ProjectIntro from '@/components/ProjectIntro'
import ReactionList from '@/components/ReactionList'
import { REACTIONS, type ProtoReaction } from '@/catalog/reactionCatalog'
import { useIsCompact } from '@/hooks/useMediaQuery'
import { useReactionStore } from '@/store/useReactionStore'

/**
 * ChemViz · 三栏工作台骨架
 * ------------------------------------------------------------
 * 首页与详情页共用：左栏反应库、中间舞台槽位（静态示意 / 真实 3D）、右栏信息卡片。
 * 播放进度与倍速一律来自 useReactionStore，页面只负责决定中间放什么。
 * 窄于 lg 就没有三栏的位置了：两栏收进底部抽屉，中间一栏独占视口，
 * 页面级动作（进 3D / 返回总览）从画布浮层挪到顶栏，免得浮层和画布抢同一根手指。
 */

const SHEETS = [
  { key: 'list', label: '反应库', hint: `${REACTIONS.length} 条` },
  { key: 'info', label: '信息卡片', hint: '方程式 · 知识点' },
] as const

type SheetKey = (typeof SHEETS)[number]['key']

export interface WorkbenchProps {
  /** 当前展示的反应目录条目 */
  entry: ProtoReaction
  /** 左栏高亮 id */
  selectedId: string
  /** 左栏点击 */
  onSelect: (id: string) => void
  /** 中间舞台：首页放静态示意，详情页放 ReactionPlayer */
  stage: ReactNode
  subtitle: string
  /** 页面级动作按钮；不传则顶栏与画布浮层都留空 */
  action?: ReactNode
}

export default function Workbench({ entry, selectedId, onSelect, stage, subtitle, action }: WorkbenchProps) {
  const compact = useIsCompact()
  /** null = 抽屉收起；记住最后一次打开的是哪栏，关闭动画期间内容不会先被卸载 */
  const [sheet, setSheet] = useState<SheetKey | null>(null)
  const [libraryOpen, setLibraryOpen] = useState(true)
  const [infoOpen, setInfoOpen] = useState(true)

  const progress = useReactionStore((s) => s.progress)
  const playing = useReactionStore((s) => s.isPlaying)
  const speed = useReactionStore((s) => s.speed)
  const togglePlay = useReactionStore((s) => s.togglePlay)
  const resetProgress = useReactionStore((s) => s.reset)
  const setSpeed = useReactionStore((s) => s.setSpeed)
  const setProgress = useReactionStore((s) => s.setProgress)
  const pause = useReactionStore((s) => s.pause)

  // 拖进度条时先松手停住：否则播放时钟会在下一次 tick 把播放头抢回去
  const seek = (percent: number) => {
    pause()
    setProgress(percent)
  }

  const pick = (id: string) => {
    onSelect(id)
    if (compact) setSheet(null)
  }

  const toggleSheet = (key: SheetKey) => setSheet((current) => (current === key ? null : key))

  // 100vh 在手机上是「地址栏收起后」的大视口，竖屏会把控制条顶到浏览器外壳下面；dvh 才是当前可见高度
  return (
    <div className="chem-proto flex h-[100dvh] flex-col bg-slate-950 text-slate-100">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5 lg:px-5 lg:py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-cyan-500 font-bold text-slate-950">
            C
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold leading-tight">
              ChemViz <span className="hidden text-slate-500 sm:inline">· 化学反应微观可视化平台</span>
            </h1>
            <ProjectIntro />
          </div>
        </div>
        {/* 窄屏把页面动作提到顶栏：压在画布上的浮层会挡旋转手势，也够不到拇指 */}
        {action && <div className="shrink-0 lg:hidden">{action}</div>}
        <div title={subtitle} className="hidden shrink-0 items-center gap-2 lg:flex">
          <Link
            data-chem="open-substances"
            to="/substances"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/70 px-3 text-[11px] font-medium text-slate-300 transition hover:border-sky-500/40 hover:text-sky-200"
          >
            物质结构库
          </Link>
          <Link
            data-chem="open-knowledge"
            to="/knowledge"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 text-[11px] font-medium text-sky-200 transition hover:bg-sky-500/20"
          >
            高中反应过程
          </Link>
          <button
            data-chem="toggle-library"
            type="button"
            aria-expanded={libraryOpen}
            onClick={() => setLibraryOpen((open) => !open)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] transition ${
              libraryOpen
                ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600'
                : 'border-sky-500/40 bg-sky-500/10 text-sky-200'
            }`}
          >
            <span aria-hidden="true">▤</span>
            {libraryOpen ? '收起反应库' : '展开反应库'}
          </button>
          <button
            data-chem="toggle-info"
            type="button"
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((open) => !open)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] transition ${
              infoOpen
                ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600'
                : 'border-sky-500/40 bg-sky-500/10 text-sky-200'
            }`}
          >
            <span aria-hidden="true">▥</span>
            {infoOpen ? '收起概览' : '展开概览'}
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:flex-row">
        {!compact && (
          <ReactionList
            selectedId={selectedId}
            onPick={onSelect}
            className={`min-h-0 lg:w-72 ${libraryOpen ? 'lg:flex' : 'lg:hidden'}`}
          />
        )}

        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <div data-chem="workbench-stage" className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {stage}

            {action && (
              <div className="pointer-events-none absolute bottom-4 right-4 z-10 hidden [&>*]:pointer-events-auto lg:block">
                {action}
              </div>
            )}
          </div>

          <ControlPanel
            playing={playing}
            onToggle={togglePlay}
            onReset={resetProgress}
            speed={speed}
            onSpeed={setSpeed}
            progress={progress}
            onSeek={seek}
          />

          {compact && (
            <nav className="grid shrink-0 grid-cols-2 gap-2">
              {SHEETS.map((item) => {
                const active = sheet === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleSheet(item.key)}
                    aria-expanded={active}
                    className={`min-h-11 rounded-xl border px-3 text-left transition ${
                      active
                        ? 'border-sky-500/50 bg-sky-500/10 text-sky-100 ring-1 ring-sky-500/30'
                        : 'border-slate-800 bg-slate-900/60 text-slate-300 active:border-slate-600'
                    }`}
                  >
                    <span className="block text-xs font-semibold">{item.label}</span>
                    <span className="block truncate text-[10px] text-slate-500">{item.hint}</span>
                  </button>
                )
              })}
            </nav>
          )}
        </main>

        {!compact && (
          <InfoCard reaction={entry} className={`min-h-0 lg:w-[21rem] ${infoOpen ? 'lg:flex' : 'lg:hidden'}`} />
        )}

        {compact && (
          <Drawer
            open={sheet !== null}
            title={sheet === 'info' ? '信息卡片' : '反应库'}
            onClose={() => setSheet(null)}
          >
            {sheet === 'info' ? (
              <InfoCard reaction={entry} className="min-h-0 flex-1" />
            ) : (
              <ReactionList selectedId={selectedId} onPick={pick} className="min-h-0 flex-1" />
            )}
          </Drawer>
        )}
      </div>
    </div>
  )
}
