import { useEffect, useRef, useState } from 'react'
import { PHASE_LABELS, PHASE_STOPS } from '@/animation/reactionTracks'
import { REACTIONS, REACTION_DATA } from '@/catalog/reactionCatalog'
import { SPEED_OPTIONS } from '@/store/useReactionStore'

/**
 * ChemViz · 顶栏 Slogan 与项目简介
 * ------------------------------------------------------------
 * 文案取自 docs/tianchi_post.md 的「Slogan」与「一、项目简介」，指标一律从目录与引擎常量现算，
 * 免得贴在页面上的数字和真实数据脱节（帖子定稿时是 23 条 / 7 条，现在已经是另一个数）。
 * Slogan 常驻顶栏第二行，点开它是简介浮层：浮层比第三行省视口高度，画布尺寸不会因为顶栏长高而变。
 */

export const PROJECT_SLOGAN = '让每一个方程式，都能被看见、被拖动、被理解。'

const PROJECT_PARAGRAPHS = [
  'ChemViz 是一个面向初中、高中师生的化学反应微观可视化网页平台。打开浏览器就能用，不需要安装任何软件，也不需要教师准备实验室设备。',
  '在左侧反应库里点一个反应，中间立刻出现这个反应的 3D 球棍模型；按下播放，就能看到反应物分子相互靠近、旧化学键被拉伸到从中段撕裂、原子飞散重组、新键从两端生长并合拢、生成物最终分离开去的全过程。进度条可以随意拖，也可以倒着拖，画面在任何停点都是正确、稳定、可复现的姿态。右侧信息卡片同步给出化学式、相对分子质量、反应方程式、反应热与考点标注。',
]

function stats() {
  const junior = REACTIONS.filter((r) => r.grade === 'junior').length
  const senior = REACTIONS.filter((r) => r.grade === 'senior').length
  const covered = REACTIONS.filter((r) => REACTION_DATA[r.id]).length
  return [
    { label: '反应库', value: `${REACTIONS.length} 条`, note: `初中 ${junior} · 高中 ${senior}` },
    {
      label: '3D 数据覆盖',
      value: `${covered}/${REACTIONS.length} 条`,
      note: '覆盖全部目录反应',
    },
    { label: '动画阶段', value: `${PHASE_LABELS.length} 段`, note: `${PHASE_STOPS.length} 个关键帧` },
    {
      label: '播放档位',
      value: SPEED_OPTIONS.map((v) => `${v}×`).join(' / '),
      note: '支持拖拽与倒拖',
    },
  ]
}

export default function ProjectIntro() {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={wrap} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="chem-project-intro"
        className={`-mx-1 flex max-w-full items-center gap-1.5 rounded-lg px-1 py-0.5 text-left text-[11px] transition ${
          open ? 'bg-slate-900 text-sky-200' : 'text-slate-500 hover:text-slate-300'
        }`}
      >
        {/* 触屏够得到的同时不撑高顶栏：按钮靠 padding 撑出命中区，视觉行高仍是一行 */}
        <span className="truncate">{PROJECT_SLOGAN}</span>
        <svg
          viewBox="0 0 12 12"
          aria-hidden="true"
          className={`h-3 w-3 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        >
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>

      {open && (
        <div
          id="chem-project-intro"
          role="dialog"
          aria-label="项目简介"
          className="chem-scroll absolute left-0 top-full z-30 mt-2 max-h-[min(24rem,70vh)] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900/95 p-4 shadow-2xl shadow-black/50 backdrop-blur"
        >
          <p className="text-sm font-semibold leading-snug text-sky-200">{PROJECT_SLOGAN}</p>
          <div className="mt-2.5 space-y-2">
            {PROJECT_PARAGRAPHS.map((text) => (
              <p key={text.slice(0, 12)} className="text-[11px] leading-relaxed text-slate-400">
                {text}
              </p>
            ))}
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-2">
            {stats().map((s) => (
              <div key={s.label} className="rounded-lg bg-slate-950/60 px-2.5 py-2 ring-1 ring-slate-800">
                <dt className="text-[10px] text-slate-500">{s.label}</dt>
                <dd className="mt-0.5 truncate font-mono text-xs text-slate-200">{s.value}</dd>
                <dd className="truncate text-[10px] text-slate-500">{s.note}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  )
}
