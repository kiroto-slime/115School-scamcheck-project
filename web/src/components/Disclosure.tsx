import { useEffect, useRef, type ComponentPropsWithoutRef, type MouseEvent, type ReactElement, type ReactNode } from 'react'

type Props = Omit<ComponentPropsWithoutRef<'details'>, 'children' | 'onClick'> & {
  children: [ReactElement, ...ReactNode[]]
}

/** 保留原生 summary 的鍵盤和焦點操作，只對其下方的內容做高度過渡。 */
export function Disclosure({ children: [summary, ...content], ...props }: Props) {
  const body = useRef<HTMLDivElement>(null)
  const running = useRef<Animation | null>(null)
  useEffect(() => () => running.current?.cancel(), [])

  function toggle(event: MouseEvent<HTMLDetailsElement>) {
    const card = event.currentTarget
    const fold = body.current!
    // 內層的「這些服務會收到什麼」有自己的收合狀態。
    if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element) ||
        event.target.closest('summary')?.parentElement !== card || !fold.animate) return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (motion.matches) return
    event.preventDefault()

    // 收起期間維持 open 以便繪製內容，再次按下就從當前高度反向。
    const opening = !card.open || card.hasAttribute('data-closing')
    const from = card.open ? fold.getBoundingClientRect().height : 0
    const opacity = card.open ? Number(getComputedStyle(fold).opacity) : 0
    running.current?.cancel()
    card.open = true
    card.toggleAttribute('data-closing', !opening)
    fold.inert = !opening
    const height = fold.getBoundingClientRect().height
    const to = opening ? height : 0
    const fraction = Math.abs(to - from) / Math.max(1, height)
    function settle() {
      card.open = opening
      card.removeAttribute('data-closing')
      fold.inert = false
      running.current = null
    }
    if (fraction < .008) return settle()
    const animation = fold.animate([
      { height: from + 'px', opacity, overflow: 'clip' },
      { height: to + 'px', opacity: opening ? 1 : 0, overflow: 'clip' },
    ], {
      duration: (opening ? 506 : 368) * Math.max(.34, Math.sqrt(fraction)),
      easing: opening ? 'cubic-bezier(.22,.72,.22,1)' : 'cubic-bezier(.35,0,.24,1)',
      fill: 'both',
    })
    running.current = animation
    const finish = () => {
      if (running.current !== animation) return
      settle()
      animation.cancel()
    }
    motion.addEventListener('change', finish)
    animation.onfinish = finish
    animation.oncancel = () => motion.removeEventListener('change', finish)
  }

  return <details {...props} onClick={toggle}>
    {summary}
    <div className="fold flow-root" ref={body}>{content}</div>
  </details>
}
