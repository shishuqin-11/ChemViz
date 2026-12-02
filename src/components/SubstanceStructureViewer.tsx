import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import MoleculeBuilder from '@/components/MoleculeBuilder'
import { isMetalElement } from '@/engine/elements'
import { STAGE_BG } from '@/engine/stage'
import StageEnvironment from '@/engine/StageEnvironment'
import type { MoleculeData } from '@/types/molecule'

function aggregateMonatomic(data: MoleculeData): MoleculeData {
  const source = data.atoms[0]
  const radius = source.radius ?? data.atomDefaults?.radius ?? 0.35
  const spacing = radius * 2.35
  const atoms: MoleculeData['atoms'] = []
  for (let x = 0; x < 4; x += 1) for (let y = 0; y < 4; y += 1) for (let z = 0; z < 4; z += 1) {
    atoms.push({
      ...source,
      id: `${source.id}-${x}${y}${z}`,
      position: [(x - 1.5) * spacing, (y - 1.5) * spacing, (z - 1.5) * spacing],
    })
  }
  return { ...data, id: `${data.id}-aggregate`, name: `${data.name}聚合示意`, atoms, bonds: [] }
}

type BondPair = [THREE.Vector3, THREE.Vector3]

function nearestBondPairs(atoms: MoleculeData['atoms']): BondPair[] {
  const points = atoms.map((atom) => new THREE.Vector3(...atom.position))
  let nearest = Number.POSITIVE_INFINITY
  for (let i = 0; i < points.length; i += 1) for (let j = i + 1; j < points.length; j += 1) nearest = Math.min(nearest, points[i].distanceTo(points[j]))
  const pairs: BondPair[] = []
  for (let i = 0; i < points.length; i += 1) for (let j = i + 1; j < points.length; j += 1) {
    if (Math.abs(points[i].distanceTo(points[j]) - nearest) < 1e-4) pairs.push([points[i], points[j]])
  }
  return pairs
}

function MetallicBondNetwork({ pairs }: { pairs: BondPair[] }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    if (!ref.current) return
    const dummy = new THREE.Object3D()
    const up = new THREE.Vector3(0, 1, 0)
    pairs.forEach(([from, to], index) => {
      const direction = to.clone().sub(from)
      dummy.position.copy(from).add(to).multiplyScalar(0.5)
      dummy.quaternion.setFromUnitVectors(up, direction.clone().normalize())
      dummy.scale.set(1, direction.length(), 1)
      dummy.updateMatrix()
      ref.current?.setMatrixAt(index, dummy.matrix)
    })
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true
  }, [pairs])
  if (!pairs.length) return null
  return <instancedMesh ref={ref} args={[undefined, undefined, pairs.length]}><cylinderGeometry args={[0.028, 0.028, 1, 8]} /><meshStandardMaterial color="#94a3b8" emissive="#334155" emissiveIntensity={0.35} metalness={0.75} roughness={0.32} transparent opacity={0.62} /></instancedMesh>
}

