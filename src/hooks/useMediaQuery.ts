import { useEffect, useState } from 'react'

/**
 * ChemViz · 视口断点订阅
 * ------------------------------------------------------------
 * 断点本身是 CSS 的事，但有几处必须让 JS 参与才能做对：
 * 抽屉要真的不挂载（而不是靠 display:none 留着一份会抢滚动的事件源）、
 * OrbitControls 的手势映射要按触控/鼠标分别配置、画布的渲染分辨率要按设备缩放上限。
 * 这里的查询字符串与 Tailwind 的 lg（64rem = 1024px）对齐，改断点只改这一处。
 */

/** 与 lg:flex-row 同一条线：窄于此就没有三栏的位置 */
export const COMPACT_QUERY = '(max-width: 1023.98px)'
/** 手指为主的操作面（手机、平板；带触屏的笔记本仍按桌面处理，因为主输入是鼠标） */
export const COARSE_POINTER_QUERY = '(pointer: coarse)'

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const mql = window.matchMedia(query)
    // effect 里补一次：从挂载到订阅之间若已翻断点，change 不会再发事件
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches)
    setMatches(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [query])

  return matches
}

export const useIsCompact = () => useMediaQuery(COMPACT_QUERY)

export const useIsTouchPrimary = () => useMediaQuery(COARSE_POINTER_QUERY)
