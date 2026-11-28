import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type TouchEvent } from 'react'

const motionPreference = '(prefers-reduced-motion: reduce)'

export function useHomeCarousel(count: number) {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(() => !window.matchMedia?.(motionPreference).matches)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const touch = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const motion = window.matchMedia?.(motionPreference)
    const change = () => { if (motion?.matches) setPlaying(false) }
    motion?.addEventListener('change', change)
    return () => motion?.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    if (!playing || hovered || focused) return
    let timer: number | undefined
    const schedule = () => {
      window.clearInterval(timer)
      if (!document.hidden) {
        timer = window.setInterval(() => setIndex(i => (i + 1) % count), 7000)
      }
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [count, playing, hovered, focused])

  function select(next: number) {
    setPlaying(false)
    setIndex((next + count) % count)
  }
  function togglePlayback() {
    if (!playing) {
      // 明確按下播放時，即使指標或焦點仍停在播放鍵也能開始。
      setHovered(false)
      setFocused(false)
    }
    setPlaying(!playing)
  }
  function onControlKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    select(index + (event.key === 'ArrowRight' ? 1 : -1))
  }
  function onTouchStart(event: TouchEvent<HTMLElement>) {
    const point = event.touches[0]
    touch.current = event.touches.length === 1 && !(event.target as Element).closest('button,a')
      ? { x: point.clientX, y: point.clientY } : null
  }
  function onTouchEnd(event: TouchEvent<HTMLElement>) {
    const start = touch.current
    touch.current = null
    if (!start || !event.changedTouches.length) return
    const point = event.changedTouches[0]
    const dx = point.clientX - start.x
    if (Math.abs(dx) > 45 && Math.abs(point.clientY - start.y) < 30) {
      select(index + (dx < 0 ? 1 : -1))
    }
  }
  return {
    index, playing, select, togglePlayback, onControlKey,
    interaction: {
      onPointerEnter: (event: PointerEvent<HTMLElement>) => { if (event.pointerType === 'mouse') setHovered(true) },
      onPointerLeave: () => setHovered(false),
      onFocus: () => setFocused(true),
      onBlur: (event: FocusEvent<HTMLElement>) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false) },
      onTouchStart, onTouchEnd, onTouchCancel: () => { touch.current = null },
    },
  }
}
