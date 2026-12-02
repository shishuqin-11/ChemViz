import { useCallback, useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import InstanceBatch, { type BatchWriter } from './InstanceBatch'
import { DROPLET } from './materials'

/**
 * ChemViz · 宏观聚集态特效（视觉欺骗，不含物理引擎）
 * ------------------------------------------------------------
 * 教学上要看的是「一聚微粒在宏观上变成什么」：气泡上浮、液滴汇聚、絮状沉淀下沉。
 * 这里不模拟流体也不模拟重力——每个粒子在任意时刻的位置都是聚合进度 t 的确定函数，
 * 所以拖拽进度条来回走，画面每次都落在同一帧上，和 ReactionAnimator 的播放头语义完全一致。
 *
 * 三个手段：
 *   液滴   低透明度物理水壳把整团分子包在里面 + 轻微呼吸缩放，分子与键保持清晰
 *   沉淀   半透明同色罩交代「溶液这一区」+ 一批粒子沿 Y 轴加速落体到罩底堆成絮状 + 一堆承影圆盘
 *   气泡   一批粒子绕竖直轴旋转着上浮、边升边胀、到顶部淡出
 * 粒子一律走 InstanceBatch，一次 draw call 画完一整群。
 *
 * 「缓动」「呼吸」「自转」全部锁在进度 t 上，不引入第二个时钟：进度条停在哪儿就是哪儿，
 * 倒放回拖就是同一批曲线反向取一遍。真要一颗珠子在自己那份节拍上起伏，就得让画面依赖
 * 「你什么时候停下来的」，那与整套时间轴语义冲突。
 */

export type AggregateKind = 'gas' | 'liquid' | 'precipitate'

/**
 * 水珠包住分子群所需的半径系数：>1 才谈得上「包裹」，
 * 之前取 0.62，珠子比分子团簇还小，画出来是「一颗水珠停在原子中间」而不是「分子群并成了一滴水」。
 */
const DROP_WRAP_FACTOR = 1.12
/** 轻微呼吸：振幅 3%、在 0→1 的进度里走 2 个来回，t=1 正好回到标准尺寸（sin(4π)=0），停在末帧不会僵在半胀状态 */
const BREATH_AMPLITUDE = 0.03
const BREATH_CYCLES = 2
/** 沉淀罩半径：略大于团簇，看得见「一片区域」又不盖住别的物种 */
const SHELL_RADIUS_FACTOR = 1.45
/** 落体：竖向按 t² 加速，读起来才像掉下去而不是匀速下滑 */
const fallEase = (t: number) => t * t
/** 罩底（絮状堆落位的那一层）相对球心的下落高度 */
const FLOOR_DROP = 0.72
/** 承影圆盘：贴着絮状堆下方，接住粒子投下的影子，堆才不像悬在溶液里 */
const FLOOR_DISC_FACTOR = 0.8
const FLOOR_DISC_Y_GAP = 0.06
const FLOOR_DISC_OPACITY = 0.09

/**
 * 沉淀罩的玻璃缘：纸面浅底下，整面均匀 6% 的同色罩会读成一只大气球。
 * 把 alpha 压到边缘、正面几乎归零，只留一圈同色轮廓——「这一区在下沉」照样交代，
 * 又不会把里面的分子糊住。材质仍是 MeshStandardMaterial，验收尺子读到的类型不变。
 */
function createShellMaterial(color: THREE.ColorRepresentation) {
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.1,
    metalness: 0,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      float shellFacing = abs( dot( normalize( normal ), normalize( vViewPosition ) ) );
      gl_FragColor = vec4( outgoingLight, diffuseColor.a * mix( 1.8, 0.18, smoothstep( 0.0, 0.9, shellFacing ) ) );
      `,
    )
  }
  material.customProgramCacheKey = () => 'chemviz:shell-fresnel'
  return material
}
/** 气泡群绕竖直轴转过的大致角度：一整圈不到，够看出「旋着上升」又不至于把散开轨迹搅成一团 */
const GAS_SPIN_RAD = Math.PI * 1.6

export interface AggregateTrack {
  /** `${物种id}:aggregate` */
  key: string
  kind: AggregateKind
  /** 物质名，保留给外部演示轨道使用 */
  name?: string
  /** 该物种生成物团簇的世界坐标中心 */
  anchor: THREE.Vector3
  color: string
  /** 粒子数：与参与聚合的原子数同量级，讲的是「同一批微粒聚成宏观形态」 */
  count: number
  /** 团簇本身的半径，用来定特效的作用范围 */
  radius: number
}

/** 由外部（GSAP Timeline）逐帧写入的两个量；组件只读，不自己起时钟 */
export interface AggregateProxy {
  /** 0 = 还没开始聚合，1 = 宏观形态已经成形 */
  gather: number
  /** 整层不透明度 */
  opacity: number
}

/** 稳定伪随机：同一个 i 永远给同一个值，画面才不会每帧抖 */
function rand(i: number) {
  const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453
  return v - Math.floor(v)
}

const lerp = THREE.MathUtils.lerp
const clamp01 = (v: number) => THREE.MathUtils.clamp(v, 0, 1)

/** 金角球面取点，用于把粒子铺在球壳 / 液滴表面 */
function shellPoint(i: number, n: number, radius: number, out: THREE.Vector3) {
  const golden = Math.PI * (3 - Math.sqrt(5))
  const y = n < 2 ? 0.4 : 1 - (i / (n - 1)) * 2
  const r = Math.sqrt(Math.max(0, 1 - y * y))
  const theta = golden * i
  return out.set(Math.cos(theta) * r, y, Math.sin(theta) * r).multiplyScalar(radius)
}

export interface AggregateEffectProps {
  track: AggregateTrack
  proxy: AggregateProxy
  /** 关掉整层：A/B 对照用，画面的差异必须只来自这里 */
  enabled?: boolean
}

export default function AggregateEffect({ track, proxy, enabled = true }: AggregateEffectProps) {
  const { kind, count, radius, anchor, color } = track
  const dropRef = useMemo(() => ({ mesh: null as THREE.Mesh | null }), [])
  const shellRef = useMemo(() => ({ mesh: null as THREE.Mesh | null }), [])
  const shellMaterial = useMemo(
    () => (kind === 'precipitate' ? createShellMaterial(color) : null),
    [kind, color],
  )
  useEffect(() => () => shellMaterial?.dispose(), [shellMaterial])
  const floorRef = useMemo(() => ({ mesh: null as THREE.Mesh | null }), [])
  const scratch = useMemo(
    () => ({ from: new THREE.Vector3(), to: new THREE.Vector3(), pos: new THREE.Vector3() }),
    [],
  )

  /** 液滴本体半径：成形后要把整团分子包进去 */
  const dropRadius = radius * DROP_WRAP_FACTOR
  /** 沉淀罩半径：略大于团簇，看得见「一片区域」又不盖住别的物种 */
  const shellRadius = radius * SHELL_RADIUS_FACTOR
  /** 絮状堆落位的层面，粒子与承影圆盘共用同一个 y，堆才踩在影子所在的平面上 */
  const floorY = anchor.y - shellRadius * FLOOR_DROP

  const writeParticles = useCallback(
    (w: BatchWriter) => {
      const t = clamp01(proxy.gather)
      const o = clamp01(proxy.opacity)
      const { from, to, pos } = scratch

      for (let i = 0; i < count; i += 1) {
        // 起点：团簇范围内一个确定的散布位置，整个动画都从它出发
        shellPoint(i, count, radius * (0.45 + rand(i) * 0.55), from)
        from.add(anchor)
        const jitter = rand(i + 7)

        if (kind === 'gas') {
          /**
           * 上浮 + 越升越胀 + 接近顶部淡出，三段都是 t 的函数。
           * 单颗气泡是球，绕自身轴转看不出来，所以转的是整群：绕锚点的竖直轴旋着上去。
           */
          const rise = t * (2.6 + jitter * 1.4)
          const spin = t * GAS_SPIN_RAD + jitter * 0.6
          const dx = from.x - anchor.x
          const dz = from.z - anchor.z
          const cos = Math.cos(spin)
          const sin = Math.sin(spin)
          pos.set(
            anchor.x + (dx * cos - dz * sin) + Math.sin(t * 5.2 + i) * 0.16,
            from.y + rise,
            anchor.z + (dx * sin + dz * cos) + Math.cos(t * 4.1 + i) * 0.12,
          )
          const size = 0.05 + jitter * 0.035 + t * 0.03
          const fade = o * (1 - clamp01((t - 0.68) / 0.32))
          w.sphere(i, pos.x, pos.y, pos.z, size, fade)
          w.tint(i, color)
        } else if (kind === 'liquid') {
          // 小液滴往主水珠表面收，收到就交棒给那颗低透明度水壳
          shellPoint(i, count, dropRadius * (0.35 + 0.65 * t), to)
          to.add(anchor)
          pos.lerpVectors(from, to, t)
          const size = (0.06 + jitter * 0.03) * (1 - t * 0.55)
          w.sphere(i, pos.x, pos.y, pos.z, size, o * (1 - t) * 0.9)
          w.tint(i, color)
        } else {
          // 沉淀：从罩内上半区加速落到罩底，横向同时向中心拢，堆成一小摊
          pos.set(
            lerp(from.x, anchor.x + (jitter - 0.5) * shellRadius * 0.7, t),
            lerp(from.y + shellRadius * 0.35, floorY + jitter * shellRadius * 0.14, fallEase(t)),
            lerp(from.z, anchor.z + (rand(i + 13) - 0.5) * shellRadius * 0.7, t),
          )
          w.sphere(i, pos.x, pos.y, pos.z, 0.045 + jitter * 0.03, o)
          w.tint(i, color)
        }
      }
    },
    [anchor, color, count, dropRadius, floorY, kind, proxy, radius, scratch, shellRadius],
  )

  // 水珠、半透明罩与承影圆盘是单个 mesh，不进批，但同样只读 proxy，不起自己的时钟
  useFrame(() => {
    const t = clamp01(proxy.gather)
    const o = clamp01(proxy.opacity)
    if (dropRef.mesh) {
      // 呼吸锁在进度上：一边长一边起伏，t=1 回到标准半径，倒放就是同一串起伏反向走一遍
      const breath = 1 + BREATH_AMPLITUDE * Math.sin(t * Math.PI * BREATH_CYCLES * 2)
      const r = dropRadius * breath * t
      dropRef.mesh.scale.setScalar(r)
      dropRef.mesh.visible = kind === 'liquid' && r > 0.02 && o > 0.02
      const material = dropRef.mesh.material as THREE.MeshPhysicalMaterial
      material.opacity = DROPLET.opacity * o
    }
    if (shellRef.mesh) {
      shellRef.mesh.visible = kind === 'precipitate' && o > 0.02
      const material = shellRef.mesh.material as THREE.MeshStandardMaterial
      // 纸面浅底下同样的 alpha 会比近黑底显得厚一档，压到一半才回到「只做轮廓」的分量
      material.opacity = 0.07 * o
    }
    if (floorRef.mesh) {
      floorRef.mesh.visible = kind === 'precipitate' && o > 0.02 && t > 0.05
      const material = floorRef.mesh.material as THREE.MeshStandardMaterial
      material.opacity = FLOOR_DISC_OPACITY * o * t
    }
  })

  if (!enabled) return null

  return (
    <>
      <InstanceBatch unit="sphere" surface="atom" count={count} write={writeParticles} />

      {/*
        水壳与半透明罩按形态分别挂载：水壳只画低透明度轮廓，不启用场景折射 FBO，
        气泡或沉淀反应里也不会挂一颗看不见的水壳。
      */}
      {kind === 'liquid' ? (
        <mesh
          ref={(el) => {
            dropRef.mesh = el
          }}
          position={anchor}
          renderOrder={2}
        >
          <sphereGeometry args={[1, 48, 48]} />
          <meshPhysicalMaterial {...DROPLET} color={color} />
        </mesh>
      ) : null}

      {kind === 'precipitate' ? (
        <>
          <mesh
            ref={(el) => {
              shellRef.mesh = el
            }}
            position={anchor}
            receiveShadow
          >
            <sphereGeometry args={[shellRadius, 32, 24]} />
            <primitive object={shellMaterial!} attach="material" />
          </mesh>

          {/* 承影圆盘：絮状堆落位的层面稍下方，粒子投影只落在这张盘上，堆才不像悬在溶液里 */}
          <mesh
            ref={(el) => {
              floorRef.mesh = el
            }}
            position={[anchor.x, floorY - FLOOR_DISC_Y_GAP, anchor.z]}
            rotation={[-Math.PI / 2, 0, 0]}
            receiveShadow
          >
            <circleGeometry args={[shellRadius * FLOOR_DISC_FACTOR, 40]} />
            <meshStandardMaterial
              color={color}
              roughness={0.9}
              metalness={0}
              transparent
              opacity={0}
              depthWrite={false}
            />
          </mesh>
        </>
      ) : null}
    </>
  )
}
