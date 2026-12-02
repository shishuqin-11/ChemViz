/**
 * ChemViz · 全局元素表（118 元素展示名 + 模型配色）
 * 元素数据与配色均由 elements.json 提供，反应 JSON 不重复存储渲染色。
 * 配色保留教材球棍模型约定：氢白、碳黑、氧红、氮蓝、氯绿、硫黄；金属以银白系为主。
 * 带电离子的溶液显色属于物种性质，只由下方白名单覆盖，不改元素本色。
 */
import elementsJson from '@/data/substances/elements.json'

interface ElementMeta {
  name: string
  metal: boolean
  color: string
}

const ELEMENTS: Record<string, ElementMeta> = Object.fromEntries(
  (elementsJson as { symbol: string; name: string; metal: boolean; modelColor: string }[])
    .map((item) => [item.symbol, { name: item.name, metal: item.metal, color: item.modelColor }]),
)

/** 已收录符号表：判据拿它核「内容里出现的元素是否都在表内」，漏一个就有一批原子静默拿回落灰上屏 */
export const ELEMENT_SYMBOLS = Object.keys(ELEMENTS)

/** 表外符号的退回色：宁可画成中性灰，也不猜一个元素色——猜错颜色比不涂色更容易被当成正确口径 */
const UNKNOWN_COLOR = '#cbd5e1'

/** 共价键棍的中性灰：棍不是元素，不参与配色表；数据里 56 处 bondDefaults.color 全是这一个值，所以收进来当唯一常量 */
export const BOND_COLOR = '#64748b'

/**
 * 物种级配色白名单，键是「元素符号 + 电荷」，如 Cu2+ / Fe3+ / Cl-。
 * 只收录教材明确要求按离子/溶液颜色出现的物种；不在表里的离子一律退回元素色
 * （Na⁺ 紫、Cl⁻ 绿就是教材里 NaCl 晶体两种离子的常规画法）。
 * 想加一条进来得同时给出教材出处，判据会把这张表整个枚举出来核对。
 */
const SPECIES_COLORS: Record<string, string> = {
  'Cu2+': '#3b82f6', // CuSO₄ 溶液蓝色
  'Fe2+': '#86efac', // FeSO₄ / FeCl₂ 溶液浅绿色
  'Fe3+': '#d97706', // FeCl₃ 溶液黄色～棕黄
  'Mn7+': '#c026d3', // MnO₄⁻ 紫红色（Mn 在高锰酸根里 +7）
}

/** 「Cu + 两个正电荷」→ 'Cu2+'，「Cl − 一个负电荷」→ 'Cl-'（电荷为 1 时不写数字，跟教材离子符号一致）；中性不产生键 */
export function speciesColorKey(symbol: string, charge?: number) {
  const n = charge ?? 0
  if (!n) return ''
  const magnitude = Math.abs(n) === 1 ? '' : `${Math.abs(n)}`
  return `${symbol}${magnitude}${n > 0 ? '+' : '-'}`
}

/** 元素色（不含离子覆盖），给单质、晶格与配色判据用 */
export const elementColor = (symbol: string) => ELEMENTS[symbol]?.color ?? UNKNOWN_COLOR

/** 渲染取色的唯一入口：先看离子白名单，再落元素表，最后退回中性灰 */
export function atomColorOf(symbol: string, charge?: number) {
  const key = speciesColorKey(symbol, charge)
  return (key && SPECIES_COLORS[key]) || elementColor(symbol)
}

/** 可枚举的白名单键，判据核对「每张里只有这几种物种色」，防止有人往数据里塞私货 */
export const SPECIES_COLOR_KEYS = Object.keys(SPECIES_COLORS)

/**
 * 宏观现象色：沉淀 / 液滴 / 气泡特效的颜色。
 * 之前这些特效直接取 atoms[0].color，于是「Cu(OH)₂ 是蓝色沉淀」这个考点被迫写进了铜原子的颜色里，
 * 铜单质就被带偏成蓝色。现在特效色只由 species.color 的教材现象文案决定，和元素色彻底分开。
 */
const PHENOMENON_COLORS: Record<string, string> = {
  无色: '#e8f6ff',
  白色: '#f8fafc',
  蓝色: '#3b82f6',
  红褐色: '#b45309',
  棕色: '#b45309',
  黄色: '#eab308',
  淡黄色: '#fde68a',
  浅绿色: '#86efac',
  绿色: '#22c55e',
  紫红色: '#c026d3',
  黑色: '#1f2937',
  银白色: '#e5e7eb',
}

/** 先匹配长词：「红褐色」不能被「红色」抢走，「淡黄色」不能被「黄色」抢走 */
const PHENOMENON_WORDS = Object.keys(PHENOMENON_COLORS).sort((a, b) => b.length - a.length)

/** 由 species.color 的中文文案取特效色；没写或写不出颜色词就退回「无色」，不瞎猜 */
export function phenomenonColorOf(text?: string) {
  const hit = PHENOMENON_WORDS.find((w) => text?.includes(w))
  return PHENOMENON_COLORS[hit ?? ''] ?? PHENOMENON_COLORS['无色']
}

export const elementName = (symbol: string) => ELEMENTS[symbol]?.name ?? ''

export const isMetalElement = (symbol: string) => ELEMENTS[symbol]?.metal ?? false

/** 卡片首行：有中文名就说「氧」，没收录就退回符号本身 */
export function elementTitle(symbol: string) {
  const name = elementName(symbol)
  return name ? `${name}（${symbol}）` : symbol
}
