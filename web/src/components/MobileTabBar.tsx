import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../language'
import './mobile-tabs.css'

export const mobileTabIcons = {
  '/': 'M3 10.5 12 3l9 7.5M5 9v11h5v-6h4v6h5V9',
  '/check': 'M21 21l-5-5M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15',
  '/history': 'M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
} as const

export function MobileTabBar({ pathname, onSelect }: { pathname: string; onSelect: () => void }) {
  const { t } = useLanguage()
  const bar = useRef<HTMLElement>(null)
  const [keyboard, setKeyboard] = useState(false)

  // 字級或翻譯換行時，以實際高度預留捲動空間。
  useLayoutEffect(() => {
    const element = bar.current!
    const rootStyle = document.documentElement.style
    const measure = () => {
      if (element.offsetHeight) rootStyle.setProperty('--mobile-tabs-height', `${element.offsetHeight}px`)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    return () => { observer?.disconnect(); rootStyle.removeProperty('--mobile-tabs-height') }
  }, [])

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const measure = () => {
      const editing = document.activeElement?.matches('textarea, input:not([type=checkbox]):not([type=radio]), [contenteditable=true]')
      // 將可視高度換回布局視窗的尺度，避免把單純放大誤判成鍵盤。
      const obscuredHeight = window.innerHeight - viewport.height * viewport.scale
      setKeyboard(!!editing && obscuredHeight > 100)
    }
    const stopEditing = () => setKeyboard(false)
    measure()
    viewport.addEventListener('resize', measure)
    document.addEventListener('focusin', measure)
    document.addEventListener('focusout', stopEditing)
    return () => {
      viewport.removeEventListener('resize', measure)
      document.removeEventListener('focusin', measure)
      document.removeEventListener('focusout', stopEditing)
    }
  }, [])

  const tabs = [['/', t('首頁')], ['/check', t('查核')], ['/history', t('紀錄')]] as const
  return <nav ref={bar} className="mobile-tabs" aria-label={t('底部導覽')} data-mobile-tabs-paused={keyboard || undefined}>
    {tabs.map(([to, label]) => <Link key={to} to={to} aria-current={pathname === to ? 'page' : undefined}
      onClick={event => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
        // 點選當前頁只收起選單，保留查詢參數、表單內容與瀏覽紀錄。
        if (pathname === to) event.preventDefault()
        onSelect()
      }}>
      <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d={mobileTabIcons[to]} />
      </svg>
      <span>{label}</span>
    </Link>)}
  </nav>
}
