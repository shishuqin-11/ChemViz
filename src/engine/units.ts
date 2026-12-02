import * as THREE from 'three'

/**
 * ChemViz · 单位几何库（实例化的前提）
 * ------------------------------------------------------------
 * InstancedMesh 一次 draw call 画 N 个「同一份几何 + N 个变换矩阵」，所以几何必须是单位尺寸：
 * 球半径 1、圆柱高 1 且轴向 +Y（原点在中心）。原子半径、键长、键宽全部落到实例矩阵的缩放里，
 * 于是整个场景只需要两份几何，而不是每个原子 / 每根键各建一个 geometry。
 */

export type UnitKind = 'sphere' | 'cylinder'

/** 球体细分档位：40×40 在大屏全屏下才看得出棱，往下每档都是拿轮廓换三角形 */
const SPHERE_TIERS = [40, 24, 16, 12]
/** 满档值：小批量的原子、特效粒子一律按它建几何，教学画面不牺牲画质 */
const SPHERE_SEGMENTS = SPHERE_TIERS[0]
/**
 * 整批球的三角形预算。软件光栅实测：39 万三角形 ≈ 184 ms/帧，107 万 ≈ 428 ms/帧，
 * 50 万是「一帧还不至于卡到手感断掉」的位置。真实 GPU 上这个量级远未饱和。
 */
const SPHERE_TRIANGLE_BUDGET = 500_000
/** 圆柱侧面分段：键是细棍，24 段足够圆，再多是白给的顶点 */
const CYLINDER_SEGMENTS = 24

/** 球体按段数算三角形数（three 的 SphereGeometry：两极各 widthSegments 个，中间每圈两个） */
export const sphereTrisOf = (segments: number) => 2 * segments * (segments - 1)

/**
 * 球的细分按「这一批一共要吃多少三角形」选档。三角形数 ≈ 4·段数² × 实例数，段数是平方项，
 * 实例一多它是最先该让的东西：4913 颗球按 40×40 是 1530 万个三角形，全是看不见的圆滑；按 12×12 只有 130 万。
 * 反应里的原子与特效粒子都在几十颗量级，永远拿满档，教学画面不受影响。
 */
export function sphereSegmentsFor(instanceCount: number) {
  for (const segments of SPHERE_TIERS)
    if (instanceCount * sphereTrisOf(segments) <= SPHERE_TRIANGLE_BUDGET) return segments
  return SPHERE_TIERS[SPHERE_TIERS.length - 1]
}

const prototypes = new Map<string, THREE.BufferGeometry>()

function prototypeOf(kind: UnitKind, segments: number) {
  const key = `${kind}:${segments}`
  const cached = prototypes.get(key)
  if (cached) return cached
  const built =
    kind === 'sphere'
      ? new THREE.SphereGeometry(1, segments, segments)
      : new THREE.CylinderGeometry(1, 1, 1, CYLINDER_SEGMENTS, 1)
  prototypes.set(key, built)
  return built
}

/**
 * 每批一份克隆体：逐实例不透明度是挂在几何上的 InstancedBufferAttribute，
 * 不同批的实例数与数组都不同，不能共用同一个原型几何。
 * 克隆只发生在挂载时（批数个位数），顶点数据本身不再逐原子复制。
 */
export function unitGeometry(kind: UnitKind, segments = SPHERE_SEGMENTS) {
  return prototypeOf(kind, kind === 'sphere' ? segments : CYLINDER_SEGMENTS).clone()
}

/** 圆柱默认沿 +Y，把 Y 轴转到键向量的四元数由调用方复用同一个实例算 */
export const CYLINDER_AXIS = new THREE.Vector3(0, 1, 0)
