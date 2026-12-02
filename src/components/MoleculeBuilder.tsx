import { useCallback, useMemo } from 'react'
import * as THREE from 'three'
import waterJson from '@/data/water.json'
import InstanceBatch, { type BatchWriter } from '@/engine/InstanceBatch'
import DashedSegments, { type SegmentWriter } from '@/engine/DashedSegments'
import PickCard from '@/engine/PickCard'
import type { PickableAtom } from '@/engine/picking'
import { BOND_COLOR, atomColorOf, elementName, elementTitle } from '@/engine/elements'
import { usePickingStore } from '@/store/usePickingStore'
import type { MoleculeBond, MoleculeData } from '@/types/molecule'

/**
 * ChemViz · 分子搭建器
 * ------------------------------------------------------------
 * 输入：描述原子坐标与化学键的分子 JSON（坐标单位为埃）
 * 输出：最多三次提交 —— 一份 InstancedMesh 画完所有原子球，一份 InstancedMesh 画完所有实心棍，
 * 一份 LineSegments 画完所有虚线段。原子数从 3 颗涨到 1000 颗也只有一份球几何、一批实例矩阵，
 * 所以「重复元素很多的物种」（晶体团簇、大分子）不会变成上千个 mesh / 上千次 draw call。
 *
 * 位置在这里就换算成世界坐标（缩放 + rotationDeg + position 偏移），批本身不带变换：
 * 实例事件、光晕与卡片读的是同一份坐标，鼠标停在球上时三者才不会各说各话。
 *
 * 悬停走实例事件而不是射线层：原子全在一颗 InstancedMesh 里，R3F 会把命中实例的序号
 * （event.instanceId）一并交给回调，一个批就够定位到具体哪颗球，不必再维护第二份登记表。
 * 悬停只做两件事——那颗球放大 1.05 倍、外面罩一圈发光轮廓，颜色一律不动（元素色只由元素表决定）；
 * 符号 / 中文名 / 化合价写在旁边的 Html 卡片里，移开鼠标后缩放与轮廓都退回原状、卡片随之消失。
 *
 * 颜色不接受数据输入：一律 atomColorOf(element, charge)，取自 src/engine/elements.ts 的全局元素表。
 *
 * 键按 JSON 的 type / style 分两条通道：共价键是实心棍，离子键与配位键是 LineDashedMaterial 虚线段，
 * 和 scripts/verify-reaction-data.cjs 的 I3 判据（线型必须跟键型走）严格对齐。
 */

/** 悬停微放大：够看出「就是这颗」，又不至于把相邻的键棍顶开 */
const HOVER_SCALE_UP = 1.05
/** 按下到松手的屏幕行程超过这个像素数，就当作在转视角而不是在点原子 */
const CLICK_MAX_TRAVEL_PX = 6
/** 发光轮廓的色：只画在轮廓上，绝不涂到原子本体（本体色只有元素表一个来源） */
const HALO_COLOR = '#67e8f9'
/** 轮廓球比原子大出的倍数：再小就被原子自己的高光盖住，看不出是一圈光 */
const HALO_RADIUS_FACTOR = 1.35

type Vec3 = [number, number, number]

// JSON 导入会把字面量拓宽成 string，只能在加载边界做一次断言
const water = waterJson as unknown as MoleculeData

/** 分子结构类型统一定义在 @/types/molecule，这里转发给既有调用方 */
export type { MoleculeAtom, MoleculeBond, MoleculeData } from '@/types/molecule'

export interface MoleculeBuilderProps {
  /** 缺省渲染水分子，传入其他分子 JSON 即可复用 */
  data?: MoleculeData
  /** 场景单位 / 埃 的比例，用于把分子数据放大到相机可视范围 */
  scale?: number
  position?: Vec3
  /** 欧拉角，单位度，按 THREE.Euler 的 XYZ 顺序，与 reaction JSON 里的 rotationDeg 对齐 */
  rotationDeg?: Vec3
}

interface PlacedAtom extends PickableAtom {
  color: string
  element: string
}

interface SolidBond {
  from: THREE.Vector3
  to: THREE.Vector3
  radius: number
  color: string
}

interface DashedBond {
  from: THREE.Vector3
  to: THREE.Vector3
  color: string
}

const DEFAULT_ROTATION: Vec3 = [0, 0, 0]
const DEFAULT_POSITION: Vec3 = [0, 0, 0]

