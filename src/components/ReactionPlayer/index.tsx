import { useMemo, useState, type ReactNode } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import ReactionAnimator from '@/components/ReactionAnimator'
import PickingLayer from '@/engine/PickingLayer'
import { hintAt, stepAt } from '@/animation/phaseHints'
import { PHASE_LABELS, phaseIndexOf } from '@/animation/reactionTracks'
import { prettyFormula, reactionDataOf, type ProtoReaction } from '@/catalog/reactionCatalog'
import { useIsCompact } from '@/hooks/useMediaQuery'
import { STAGE_BG, stageGlow } from '@/engine/stage'
import StageEnvironment from '@/engine/StageEnvironment'
import { PROGRESS_MAX, useReactionStore } from '@/store/useReactionStore'
import type { ReactionData, ReactionStep } from '@/types/reaction'

/**
 * ChemViz · 反应微观播放器（方案 4.4 数据流的消费端）
 * ------------------------------------------------------------
 * ControlPanel 把播放头写进 useReactionStore，ReactionAnimator 按 progress 逐帧插值，
 * 这里只提供相机、灯光与字幕：3D 场景不订阅 progress，字幕是唯一跟着播放刷新的 DOM。
 * 画面只面向 PC 大屏：渲染分辨率直接跟随设备像素比，也不为触控设备关小 OrbitControls 的能力。
 */

const STEP_TYPE_LABEL: Record<ReactionStep['type'], string> = {
  break: '断键',
  form: '成键',
  rearrange: '重排',
  ionize: '电离',
}

const DPR_RANGE: [number, number] = [1, Number.POSITIVE_INFINITY]
const SHADOW_MAP_SIZE = 2048

function Scene({ reaction }: { reaction: ReactionData }) {
  return (
    <>
      <StageEnvironment />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[6, 9, 6]}
        intensity={1.5}
        castShadow
        shadow-mapSize-width={SHADOW_MAP_SIZE}
        shadow-mapSize-height={SHADOW_MAP_SIZE}
        shadow-normalBias={0.02}
      />
      <ReactionAnimator reaction={reaction} />
      <PickingLayer />
      <mesh receiveShadow position={[0, -3.8, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[20, 20]} />
        <shadowMaterial color="#000000" transparent opacity={0.2} depthWrite={false} />
      </mesh>
      <OrbitControls enableDamping dampingFactor={0.08} minDistance={5} maxDistance={16} makeDefault />
    </>
  )
}

function OverlayRow({ caption }: { caption: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 flex gap-2 sm:inset-x-4 sm:top-4">
      {caption}
    </div>
  )
}

