import { useEffect, useRef } from 'react'
import { createScene, type Scene } from './backgroundMotion'
import './site-background.css'

export function SiteBackground({ variant, still }: { variant: Scene; still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !window.CanvasRenderingContext2D) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const scene = createScene(ctx, variant)
    const motion = window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)')
    const pointer = { x: 0, y: 0, strength: 0 }
    let until = 0, seconds = 0, last = 0, frame = 0, interval = 0
    const enabled = () => !document.hidden && !still && !motion.matches

    function tick(time: number) {
      frame = 0
      if (!enabled()) return
      if (time - last >= interval) {
        const dt = Math.min((time - last) / 1000, .08)
        last = time
        seconds += dt
        const target = time < until ? 1 : 0
        pointer.strength += (target - pointer.strength) * (1 - Math.exp(-dt * (target ? 14 : 5)))
        scene.paint(seconds, pointer, dt)
      }
      frame = requestAnimationFrame(tick)
    }
    const refresh = () => {
      cancelAnimationFrame(frame)
      frame = 0
      if (document.hidden) return
      const w = canvas.clientWidth, h = canvas.clientHeight
      if (!w || !h) return
      // 限制高解析度裝置的畫布大小。切換配色時沿用既有畫布。
      const scale = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(2400000 / (w * h)))
      const width = Math.round(w * scale), height = Math.round(h * scale)
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      scene.configure(w, h)
      interval = w < 768 ? 40 : 32
      pointer.strength = until = 0
      scene.paint(seconds, pointer, 0)
      last = performance.now()
      if (enabled()) frame = requestAnimationFrame(tick)
    }

    function approach(event: PointerEvent) {
      if (!enabled() || !event.isPrimary) return
      // 手機只回應落指，捲動中不追蹤手指，也不攔截任何點按。
      if (event.type === 'pointermove' && event.pointerType !== 'mouse') return
      pointer.x = event.clientX
      pointer.y = event.clientY
      until = event.pointerType === 'mouse' ? Infinity : performance.now() + 420
    }
    const release = () => { until = 0 }
    const listeners = new AbortController()
    const options = { passive: true, signal: listeners.signal }
    window.addEventListener('pointermove', approach, options)
    window.addEventListener('pointerdown', approach, options)
    document.documentElement.addEventListener('pointerleave', event => {
      if (event.pointerType === 'mouse') release()
    }, options)
    window.addEventListener('blur', release, options)
    window.addEventListener('resize', refresh, options)
    document.addEventListener('visibilitychange', refresh, options)
    motion.addEventListener('change', refresh, options)
    const theme = new MutationObserver(refresh)
    theme.observe(document.documentElement, { attributeFilter: ['class', 'data-accent'] })
    refresh()
    return () => {
      cancelAnimationFrame(frame)
      theme.disconnect()
      listeners.abort()
    }
  }, [variant, still])
  return <canvas className="site-background" data-style={variant} ref={ref} aria-hidden="true" />
}
