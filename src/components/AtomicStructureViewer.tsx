import { useLayoutEffect, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { ElementIon, ElementSeed } from '@/types/element'
import { STAGE_BG } from '@/engine/stage'

const SHELL_NAMES = ['K', 'L', 'M', 'N', 'O', 'P', 'Q']

function contrastText(hex: string) {
  const value = hex.replace('#', '')
  const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255)
  const luminance = channels.map((channel) => channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
  return luminance[0] * 0.2126 + luminance[1] * 0.7152 + luminance[2] * 0.0722 > 0.42 ? '#0f172a' : '#f8fafc'
}

function ElectronRing({ count, radius, shellIndex, outer, isIon }: { count: number; radius: number; shellIndex: number; outer: boolean; isIon: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    if (!ref.current) return
    const dummy = new THREE.Object3D()
    for (let index = 0; index < count; index += 1) {
      const angle = -Math.PI / 2 + index * Math.PI * 2 / count + shellIndex * 0.11
      dummy.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0)
      dummy.updateMatrix()
      ref.current.setMatrixAt(index, dummy.matrix)
    }
    ref.current.instanceMatrix.needsUpdate = true
  }, [count, radius, shellIndex])
  return <instancedMesh ref={ref} args={[undefined, undefined, count]}><sphereGeometry args={[outer ? 0.075 : 0.065, 14, 14]} /><meshStandardMaterial color={outer ? isIon ? '#fbbf24' : '#67e8f9' : '#e2e8f0'} emissive={outer ? isIon ? '#78350f' : '#164e63' : '#334155'} emissiveIntensity={0.55} roughness={0.3} /></instancedMesh>
}

function AtomModel({ element, shells, isIon }: { element: ElementSeed; shells: number[]; isIon: boolean }) {
  const innerRadius = shells.length <= 1 ? 1.45 : 0.95
  const radiusOf = (index: number) => shells.length <= 1 ? innerRadius : innerRadius + index * (3.05 - innerRadius) / (shells.length - 1)
  return (
    <group rotation={[0.18, -0.22, 0]}>
      {shells.map((count, shellIndex) => {
        const radius = radiusOf(shellIndex)
        const outer = shellIndex === shells.length - 1
        return <group key={SHELL_NAMES[shellIndex]}>
          <mesh><torusGeometry args={[radius, outer ? 0.012 : 0.008, 8, 128]} /><meshBasicMaterial color={outer ? isIon ? '#fbbf24' : '#38bdf8' : '#64748b'} transparent opacity={outer ? 0.9 : 0.55} /></mesh>
          <ElectronRing count={count} radius={radius} shellIndex={shellIndex} outer={outer} isIon={isIon} />
        </group>
      })}
      <mesh><sphereGeometry args={[0.4, 36, 36]} /><meshStandardMaterial color={element.modelColor} roughness={0.32} metalness={0.18} /></mesh>
      <Html center position={[0, 0, 0.42]} zIndexRange={[12, 0]} style={{ pointerEvents: 'none' }}>
        <div className="flex flex-col items-center font-mono leading-none" style={{ color: contrastText(element.modelColor) }}><span className="text-lg font-bold">{element.symbol}</span><span className="mt-1 text-[8px]">Z = {element.atomicNumber}</span></div>
      </Html>
    </group>
  )
}

function ShellDiagram({ element, shells, isIon }: { element: ElementSeed; shells: number[]; isIon: boolean }) {
  const electrons = shells.reduce((sum, count) => sum + count, 0)
  return (
    <div data-chem="atomic-diagram" role="img" aria-label={`${element.name}${element.symbol} 3D 核外电子分层模型，共 ${electrons} 个电子`} className="relative h-[360px] overflow-hidden rounded-xl border border-slate-800" style={{ background: STAGE_BG }}>
      <Canvas dpr={[1, 2]} camera={{ position: [0, 3.4, 8.6], fov: 42 }} gl={{ antialias: true }}>
        <color attach="background" args={[STAGE_BG]} />
        <ambientLight intensity={0.75} />
        <directionalLight position={[4, 6, 7]} intensity={1.8} />
        <pointLight position={[-4, -2, 4]} intensity={12} color="#38bdf8" />
        <AtomModel element={element} shells={shells} isIon={isIon} />
        <OrbitControls enablePan={false} minDistance={5.5} maxDistance={13} autoRotate autoRotateSpeed={0.55} enableDamping dampingFactor={0.08} />
      </Canvas>
      <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-slate-800 bg-slate-900/85 px-3 py-2 text-[10px] text-slate-400 backdrop-blur-sm">3D 模型 · 拖动旋转 · 滚轮缩放</div>
      <div className="pointer-events-none absolute bottom-3 right-3 rounded-lg border border-slate-800 bg-slate-900/85 px-3 py-2 font-mono text-[10px] text-slate-400 backdrop-blur-sm">{shells.length} shells · {electrons} e⁻</div>
    </div>
  )
}