/** 讲解抽屉收起后整块移出画面，只留边缘标签；完整描述仍在右栏「过程」。 */
function StepCaption({ reaction, compact }: { reaction: ReactionData; compact: boolean }) {
  const [expanded, setExpanded] = useState(true)
  const progress = useReactionStore((s) => s.progress)
  const { step } = useMemo(() => stepAt(reaction, progress), [reaction, progress])
  const hint = useMemo(() => hintAt(reaction, progress), [reaction, progress])
  const phase = phaseIndexOf(progress / PROGRESS_MAX)
  const phaseText = `阶段 ${phase + 1}/${PHASE_LABELS.length} · ${PHASE_LABELS[phase]}`

  if (!expanded) {
    return (
      <button
        data-chem="caption-open"
        type="button"
        aria-expanded={false}
        onClick={() => setExpanded(true)}
        className="chem-drawer-enter pointer-events-auto inline-flex h-9 self-start items-center gap-2 rounded-r-xl border border-l-0 border-slate-700 bg-slate-900/90 px-3 text-[11px] text-slate-300 shadow-lg backdrop-blur-sm transition hover:border-sky-400/50 hover:text-sky-100"
      >
        <span className="font-mono text-[10px] text-slate-500">{phaseText}</span>
        <span>展开讲解</span>
        <span aria-hidden="true">›</span>
      </button>
    )
  }

  return (
    <div
      data-chem="overlay-left"
      className="chem-drawer-enter pointer-events-auto min-w-0 self-start rounded-xl border border-slate-800 bg-slate-900/85 px-3 py-2 shadow-lg shadow-slate-950/30 backdrop-blur-sm sm:max-w-[24rem]"
    >
      <button
        data-chem="caption-toggle"
        type="button"
        aria-expanded={true}
        aria-label="收起讲解抽屉"
        onClick={() => setExpanded(false)}
        className="flex w-full items-start justify-between gap-3 text-left"
      >
        <span className="min-w-0">
          <span className="block font-mono text-[10px] text-slate-400">{phaseText}</span>
          <span className={`mt-1 text-sm font-medium leading-snug text-slate-100 ${compact ? 'line-clamp-2' : 'block'}`}>
            {step?.title ?? reaction.process.summary}
          </span>
        </span>
        <span className="mt-0.5 shrink-0 rotate-180 text-xs text-slate-400" aria-hidden="true">⌃</span>
      </button>
      <div data-chem="caption-detail" className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2">
        {step && <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-cyan-200">{STEP_TYPE_LABEL[step.type]}</span>}
        {(hint?.text || step?.description) && (
          <p
            data-chem="phase-hint"
            className={`chem-bubble w-full border-l-2 border-sky-400/70 pl-2 text-[11px] leading-relaxed text-slate-300 ${compact ? 'line-clamp-2' : ''}`}
          >
            {hint?.text ?? step?.description}
          </p>
        )}
      </div>
    </div>
  )
}

const STATE_LABEL = { s: '固体', l: '液态', g: '气体', aq: '溶液' } as const

function SceneLegend({ reaction }: { reaction: ReactionData }) {
  const elements = useMemo(
    () => [...new Set([...reaction.reactants, ...reaction.products].flatMap((species) => species.molecule.atoms.map((atom) => atom.element)))],
    [reaction],
  )
  const states = useMemo(() => {
    const groups = new Map<string, { label: string; formula: string[]; aggregation?: string }>()
    for (const species of [...reaction.reactants, ...reaction.products]) {
      if (species.spectator) continue
      const key = `${species.state}:${species.aggregation ?? ''}`
      const row = groups.get(key) ?? { label: STATE_LABEL[species.state], formula: [], aggregation: species.aggregation }
      row.formula.push(prettyFormula(species.molecule.formula))
      groups.set(key, row)
    }
    return [...groups.values()].slice(0, 4)
  }, [reaction])
  const spectators = useMemo(() => {
    const labels = new Map<string, string>()
    for (const species of [...reaction.reactants, ...reaction.products]) {
      if (!species.spectator) continue
      const formula = prettyFormula(species.molecule.formula)
      labels.set(formula, species.coefficient > 1 ? `${formula} ×${species.coefficient}` : formula)
    }
    return [...labels.values()]
  }, [reaction])
  const spectatorInternalBonds = useMemo(
    () => [...reaction.reactants, ...reaction.products].some(
      (species) => species.spectator && species.molecule.bonds.some((bond) => bond.type === 'covalent' && bond.style === 'solid'),
    ),
    [reaction],
  )
  const hasDashedBonds = useMemo(
    () => [...reaction.reactants, ...reaction.products].some((species) => species.molecule.bonds.some((bond) => bond.type === 'ionic' || bond.type === 'coordinate' || bond.style === 'dashed')),
    [reaction],
  )
  const freeProductIons = useMemo(
    () => [...new Set(reaction.products
      .filter((species) => species.state === 'aq' && (species.molecule.netCharge ?? 0) !== 0)
      .map((species) => prettyFormula(species.molecule.formula)))],
    [reaction],
  )
  const modelBoundaries = useMemo(
    () => reaction.products
      .filter((species) => species.molecule.modelBoundary)
      .map((species) => `${prettyFormula(species.molecule.formula)}：${species.molecule.modelBoundary}`),
    [reaction],
  )

  return (
    <div data-chem="scene-legend" className="pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-3 sm:inset-x-4 sm:bottom-4">
      <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/85 px-2.5 py-2 backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-400">
          {elements.map((element) => (
            <span key={element} className="inline-flex items-center gap-1">
              <span className={`h-2 w-2 rounded-full ${element === 'O' ? 'bg-red-400' : element === 'H' ? 'bg-slate-200' : 'bg-amber-300'}`} />
              {element}
            </span>
          ))}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-[10px] text-slate-300">
          {states.map((state) => (
            <span key={`${state.label}:${state.aggregation ?? ''}`}>
              {state.formula.join(' / ')} · {state.aggregation === 'liquid' ? '透明外壳内为液态分子' : state.aggregation === 'gas' ? '逸出气体' : state.aggregation === 'precipitate' ? '下沉沉淀' : state.label}
            </span>
          ))}
        </div>
        {(spectators.length > 0 || hasDashedBonds || freeProductIons.length > 0 || modelBoundaries.length > 0) && (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-800 pt-1 text-[10px] text-slate-400">
            {spectators.length > 0 && <span data-chem="spectator-legend">旁观离子 {spectators.join(' / ')} · 自由水合（各1团示意）；{spectatorInternalBonds ? '内部共价键保留，离子之间不连线' : '离子之间不连线'}</span>}
            {freeProductIons.length > 0 && !hasDashedBonds && <span data-chem="free-ion-legend">水合离子 {freeProductIons.join(' / ')} · 自由存在，不连线（盐溶液不是独立分子）</span>}
            {hasDashedBonds && <span data-chem="ionic-bond-legend">虚线：离子键 / 配位键（局部连接）</span>}
            {modelBoundaries.map((text) => <span key={text} data-chem="model-boundary-legend" className="text-amber-200/90">{text}</span>)}
          </div>
        )}
        {/* 操作提示放进图例卡片：画布右下角是「返回总览」按钮的位置，贴边文字会和它叠在一起 */}
        <div className="mt-1 text-[10px] text-slate-500">拖动旋转 · 滚轮缩放 · 点击原子识别</div>
      </div>
    </div>
  )
}

export interface ReactionPlayerProps {
  entry: ProtoReaction
}

export default function ReactionPlayer({ entry }: ReactionPlayerProps) {
  const compact = useIsCompact()
  const stored = useReactionStore((s) => s.reaction)
  const reaction = (stored?.id === entry.id ? stored : reactionDataOf(entry.id))!

  return (
    <div
      className="chem-grid chem-grid-light absolute inset-0 touch-none select-none overflow-hidden rounded-2xl border border-slate-800"
      style={{ WebkitTouchCallout: 'none', background: STAGE_BG }}
    >
      <div className="pointer-events-none absolute inset-0" style={{ background: stageGlow() }} />
      <Canvas shadows dpr={DPR_RANGE} camera={{ position: [0, 1.5, 11], fov: 45 }} className="absolute inset-0">
        <color attach="background" args={[STAGE_BG]} />
        <Scene reaction={reaction} />
      </Canvas>
      <OverlayRow caption={<StepCaption reaction={reaction} compact={compact} />} />
      <SceneLegend reaction={reaction} />
    </div>
  )
}
