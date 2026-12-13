import { useLayoutEffect, useRef } from 'react'

/** 只在首頁啟用。保留原有版面高度，不影響頁首按鈕與鍵盤跳轉。 */
export function useHomeReveal() {
  const home = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = home.current
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const fits = () => document.documentElement.scrollHeight <= window.innerHeight + 24
    if (!root || !motion || motion.matches || !window.IntersectionObserver ||
        window.scrollY > 0 || location.hash || fits()) return

    const visibleHeight = () => Math.min(window.innerHeight,
      document.querySelector('.mobile-tabs')?.getBoundingClientRect().top || window.innerHeight)
    const items = root.querySelectorAll<HTMLElement>('#parcel-example, #check-faq-title, .guide-pair details')
    const waiting = new Set<Element>()
    const heading = root.querySelector('#check-faq-title')
    // 標題和第一題一起出現，避免只留下標題。
    const inFirstView = (item: Element) =>
      (item === heading ? item.nextElementSibling ?? item : item).getBoundingClientRect().top <= visibleHeight() * .74
    for (const item of items) {
      if (!inFirstView(item)) waiting.add(item)
    }
    if (!waiting.size) return

    const controller = new AbortController()
    const options = { passive: true, signal: controller.signal }
    // 大螢幕先收起兩題、縮小字級或切換語言後，可能已經無法往下捲。
    const size = window.ResizeObserver ? new ResizeObserver(() => {
      if (fits()) showAll()
    }) : null
    size?.observe(root)
    // 讓卡片先進入底列上方的閱讀區，避免只露出一角時動畫就已播完。
    const inset = window.innerHeight - visibleHeight() + Math.min(72, visibleHeight() * .085)
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        // 快速捲過的段落直接顯示，回頭讀時也不重播。
        if (entry.isIntersecting || entry.boundingClientRect.bottom < 0) {
          reveal(entry.target, entry.boundingClientRect.top >= 0)
        }
      }
    }, { rootMargin: `0px 0px -${inset}px 0px` })
    function reveal(item: Element, animate = false) {
      if (!waiting.delete(item)) return
      observer.unobserve(item)
      item.removeAttribute('data-waiting')
      if (animate) item.setAttribute('data-arriving', '')
      if (!waiting.size && !root?.querySelector('[data-arriving]')) stop()
    }
    function stop() {
      controller.abort()
      size?.disconnect()
      observer.disconnect()
    }
    function finish(event: AnimationEvent) {
      if (event.animationName !== 'home-arrive' || !(event.target instanceof Element)) return
      event.target.removeAttribute('data-arriving')
      if (!waiting.size && !root?.querySelector('[data-arriving]')) stop()
    }
    function showAll() {
      stop()
      for (const item of items) {
        item.removeAttribute('data-waiting')
        item.removeAttribute('data-arriving')
      }
    }
    let started = false
    function start() {
      if (window.scrollY <= 0) return
      started = true
      window.removeEventListener('scroll', start)
      size?.disconnect()
      for (const item of waiting) observer.observe(item)
    }
    root.addEventListener('animationend', finish, options)
    root.addEventListener('animationcancel', finish, options)
    window.addEventListener('scroll', start, options)
    window.addEventListener('resize', () => {
      if (fits()) showAll()
      // 手機瀏覽器在捲動時收起工具列也會觸發 resize，此時交給觀察器處理。
      else if (!started && window.scrollY <= 0) {
        for (const item of waiting) if (inFirstView(item)) reveal(item)
      }
    }, options)
    window.addEventListener('pageshow', event => { if (event.persisted) showAll() }, options)
    window.addEventListener('hashchange', showAll, options)
    window.addEventListener('beforeprint', showAll, options)
    motion.addEventListener('change', showAll, options)
    root.addEventListener('focusin', event => {
      if (!(event.target instanceof Element)) return
      const item = event.target.closest('[data-waiting]')
      if (!item) return
      if (heading && item.parentElement?.contains(heading)) reveal(heading)
      reveal(item)
    }, options)
    for (const item of waiting) item.setAttribute('data-waiting', '')
    return showAll
  }, [])
  return home
}
