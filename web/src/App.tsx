import { useEffect, useRef, useState } from 'react'
import { Link, Route, Routes, useLocation } from 'react-router-dom'
import { FloatingTools } from './components/FloatingTools'
import { AccentMenu } from './components/AccentMenu'
import { SiteBackground } from './components/SiteBackground'
import { Navigation } from './components/Navigation'
import { MobileTabBar } from './components/MobileTabBar'
import { ChatPanel } from './components/ChatPanel'
import { SupportBall } from './components/SupportBall'
import Home from './pages/Home'
import ParcelGuide from './pages/ParcelGuide'
import Check from './pages/Check'
import Result from './pages/Result'
import Research from './pages/Research'
import Privacy from './pages/Privacy'
import Products from './pages/Products'
import SiteFeedback from './pages/SiteFeedback'
import Admin from './pages/Admin'
import History from './pages/History'
import Game from './pages/Game'
import { brandIcon, useAccent, useBackground, useTheme } from './prefs'
import { useLanguage } from './language'
import { LanguageMenu } from './components/LanguageMenu'
import { pageHead, SOURCE_URL } from './pageMetadata'

function Icon({ d, className = 'h-6 w-6' }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

const SUN = 'M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8'
const MOON = 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5'

function ThemeButton() {
  const { t } = useLanguage()
  const { theme, toggle } = useTheme()
  const dark = theme === 'dark'
  return (
    <button className="header-button" onClick={toggle}
      aria-label={dark ? t('切換成淺色模式') : t('切換成深色模式')}
      title={dark ? t('淺色模式') : t('深色模式')}>
      <Icon d={dark ? SUN : MOON} />
    </button>
  )
}

export default function App() {
  return <Site />
}

const portraitNav = '(max-width: 767px) and (orientation: portrait)'
const landscapeNav = '(max-width: 1180px) and (max-height: 600px) and (orientation: landscape)'

function navigationLayout() {
  if (window.matchMedia(portraitNav).matches) return 'portrait'
  return window.matchMedia(landscapeNav).matches ? 'landscape' : 'standard'
}

function Site() {
  const { lang, t } = useLanguage()
  const appearance = useBackground()
  const palette = useAccent()
  const [open, setOpen] = useState(false)
  const [ballEnabled, setBallEnabled] = useState(() => {
    try { return localStorage.getItem('mobileSupportBall') === 'on' } catch { return false }
  })
  const toggleBall = () => {
    setBallEnabled(!ballEnabled)
    try { localStorage.setItem('mobileSupportBall', ballEnabled ? 'off' : 'on') } catch { /* 此次使用仍可切換。 */ }
  }
  const [pinnedChoice, setPinnedChoice] = useState<boolean | null>(null)
  const [layout, setLayout] = useState(navigationLayout)
  const [peek, setPeek] = useState(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout>>()
  const edgeHandle = useRef<HTMLButtonElement>(null)
  const sidebar = useRef<HTMLElement>(null)
  const returnFocus = useRef(false)
  const keyboardOpen = useRef(false)
  const [focusRequest, setFocusRequest] = useState(0)
  const header = useRef<HTMLElement>(null)
  const mobileMenuButton = useRef<HTMLButtonElement>(null)
  const loc = useLocation()
  const currentPage = loc.pathname.replace(/\/+$/, '').toLowerCase() || '/'
  const feedbackVisit = currentPage === '/feedback' ? loc.key : null
  const hasMobileTabs = layout === 'portrait' && currentPage !== '/admin'
  useEffect(() => {
    const fragment = document.createDocumentFragment()
    for (const { tag, attrs, text } of pageHead(loc.pathname, t, lang)) {
      const element = document.createElement(tag)
      element.setAttribute('data-page-head', '')
      for (const [name, value] of Object.entries(attrs ?? {})) element.setAttribute(name, value)
      if (text) element.textContent = text
      fragment.append(element)
    }
    document.head.querySelectorAll('[data-page-head]').forEach(element => element.remove())
    document.head.append(fragment)
  }, [loc.pathname, t, lang])
  const pinned = layout === 'portrait' || (pinnedChoice ?? !(layout === 'landscape' && loc.pathname === '/game'))
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }
  const reveal = () => { cancelClose(); setPeek(true) }
  const closePeek = (restoreFocus = false) => {
    cancelClose()
    returnFocus.current = restoreFocus || !!sidebar.current?.contains(document.activeElement)
    setPeek(false)
  }
  const scheduleClose = () => {
    cancelClose()
    closeTimer.current = setTimeout(() => closePeek(), 250)
  }
  useEffect(() => {
    const queries = [portraitNav, landscapeNav].map(query => window.matchMedia(query))
    const update = () => { setLayout(navigationLayout()); setOpen(false); setPeek(false) }
    for (const query of queries) query.addEventListener('change', update)
    return () => {
      for (const query of queries) query.removeEventListener('change', update)
      cancelClose()
    }
  }, [])
  useEffect(() => {
    if (!peek) {
      if (returnFocus.current) { edgeHandle.current?.focus(); returnFocus.current = false }
      return
    }
    const focusFrame = keyboardOpen.current
      ? requestAnimationFrame(() => sidebar.current?.querySelector<HTMLAnchorElement>('a')?.focus())
      : undefined
    keyboardOpen.current = false
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePeek(true)
    }
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('keydown', escape)
      if (focusFrame !== undefined) cancelAnimationFrame(focusFrame)
    }
  }, [peek, focusRequest])
  useEffect(() => {
    setOpen(false)
    closePeek()
    window.scrollTo(0, 0)
  }, [loc.pathname, feedbackVisit])

  useEffect(() => {
    if (!open) return
    const closeMenu = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      mobileMenuButton.current?.focus()
    }
    window.addEventListener('keydown', closeMenu)
    return () => window.removeEventListener('keydown', closeMenu)
  }, [open])

  useEffect(() => {
    const measure = () => document.documentElement.style.setProperty('--topbar-height', `${header.current?.offsetHeight ?? 64}px`)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    if (header.current) observer.observe(header.current)
    return () => observer.disconnect()
  }, [])

  return (
    <div className={`app-shell ${pinned ? 'nav-pinned' : 'nav-auto'} ${peek ? 'nav-peek' : ''}${hasMobileTabs ? ' has-mobile-tabs' : ''}`}>
      {appearance.background !== 'static' && <SiteBackground variant={appearance.background} still={currentPage === '/game'} />}
      <header ref={header} className="topbar">
        <div className="topbar-content">
          <div className="brand-controls">
            <Link to="/" className="brand">
            <span className="brand-symbol"><img src={brandIcon(palette.accent)} alt="" /></span>
            {t('識詐數據庫')}
            </Link>
            <button className="header-button sidebar-toggle" aria-controls="sidebar-panel" aria-pressed={!pinned}
            aria-label={pinned ? t('將導覽列設為自動隱藏') : t('將導覽列設為常駐')}
            title={pinned ? t('自動隱藏導覽列') : t('常駐導覽列')}
            onClick={() => { setPinnedChoice(!pinned); setOpen(false); closePeek() }}>
            <Icon d={pinned ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
            </button>
          </div>
          <div className="flex items-center gap-1">
            <AccentMenu {...palette} {...appearance} />
            <ThemeButton />
            <button
              ref={mobileMenuButton}
              className="header-button mobile-menu-toggle"
              aria-expanded={open}
              aria-controls="main-nav"
              aria-label={open ? t('關閉選單') : t('開啟選單')}
              onClick={() => setOpen((v) => !v)}
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h16" />
                <path d="M4 12h16" />
                <path d="M4 17h16" />
              </svg>
            </button>
          </div>
        </div>
        {/* 手機：漢堡選單展開 */}
        <Navigation mobile open={pinned && open} omitMobileTabs={hasMobileTabs} ballEnabled={ballEnabled} onToggleBall={toggleBall} />
      </header>

      <div className="flex flex-1">
        {/* 電腦：左側導覽列 */}
        {!pinned && <>
          {peek && <button className="sidebar-backdrop" aria-label={t('關閉左側導覽列')} tabIndex={-1}
            onClick={() => closePeek(true)} />}
          <div className="sidebar-edge" aria-hidden="true"
            onPointerEnter={(event) => { if (event.pointerType === 'mouse') reveal() }}
            onPointerLeave={(event) => { if (event.pointerType === 'mouse') scheduleClose() }} />
          <button ref={edgeHandle} className="sidebar-handle" aria-controls="sidebar-panel" aria-expanded={peek}
            aria-label={t('展開左側導覽列')} onClick={(event) => {
              keyboardOpen.current = event.detail === 0
              if (keyboardOpen.current) setFocusRequest((value) => value + 1)
              reveal()
            }}>
            <Icon d="M9 5l7 7-7 7" />
          </button>
        </>}
        <aside ref={sidebar} id="sidebar-panel" className="sidebar" aria-hidden={!pinned && !peek}
          onPointerEnter={cancelClose}
          onPointerLeave={(event) => { if (!pinned && event.pointerType === 'mouse') scheduleClose() }}
          onBlur={(event) => { if (!pinned && !event.currentTarget.contains(event.relatedTarget as Node | null)) closePeek() }}>
          <Navigation ballEnabled={ballEnabled} onToggleBall={toggleBall} />
        </aside>

        <div className="content-column flex min-w-0 flex-1 flex-col">
          <main className="main-content space-y-5">
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/guides/parcel-message" element={<ParcelGuide />} />
              <Route path="/check" element={<Check />} />
              <Route path="/result/:id" element={<Result key={loc.pathname} />} />
              <Route path="/history" element={<History />} />
              <Route path="/research" element={<Research />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/products" element={<Products />} />
              <Route path="/feedback" element={<SiteFeedback key={loc.key} />} />
              <Route path="/game" element={<Game />} />
              <Route path="/chat" element={<ChatPanel scope="prevention" />} />
              <Route path="/admin" element={<section lang="zh-Hant">{lang !== 'zh-Hant' && <p className="text-sm" lang={lang}>{t('管理後台使用繁體中文。')}</p>}<Admin /></section>} />
              <Route path="*" element={<div className="card">{t('找不到頁面。')}<Link to="/">{t('回首頁')}</Link></div>} />
            </Routes>
          </main>
          <footer className="site-footer text-xs">
            <p>{t('識詐數據庫 v0.2（三重商工資料處理科專題研究原型）。分析結果僅供參考，不是司法認定或正式詐騙判決。')}</p>
            <p className="mt-1">
              {t('遇到可疑狀況請撥打 165 反詐騙諮詢專線。')} · <Link to="/privacy">{t('隱私政策')}</Link> ·{' '}
              <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{t('原始碼（AGPL-3.0）')}</a>
            </p>
          </footer>
        </div>
      </div>
      <FloatingTools pathname={loc.pathname} />
      <LanguageMenu desktop />
      {hasMobileTabs && <MobileTabBar pathname={currentPage} onSelect={() => setOpen(false)} />}
      <SupportBall key={loc.pathname} mobileEnabled={ballEnabled} hasMobileTabs={hasMobileTabs} />
    </div>
  )
}