function IonChargeAura({ charge, radius, center }: { charge: number; radius: number; center: [number, number, number] }) {
  if (!charge) return null
  const negative = charge < 0
  const color = negative ? '#22d3ee' : '#fb923c'
  const markers = Math.min(Math.abs(charge), 8)
  return (
    <group position={center} rotation={[0.28, -0.18, 0]}>
      <mesh>
        <sphereGeometry args={[radius, 36, 36]} />
        <meshBasicMaterial color={color} transparent opacity={0.085} side={THREE.BackSide} depthWrite={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[radius * 1.002, 18, 12]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={0.055} depthWrite={false} />
      </mesh>
      {Array.from({ length: markers }, (_, index) => {
        const angle = -Math.PI / 2 + index * Math.PI * 2 / markers
        const position: [number, number, number] = [Math.cos(angle) * radius * 1.04, Math.sin(angle) * radius * 1.04, 0]
        return negative
          ? <mesh key={index} position={position}><sphereGeometry args={[0.095, 16, 16]} /><meshStandardMaterial color="#67e8f9" emissive="#0e7490" emissiveIntensity={1.2} roughness={0.25} /></mesh>
          : <mesh key={index} position={position} rotation={[0.4, 0.2, 0]}><torusGeometry args={[0.105, 0.018, 8, 28]} /><meshBasicMaterial color="#fb923c" transparent opacity={0.95} /></mesh>
      })}
    </group>
  )
}

export default function SubstanceStructureViewer({ data }: { data: MoleculeData }) {
  const [aggregate, setAggregate] = useState(true)
  const [ready, setReady] = useState(false)
  const netCharge = data.netCharge ?? data.atoms.reduce((sum, atom) => sum + (atom.charge ?? 0), 0)
  const canAggregate = data.atoms.length === 1 && data.bonds.length === 0 && netCharge === 0
  const renderData = useMemo(() => canAggregate && aggregate ? aggregateMonatomic(data) : data, [canAggregate, aggregate, data])
  const isAggregate = canAggregate && aggregate
  const metalAggregate = isAggregate && isMetalElement(data.atoms[0].element)
  const metalBondPairs = useMemo(() => metalAggregate ? nearestBondPairs(renderData.atoms) : [], [metalAggregate, renderData.atoms])
  const count = Math.max(1, renderData.atoms.length)
  const center = renderData.atoms.reduce((sum, atom) => [sum[0] + atom.position[0] / count, sum[1] + atom.position[1] / count, sum[2] + (atom.position[2] ?? 0) / count] as [number, number, number], [0, 0, 0] as [number, number, number])
  const extent = Math.max(0.8, ...renderData.atoms.map((atom) => Math.hypot(atom.position[0] - center[0], atom.position[1] - center[1], (atom.position[2] ?? 0) - center[2]) + (atom.radius ?? renderData.atomDefaults?.radius ?? 0.35)))
  const scale = 3 / extent
  const position: [number, number, number] = [-center[0] * scale, -center[1] * scale, -center[2] * scale]
  const auraRadius = extent * scale + 0.35
  const groundY = -extent * scale - 0.15
  const ring = data.formula === 'C6H6' ? (() => {
    const carbons = data.atoms.filter((atom) => atom.element === 'C')
    const center = carbons.reduce((sum, atom) => sum.add(new THREE.Vector3(...atom.position)), new THREE.Vector3()).divideScalar(carbons.length)
    const normal = new THREE.Vector3(...carbons[1].position).sub(new THREE.Vector3(...carbons[0].position))
      .cross(new THREE.Vector3(...carbons[2].position).sub(new THREE.Vector3(...carbons[0].position)))
      .normalize()
    return {
      center,
      quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal),
      radius: carbons.reduce((sum, atom) => sum + new THREE.Vector3(...atom.position).distanceTo(center), 0) / carbons.length,
    }
  })() : null
  return (
    <div data-chem="substance-viewer" data-metal-bonds={metalBondPairs.length} data-scene-ready={ready} className="relative h-[460px] overflow-hidden rounded-xl border border-slate-800 2xl:h-[520px]" style={{ background: STAGE_BG }}>
      <Canvas shadows dpr={[1, Number.POSITIVE_INFINITY]} camera={{ position: [3.8, 2.7, 7.8], fov: 45 }} gl={{ antialias: true }} onCreated={() => setReady(true)} fallback={<div className="flex h-full items-center justify-center text-xs text-slate-500">当前浏览器无法启动 WebGL 3D 场景</div>}>
        <color attach="background" args={[STAGE_BG]} />
        <StageEnvironment />
        <ambientLight intensity={0.35} />
        <directionalLight position={[5, 8, 5]} intensity={1.6} castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-normalBias={0.02} />
        <MoleculeBuilder data={renderData} scale={scale} position={position} />
        {!!metalBondPairs.length && <group scale={scale} position={position}><MetallicBondNetwork pairs={metalBondPairs} /></group>}
        <IonChargeAura charge={netCharge} radius={auraRadius} center={[0, 0, 0]} />
        {ring && <mesh position={ring.center.clone().multiplyScalar(scale).add(new THREE.Vector3(...position))} quaternion={ring.quaternion}><torusGeometry args={[ring.radius * scale, 0.035 * scale, 8, 48]} /><meshBasicMaterial color="#94a3b8" transparent opacity={0.8} /></mesh>}
        <mesh receiveShadow position={[0, groundY, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[20, 20]} />
          <shadowMaterial transparent opacity={0.2} depthWrite={false} />
        </mesh>
        <OrbitControls enableDamping dampingFactor={0.08} minDistance={3} maxDistance={12} autoRotate={isAggregate} autoRotateSpeed={0.45} makeDefault />
      </Canvas>
      <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-slate-800 bg-slate-900/85 px-3 py-2 text-[10px] text-slate-400 backdrop-blur-sm">拖动旋转 · 滚轮缩放 · 悬停识别原子</div>
      {canAggregate && <button data-chem="monatomic-toggle" type="button" onClick={() => setAggregate((value) => !value)} className="absolute right-3 top-3 rounded-lg border border-sky-500/30 bg-sky-950/80 px-3 py-2 text-[10px] text-sky-200 backdrop-blur-sm hover:border-sky-400/60">{aggregate ? '查看单原子' : '查看聚合展示'}</button>}
      {data.resonance && <div data-chem="resonance-badge" className="pointer-events-none absolute right-3 top-3 max-w-[20rem] rounded-lg border border-amber-500/30 bg-amber-950/80 px-3 py-2 text-[10px] leading-5 text-amber-100 backdrop-blur-sm"><span className="font-semibold">{data.resonance.label}</span><span className="ml-2 text-amber-200/80">{data.resonance.forms.join(' ↔ ')}</span><p className="mt-1 text-amber-100/75">{data.resonance.note}</p></div>}
      {!!netCharge && <div data-chem="ion-charge-badge" className={`pointer-events-none absolute bottom-3 left-3 rounded-lg border px-3 py-2 text-[10px] leading-5 backdrop-blur-sm ${netCharge < 0 ? 'border-cyan-400/40 bg-cyan-950/80 text-cyan-100' : 'border-orange-400/40 bg-orange-950/80 text-orange-100'}`}><span className="font-semibold">净电荷 {netCharge > 0 ? `+${netCharge}` : netCharge}</span><span className="mx-2 opacity-40">|</span><span>{netCharge < 0 ? `多 ${Math.abs(netCharge)} 个电子` : `缺 ${netCharge} 个电子`}</span></div>}
      <div className="pointer-events-none absolute bottom-3 right-3 rounded-lg border border-slate-800 bg-slate-900/85 px-3 py-2 font-mono text-[10px] text-slate-400 backdrop-blur-sm">{renderData.atoms.length} atoms · {renderData.bonds.length} bonds</div>
    </div>
  )
}
