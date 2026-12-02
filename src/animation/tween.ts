/**
 * ChemViz · 内置补间引擎
 * ------------------------------------------------------------
 * 只实现本项目真正用到的三种能力，替代此前的第三方动画库（专有许可，与 GPL-3.0-only 冲突）：
 *   1. timeline()：以「进度 0~1」为唯一时间单位的 fromTo 时间轴。整条轴不靠墙钟推进，
 *      progress(p) 直接反解姿态，所以拖拽、倒放、重复取样必然落在同一帧。
 *   2. to()：墙钟驱动的标量补间，供晶格组装与聚合代理使用。
 *   3. 相对值与 repeat：'+=6.2831' 这类增量与无限循环，用于整团自转。
 *
 * 缓动沿用 GSAP 命名口径（none / power1~power4 的 in / out / inOut），迁移时数据里的
 * PHASE_EASES 不必改写；power_n 对应 n+1 次幂。
 */

type NumericProps = Record<string, number>

export type Ease = (t: number) => number

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** power1=二次、power2=三次、power3=四次、power4=五次，与 GSAP 的命名一致 */
function powerEase(exp: number, mode: 'in' | 'out' | 'inout'): Ease {
  if (mode === 'in') return (t) => t ** exp
  if (mode === 'out') return (t) => 1 - (1 - t) ** exp
  return (t) => (t < 0.5 ? (2 * t) ** exp / 2 : 1 - (2 - 2 * t) ** exp / 2)
}

const EASE_CACHE = new Map<string, Ease>()

export function easeOf(name?: string): Ease {
  const key = name ?? 'none'
  const cached = EASE_CACHE.get(key)
  if (cached) return cached
  let ease: Ease = (t) => t
  if (key !== 'none') {
    const [power, mode] = key.split('.')
    const exp = Number.parseInt(power.replace('power', ''), 10)
    if (Number.isFinite(exp) && exp >= 1 && exp <= 4) ease = powerEase(exp + 1, (mode as 'in' | 'out' | 'inout') ?? 'inout')
  }
  EASE_CACHE.set(key, ease)
  return ease
}

const RESERVED = new Set(['duration', 'ease', 'repeat', 'overwrite', 'immediateRender'])

interface PropSpan {
  prop: string
  from: number
  to: number
}

function resolveSpans(target: object, vars: Record<string, unknown>): PropSpan[] {
  const spans: PropSpan[] = []
  for (const [prop, raw] of Object.entries(vars)) {
    if (RESERVED.has(prop)) continue
    const base = Number((target as NumericProps)[prop]) || 0
    if (typeof raw === 'string' && (raw.startsWith('+=') || raw.startsWith('-='))) {
      spans.push({ prop, from: base, to: base + Number(raw.slice(2)) * (raw.startsWith('-=') ? -1 : 1) })
    } else {
      spans.push({ prop, from: base, to: Number(raw) })
    }
  }
  return spans
}

/* ============================ 墙钟补间 ============================ */

interface Tween {
  target: object
  spans: PropSpan[]
  duration: number
  ease: Ease
  repeat: number
  elapsed: number
}

const liveTweens = new Set<Tween>()
let rafId: number | null = null
let lastStamp = 0

/** 单帧最长推进 0.1s：标签页切回来时不让补间瞬移到终点，也不让自转角度跳圈 */
const MAX_STEP = 0.1

function applyTween(tween: Tween, elapsed: number) {
  const t = tween.duration <= 0 ? 1 : clamp01(elapsed / tween.duration)
  const k = tween.ease(t)
  const box = tween.target as NumericProps
  for (const span of tween.spans) box[span.prop] = span.from + (span.to - span.from) * k
}

function pumpTweens(now: number) {
  const step = Math.min(MAX_STEP, Math.max(0, (now - lastStamp) / 1000))
  lastStamp = now
  for (const tween of [...liveTweens]) {
    tween.elapsed += step
    const cycles = tween.duration <= 0 ? 1 : tween.elapsed / tween.duration
    if (tween.repeat >= 0 && cycles > tween.repeat + 1) {
      applyTween(tween, tween.duration)
      liveTweens.delete(tween)
    } else {
      applyTween(tween, tween.duration <= 0 ? tween.duration : tween.elapsed % tween.duration)
    }
  }
  rafId = liveTweens.size ? requestAnimationFrame(pumpTweens) : null
}

export interface TweenHandle {
  kill(): void
}

/**
 * gsap.to 的同形替身：vars 里除 duration/ease/repeat/overwrite 之外的键都当作补间属性。
 * overwrite: 'auto' 只掐掉同一目标上抢同一属性的在途补间，不同属性可以共存
 * （晶格的组装进度 t 与自转角度 angle 就并行在同一条 proxy 上）。
 */
export function to(target: object, vars: Record<string, unknown>): TweenHandle {
  const spans = resolveSpans(target, vars)
  for (const other of [...liveTweens]) {
    if (other.target !== target) continue
    if (vars.overwrite === true || other.spans.some((s) => spans.some((n) => n.prop === s.prop))) liveTweens.delete(other)
  }
  const tween: Tween = {
    target,
    spans,
    duration: Number(vars.duration ?? 0.5),
    ease: easeOf(typeof vars.ease === 'string' ? vars.ease : undefined),
    repeat: Number(vars.repeat ?? 0),
    elapsed: 0,
  }
  if (tween.duration <= 0) applyTween(tween, 0)
  else {
    liveTweens.add(tween)
    if (rafId === null) {
      lastStamp = performance.now()
      rafId = requestAnimationFrame(pumpTweens)
    }
  }
  return {
    kill() {
      liveTweens.delete(tween)
      if (!liveTweens.size && rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    },
  }
}

/* ============================ 进度时间轴 ============================ */

interface Segment {
  prop: string
  from: number
  to: number
  start: number
  end: number
  ease: Ease
}

export interface Timeline {
  fromTo(target: object, from: NumericProps, to: NumericProps, start: number, duration: number, ease?: string): void
  progress(p: number): void
  kill(): void
}

/**
 * 每个目标维护一段按 start 升序追加的片段序列：播放头落在哪段就用哪段插值，
 * 尚未开始的片段不参与（等价于 gsap 的 immediateRender: false），
 * 因此同一个 progress 永远反解出同一组代理值。
 */
export function timeline(): Timeline {
  const segments = new Map<object, Segment[]>()
  let end = 0
  let killed = false

  return {
    fromTo(target, from, toVars, start, duration, ease) {
      if (killed) return
      const list = segments.get(target) ?? []
      const stop = start + Math.max(0, duration)
      for (const prop of Object.keys(toVars)) {
        if (RESERVED.has(prop)) continue
        list.push({ prop, from: Number(from[prop]), to: Number(toVars[prop]), start, end: stop, ease: easeOf(ease) })
      }
      segments.set(target, list)
      end = Math.max(end, stop)
    },
    progress(p) {
      if (killed) return
      const time = clamp01(p) * end
      for (const [target, list] of segments) {
        const box = target as NumericProps
        for (const seg of list) {
          if (time < seg.start) continue
          const span = seg.end - seg.start
          const t = span <= 0 ? 1 : clamp01((time - seg.start) / span)
          box[seg.prop] = t >= 1 ? seg.to : t <= 0 ? seg.from : seg.from + (seg.to - seg.from) * seg.ease(t)
        }
      }
    },
    kill() {
      killed = true
      segments.clear()
    },
  }
}