export default function AtomicStructureViewer({ element }: { element: ElementSeed }) {
  const [selectedCharge, setSelectedCharge] = useState<number | null>(null)
  const ion = selectedCharge === null ? null : element.commonIons.find((item) => item.charge === selectedCharge) ?? null
  const shells = ion?.shells ?? element.shells
  const electronCount = shells.reduce((sum, count) => sum + count, 0)
  const outerCount = shells.at(-1) ?? 0
  const selectIon = (item: ElementIon | null) => setSelectedCharge(item?.charge ?? null)

  return (
    <section data-chem="atomic-structure" className="rounded-2xl border border-slate-800 bg-slate-950/45 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">3D 原子结构与离子电子排布</h3>
          <p className="mt-1 text-[11px] leading-5 text-slate-500">核外电子分层模型 · 拖动旋转查看球体与电子层 · 电子点只表示分层计数，不表示真实运动轨迹</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-[11px] ${ion ? 'bg-amber-500/10 text-amber-200 ring-1 ring-amber-500/30' : 'bg-sky-500/10 text-sky-200 ring-1 ring-sky-500/30'}`}>{ion ? `${ion.label} 离子` : '中性原子'}</span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" aria-label="选择中性原子或离子">
        <button data-chem="ion-option" type="button" onClick={() => selectIon(null)} className={`rounded-lg border px-3 py-2 text-xs ${!ion ? 'border-sky-500/50 bg-sky-500/10 text-sky-200' : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600'}`}>中性原子</button>
        {element.commonIons.map((item) => <button key={item.label} data-chem="ion-option" type="button" onClick={() => selectIon(item)} className={`rounded-lg border px-3 py-2 text-xs ${ion?.label === item.label ? 'border-amber-500/50 bg-amber-500/10 text-amber-200' : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600'}`}>{item.label}</button>)}
        {!element.commonIons.length && <span className="self-center text-[11px] text-slate-600">未收录该元素的常见单原子离子示例</span>}
      </div>
      <p className="mt-2 text-[10px] leading-5 text-slate-600">离子按钮按净电荷展示电子层计数；高价态实际可能以含氧酸根或配离子形式存在。</p>

      <div className="mt-4 grid items-center gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(280px,0.9fr)]">
        <div className="rounded-xl border border-slate-800 bg-[#070d18]">
          <ShellDiagram element={element} shells={shells} isIon={!!ion} />
          <div data-chem="electron-count" className="border-t border-slate-800 px-4 py-3 text-center font-mono text-xs text-slate-300">质子数 {element.atomicNumber} · 电子数 {electronCount} · 净电荷 {ion ? (ion.charge > 0 ? `+${ion.charge}` : ion.charge) : 0}</div>
        </div>
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/55 p-4">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">电子层排布</p>
            <div data-chem="shell-count" className="mt-3 flex flex-wrap gap-2">{shells.map((count, index) => <span key={SHELL_NAMES[index]} className="rounded-lg bg-slate-950 px-3 py-2 text-center text-xs text-slate-300"><span className="mr-2 text-sky-300">{SHELL_NAMES[index]}</span><span className="font-mono">{count}</span></span>)}{!shells.length && <span className="text-xs text-slate-400">无核外电子</span>}</div>
            <p className="mt-3 text-[11px] text-slate-500">由内到外：{shells.length ? shells.join(' → ') : '0'}；最外层 {outerCount} 个电子。</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/55 p-4">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">中性原子电子排布式</p>
            <p className="mt-2 break-words font-mono text-xs leading-6 text-cyan-100">{element.electronConfiguration}</p>
            <p className="mt-2 break-words font-mono text-[11px] text-slate-500">简化：{element.electronConfigurationSemantic}</p>
            {ion && <p className="mt-3 text-[11px] leading-5 text-amber-200">{ion.note}。离子图展示电子层变化，不在此展开亚层排布。</p>}
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/55 p-4">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">性质线索</p>
            <p className="mt-2 text-xs leading-6 text-slate-300">{element.valenceNote}</p>
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3 text-[11px] leading-5 text-slate-400"><span className="font-semibold text-slate-200">成键规律：</span>金属原子最外层电子数常小于 4，倾向于失电子；非金属原子常大于 4，倾向于得电子。过渡金属与类金属需结合具体物质判断。</div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3 text-[11px] leading-5 text-slate-400"><span className="font-semibold text-slate-200">稳定结构：</span>稀有气体最外层通常为 8 电子，氦为第一层 2 电子，因此通常稳定。形成离子时电子数改变，质子数不变。</div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3 text-[11px] leading-5 text-slate-400"><span className="font-semibold text-slate-200">模型边界：</span>此图不能区分同位素，因为未画中子数；区分同位素还需中子数或质量数。{element.dataStatus === 'predicted' ? ' 本元素为重元素，排布与物态含理论预测。' : ''}</div>
      </div>
    </section>
  )
}
