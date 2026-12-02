import * as THREE from 'three'

/**
 * ChemViz · 材质系统
 * ------------------------------------------------------------
 * 批渲染把一个反应里所有原子塞进同一个 InstancedMesh，于是一份材质要服务几十种颜色：
 *   - 颜色走 three 自带的 instanceColor（材质本体保持纯白，交给逐实例颜色去乘）
 *   - 不透明度 three 没有逐实例通道，这里把 aOpacity 注进标准材质
 * 表面质感（粗糙度 / 金属度）按「表面类型」预设，内容层只选预设、不写 shader。
 */

/** atom 非金属原子球 · bond 共价键棍 · metal 金属单质（金属光泽） · shell 半透明罩 */
export type SurfaceKind = 'atom' | 'bond' | 'metal' | 'shell'

const SURFACES: Record<SurfaceKind, { roughness: number; metalness: number }> = {
  atom: { roughness: 0.35, metalness: 0.15 },
  bond: { roughness: 0.5, metalness: 0.1 },
  // 金属单质的教学口径就是「金属光泽」，高金属度 + 低粗糙度，和共价键的塑料感棍子必须一眼分得开
  metal: { roughness: 0.22, metalness: 0.92 },
  // 半透明罩：只做轮廓，不抢里面粒子的注意力
  shell: { roughness: 0.1, metalness: 0 },
}

/**
 * 逐实例不透明度。three 的网格材质只有 diffuse 一个 alpha，
 * 这里在顶点着色器把实例属性读进 varying，再在片元着色器替换最终写色的那一行。
 * 依赖 transparent=true：否则 three 会加上 OPAQUE 宏，输出片段变成常量 alpha。
 */
export function withInstanceOpacity<T extends THREE.Material>(material: T): T {
  material.transparent = true
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aOpacity;\nvarying float vInstanceOpacity;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvInstanceOpacity = aOpacity;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vInstanceOpacity;')
      .replace(
        '#include <opaque_fragment>',
        `
        // 化学边缘：掠射角压暗一圈。纸面底色下氢白球与背景亮度接近、碳黑球靠明暗交界，
        // 这一圈让两种极端都保住轮廓；不做后处理描边，零额外 draw call。
        float chemGrazing = 1.0 - clamp( dot( normalize( normal ), normalize( vViewPosition ) ), 0.0, 1.0 );
        outgoingLight = mix( outgoingLight, vec3( 0.27, 0.31, 0.38 ), pow( chemGrazing, 2.0 ) * 0.42 );
        gl_FragColor = vec4( outgoingLight, diffuseColor.a * vInstanceOpacity );
        `,
      )
  }
  // 同一份注入代码共用一个 program 缓存键，几十个批也只编译一次 shader
  material.customProgramCacheKey = () => 'chemviz:instance-opacity'
  return material
}

/** 批渲染材质：基础色必须纯白，颜色全靠 instanceColor 乘进来 */
export function createBatchMaterial(surface: SurfaceKind) {
  return withInstanceOpacity(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: SURFACES[surface].roughness,
      metalness: SURFACES[surface].metalness,
    }),
  )
}

export interface DashedLineOptions {
  color: THREE.ColorRepresentation
  /** 虚线段长与间隔（场景单位）；晶胞骨架和离子键的疏密靠这两个值调 */
  dashSize?: number
  gapSize?: number
  /** 虚线整体浓淡，逐段 alpha 走顶点色，不依赖它 */
  opacity?: number
}

/**
 * 虚线骨架材质：离子键 / 配位键 / 晶胞棱边一律用 LineSegments + LineDashedMaterial，
 * 不再用一串小圆柱拼接——后者段数一多就是几百个 draw call，且虚线节奏不随线长自适应。
 */
export function createDashedLineMaterial({
  color,
  dashSize = 0.12,
  gapSize = 0.09,
  opacity = 1,
}: DashedLineOptions) {
  return new THREE.LineDashedMaterial({
    color,
    dashSize,
    gapSize,
    transparent: true,
    opacity,
    // 虚线本身不写深度：它只是提示性的骨架 / 静电结合，写深度会把后面的原子啃出黑洞
    depthWrite: false,
    // 逐段淡入淡出走 RGBA 顶点色：three 在 color 属性 itemSize=4 时自动启用 USE_COLOR_ALPHA
    vertexColors: true,
  })
}

/** 液滴：低透明度物理外壳只交代液态水轮廓，不用强折射盖住内部分子 */
export const DROPLET = {
  transparent: true,
  opacity: 0.16,
  roughness: 0.18,
  metalness: 0,
  clearcoat: 0.9,
  clearcoatRoughness: 0.1,
  ior: 1.33,
  depthWrite: false,
  side: THREE.FrontSide,
} as const
