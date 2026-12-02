import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import MoleculeBuilder from '@/components/MoleculeBuilder'
import { STAGE_BG } from '@/engine/stage'
import StageEnvironment from '@/engine/StageEnvironment'
import '@/App.css'

/**
 * ChemViz · 水分子渲染场景（首版静态站点）
 * ------------------------------------------------------------
 * 元素：环境光 + 平行光（投影）+ MoleculeBuilder（实例化原子球 / 化学键棍）+ OrbitControls
 * 交互：鼠标左键拖动旋转视角 / 滚轮缩放（距离已限位）/ 右键平移；
 *       悬停高亮、微放大与名称卡片都由 MoleculeBuilder 的实例事件负责，这里不再挂射线拾取层——
 *       原子全在一颗 InstancedMesh 里，R3F 报回来的 instanceId 已经能定位到具体哪颗球。
 */

function Scene() {
  return (
    <>
      <StageEnvironment />
      {/* 环境光：压低强度，保留平行光形成的明暗交界，避免球体被照平 */}
      <ambientLight intensity={0.3} />

      {/* 平行光：主光源，2048 阴影贴图 + normalBias 让投影边缘更锐利且不产生自阴影条纹 */}
      <directionalLight
        position={[5, 8, 5]}
        intensity={1.6}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-normalBias={0.02}
      />

      <MoleculeBuilder scale={1.6} />

      {/* 地面，让阴影有落点 */}
      <mesh receiveShadow position={[0, -1.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[20, 20]} />
        <shadowMaterial transparent opacity={0.2} depthWrite={false} />
      </mesh>

      {/* minDistance 保证相机不钻进原子（最近球面距原点约 2），maxDistance 防止分子缩到看不清 */}
      <OrbitControls enableDamping dampingFactor={0.08} minDistance={4} maxDistance={12} makeDefault />
    </>
  )
}

export default function MoleculeViewer() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>
          ChemViz <span className="subtitle">· 水分子微观结构</span>
        </h1>
        <p className="tip">拖动鼠标旋转视角，滚轮缩放，右键平移；把指针停在原子上看名称卡片。</p>
      </header>

      <div className="canvas-wrap">
        {/* dpr 上限开放到设备原生像素比：PC 大屏按 window.devicePixelRatio 全量渲染，不再封顶 */}
        <Canvas
          shadows
          dpr={[1, Number.POSITIVE_INFINITY]}
          camera={{ position: [3, 2, 5], fov: 45 }}
        >
          <color attach="background" args={[STAGE_BG]} />
          <Scene />
        </Canvas>
      </div>

      <footer className="app-footer">
        <code>React 18 · Vite · three · @react-three/fiber · @react-three/drei</code>
      </footer>
    </div>
  )
}