/** 离子键 / 配位键画虚线，共价键画实心棍；缺省按共价键处理 */
const isDashed = (bond: MoleculeBond) =>
  bond.style === 'dashed' || bond.type === 'ionic' || bond.type === 'coordinate'

/**
 * 卡片上的化合价读数：正数带 +、负数自带 −、单质是 0（教材口径「单质里元素化合价为零」）。
 * 数据没标氧化数就返回空串，由卡片如实写「未标注」，不拿元素常见价态替学生猜一个。
 */
const valenceText = (n?: number) => (n === undefined ? '' : n > 0 ? `+${n}` : `${n}`)

export default function MoleculeBuilder({
  data = water,
  scale = 1,
  position = DEFAULT_POSITION,
  rotationDeg = DEFAULT_ROTATION,
}: MoleculeBuilderProps) {
  const layout = useMemo(() => {
    const atomRadius = data.atomDefaults?.radius ?? 0.35
    const bondRadius = data.bondDefaults?.radius ?? 0.09

    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        THREE.MathUtils.degToRad(rotationDeg[0]),
        THREE.MathUtils.degToRad(rotationDeg[1]),
        THREE.MathUtils.degToRad(rotationDeg[2]),
      ),
    )
    const offset = new THREE.Vector3(...position)

    const atoms: PlacedAtom[] = data.atoms.map((atom) => {
      const point = new THREE.Vector3(atom.position[0], atom.position[1], atom.position[2] ?? 0)
        .multiplyScalar(scale)
        .applyQuaternion(q)
        .add(offset)
      const charge = atom.charge ?? 0
      const label = atom.label || elementTitle(atom.element)
      return {
        key: atom.id,
        position: point,
        radius: (atom.radius ?? atomRadius) * scale,
        color: atomColorOf(atom.element, atom.charge),
        title: `${label} · ${atom.id}`,
        detail: [
          atom.oxidationState !== undefined ? `氧化数 ${atom.oxidationState > 0 ? '+' : ''}${atom.oxidationState}` : '',
          charge ? `带 ${charge > 0 ? '+' : ''}${charge} 电荷` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        // 卡片三行的真源：符号取数据、中文名取全局元素表（表里没收录才退回数据里的 label）、
        // 化合价取数据里的氧化数——教材口径下这两个数在分子里就是同一个读数
        card: {
          symbol: atom.element,
          name: elementName(atom.element) || atom.label || atom.element,
          valence: valenceText(atom.oxidationState),
        },
        element: atom.element,
        visible: true,
      }
    })

    const byId = new Map(atoms.map((a) => [a.key, a] as const))
    const solids: SolidBond[] = []
    const dashed: DashedBond[] = []
    for (const bond of data.bonds) {
      const start = byId.get(bond.atoms[0])
      const end = byId.get(bond.atoms[1])
      if (!start || !end || start.position.distanceTo(end.position) < 1e-4) continue
      if (isDashed(bond)) dashed.push({ from: start.position, to: end.position, color: BOND_COLOR })
      else {
        const order = Math.max(1, Math.min(3, bond.order ?? 1))
        const direction = end.position.clone().sub(start.position).normalize()
        const reference = Math.abs(direction.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
        const lateral = new THREE.Vector3().crossVectors(direction, reference).normalize().multiplyScalar(0.14 * scale)
        for (let lane = 0; lane < order; lane += 1) {
          const offset = lateral.clone().multiplyScalar(lane - (order - 1) / 2)
          solids.push({
            from: start.position.clone().add(offset),
            to: end.position.clone().add(offset),
            radius: (bond.radius ?? bondRadius) * scale,
            color: BOND_COLOR,
          })
        }
      }
    }

    return { atoms, solids, dashed }
  }, [data, scale, position, rotationDeg])

  /**
   * 静态批只在 write 闭包换人时重写，而高亮恰恰只改变闭包读到的东西。
   * 所以订阅「现在该亮谁」的两个 key：悬停一变，闭包身份就变，批才跟着重画。
   */
  const hoverKey = usePickingStore((s) => s.hover?.key ?? null)
  const selectedKey = usePickingStore((s) => s.selected?.key ?? null)
  const litKeys = useMemo(() => new Set([hoverKey, selectedKey]), [hoverKey, selectedKey])
  const litAtoms = useMemo(
    () => layout.atoms.filter((atom) => litKeys.has(atom.key)),
    [layout, litKeys],
  )

  /**
   * 实例事件 → 同一份 usePickingStore。序号就是 layout.atoms 的下标：
   * 批按这个数组的顺序写入，R3F 报回来的 instanceId 与之同源，不需要再拿世界坐标反查。
   */
  const onAtomOver = useCallback(
    (index: number) => usePickingStore.getState().setHover(layout.atoms[index] ?? null),
    [layout],
  )
  const onAtomOut = useCallback(() => usePickingStore.getState().setHover(null), [])
  /**
   * 拖视角的松手不算点击：R3F 只在「这次点击没命中任何东西」时才用 delta 决定要不要发 pointerMissed，
   * onClick 本身不裁行程——按住球拖 40×30px 转完视角，松手那一刻射线还在球上，卡片就被固定住了。
   * 所以这里自己拿 event.delta（按下与松手的屏幕像素行程）挡一下。
   */
  const onAtomClick = useCallback(
    (index: number, event?: { delta?: number }) => {
      if ((event?.delta ?? 0) > CLICK_MAX_TRAVEL_PX) return
      usePickingStore.getState().toggleSelect(layout.atoms[index] ?? null)
    },
    [layout],
  )
  // 点到原子以外（画布空白处、键棍、地面）取消固定，与卡片上「点击空白处取消固定」同一口径
  const onMissedClick = useCallback(() => usePickingStore.getState().toggleSelect(null), [])

  const writeAtoms = useCallback(
    (w: BatchWriter) => {
      layout.atoms.forEach((atom, i) => {
        w.sphere(
          i,
          atom.position.x,
          atom.position.y,
          atom.position.z,
          atom.radius * (litKeys.has(atom.key) ? HOVER_SCALE_UP : 1),
          1,
        )
        // 本体色永远等于元素表：高亮只加轮廓，涂色会让「这颗球是什么元素」有两个答案
        w.tint(i, atom.color)
      })
    },
    [layout, litKeys],
  )

  // 一根键就是一个实例：位置在两端中点，长度与粗细走实例矩阵的缩放
  const writeBonds = useCallback(
    (w: BatchWriter) => {
      layout.solids.forEach((bond, i) => {
        w.bar(i, bond.from.x, bond.from.y, bond.from.z, bond.to.x, bond.to.y, bond.to.z, bond.radius, 1)
        w.tint(i, bond.color)
      })
    },
    [layout],
  )

  const writeDashed = useCallback(
    (w: SegmentWriter) => {
      layout.dashed.forEach((bond, i) => {
        w.set(i, bond.from.x, bond.from.y, bond.from.z, bond.to.x, bond.to.y, bond.to.z, bond.color, 0.9)
      })
    },
    [layout],
  )

  return (
    <>
      <InstanceBatch
        unit="sphere"
        surface="atom"
        count={layout.atoms.length}
        dynamic={false}
        write={writeAtoms}
        onInstanceOver={onAtomOver}
        onInstanceOut={onAtomOut}
        onInstanceClick={onAtomClick}
        onMissedClick={onMissedClick}
      />
      <InstanceBatch unit="cylinder" surface="bond" count={layout.solids.length} dynamic={false} write={writeBonds} />
      <DashedSegments count={layout.dashed.length} dynamic={false} write={writeDashed} />

      {/* 光晕只在有人被点亮时进场景：静态那三份批的 draw call 数不受交互影响 */}
      {litAtoms.map((atom) => (
        <AtomHalo key={atom.key} position={atom.position} radius={atom.radius * HOVER_SCALE_UP} />
      ))}

      <PickCard />
    </>
  )
}

/**
 * 发光外轮廓：一颗稍大的球只画背面，加法混合把原子边缘外一圈推亮。
 * raycast 关掉——它罩在原子外面，若不关就会先于原子被射线命中，卡片会报成「什么都没打到」。
 */
function AtomHalo({ position, radius }: { position: THREE.Vector3; radius: number }) {
  return (
    <mesh position={[position.x, position.y, position.z]} raycast={() => {}}>
      <sphereGeometry args={[radius * HALO_RADIUS_FACTOR, 24, 24]} />
      <meshBasicMaterial
        color={HALO_COLOR}
        transparent
        opacity={0.32}
        side={THREE.BackSide}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  )
}
