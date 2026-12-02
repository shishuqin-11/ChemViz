import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { usePickingStore } from '@/store/usePickingStore'

/**
 * ChemViz · 原子名称卡片（drei Html）
 * ------------------------------------------------------------
 * 只读 usePickingStore，不管悬停是谁报的：晶格与反应场景由 PickingLayer 的射线求交写入，
 * 分子页由 InstancedMesh 自己的实例事件写入。两条通道共用这一份 DOM，才不会出现同一颗原子两张卡片。
 *
 * 卡片挂在一个跟随原子的空对象上：原子每帧都在动，DOM 只有跟着才不像贴错了位置。
 * 逐帧改写之外渲染时还要按当前坐标落一次位——首次悬停那一帧 useFrame 还没跑过，不落位卡片会从场景原点飞过来。
 */

export default function PickCard() {
  const anchor = useRef<THREE.Group>(null)
  const hover = usePickingStore((s) => s.hover)
  const selected = usePickingStore((s) => s.selected)
  const card = selected ?? hover
  const lines = card?.card

  useFrame(() => {
    const s = usePickingStore.getState()
    const item = s.selected ?? s.hover
    if (anchor.current && item) anchor.current.position.copy(item.position)
  })

  return (
    <group
      ref={anchor}
      position={card ? [card.position.x, card.position.y, card.position.z] : undefined}
    >
      {card?.visible ? (
        <Html center zIndexRange={[30, 20]} pointerEvents="none" style={{ pointerEvents: 'none' }}>
          <div data-chem="pick-card" className="w-max -translate-y-7 rounded-lg border border-cyan-500/40 bg-slate-900/95 px-3 py-2 shadow-lg shadow-cyan-500/10">
            {lines ? (
              <>
                <p className="font-mono text-base font-bold leading-none text-cyan-200">{lines.symbol}</p>
                <p className="mt-1 text-xs font-semibold text-slate-100">{lines.name}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                  化合价 {lines.valence || '未标注'}
                </p>
              </>
            ) : (
              <>
                <p className="font-mono text-xs font-semibold text-cyan-300">{card.title}</p>
                {card.detail ? (
                  <p className="mt-0.5 max-w-[16rem] text-[11px] leading-snug text-slate-400">
                    {card.detail}
                  </p>
                ) : null}
              </>
            )}
            <p className="mt-1 text-[10px] text-slate-500">
              {selected ? '点击空白处取消固定' : '点击可固定这张卡片'}
            </p>
          </div>
        </Html>
      ) : null}
    </group>
  )
}
