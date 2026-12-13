import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import { NavLink } from 'react-router-dom'
import { useLanguage } from '../language'
import { LanguageMenu } from './LanguageMenu'
import { mobileTabIcons } from './MobileTabBar'

const gameCollectionUrl = 'https://kiroto-slime.github.io/slimeScamCheck_Game1/'

const GROUPS = [
  { title: '日常查核', links: [
    ['/check', '防詐查核', mobileTabIcons['/check']],
    ['/history', '查核紀錄', mobileTabIcons['/history']],
  ] },
  { title: '參與研究', links: [
    ['/research', '研究測驗', 'M12 5v15M12 5C8 2 4 3 2 4v15c3-2 7-2 10 1 3-3 7-3 10-1V4c-3-1-7-2-10 1'],
    ['/products', '產品與需求', 'M21 11a8 8 0 0 1-8 8H4l-3 3 2-7a8 8 0 1 1 18-4M7 9h10M7 13h6'],
    ['/feedback', '意見回饋', 'M4 4h16v12H9l-5 4zM8 8h8M8 12h5'],
  ] },
  { title: '關於網站', links: [
    ['/chat', '對話', 'M21 11a9 9 0 0 1-9 9 10 10 0 0 1-4-.8L3 21l1.3-4.5A9 9 0 1 1 21 11zM8 9h8M8 13h5'],
    ['/privacy', '隱私與說明', 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3'],
    ['/game', '小遊戲', 'M7 7h10a5 5 0 0 1 5 5v5a3 3 0 0 1-5 2l-2-2H9l-2 2a3 3 0 0 1-5-2v-5a5 5 0 0 1 5-5zM7 10v6M4 13h6M16 11h.01M19 14h.01'],
    [gameCollectionUrl, '遊戲合集', 'M14 3h7v7M21 3l-10 10M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5'],
  ] },
] as const

export function Navigation({ mobile = false, open = false, omitMobileTabs = false, ballEnabled, onToggleBall }: {
  mobile?: boolean; open?: boolean; omitMobileTabs?: boolean; ballEnabled: boolean; onToggleBall: () => void
}) {
  const nav = useRef<HTMLElement>(null)
  const { t } = useLanguage()
  // 選單淡出時仍在畫面上，收起的當下就要停止接收鍵盤與觸控操作。
  useLayoutEffect(() => {
    if (mobile && nav.current) nav.current.inert = !open
  }, [mobile, open])

  const labels: Record<string, string> = {
    日常查核: t('日常查核'),
    參與研究: t('參與研究'),
    關於網站: t('關於網站'),
    防詐查核: t('防詐查核'),
    查核紀錄: t('查核紀錄'),
    研究測驗: t('研究測驗'),
    產品與需求: t('產品與需求'),
    意見回饋: t('意見回饋'),
    對話: t('對話'),
    隱私與說明: t('隱私與說明'),
    小遊戲: t('小遊戲'),
    遊戲合集: t('遊戲合集'),
  }
  const reset = () => nav.current?.querySelectorAll<HTMLElement>('.nav-item').forEach((item) => item.style.removeProperty('--nav-shift'))
  const followPointer = (event: PointerEvent<HTMLElement>) => {
    if (mobile || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return
    nav.current?.querySelectorAll<HTMLElement>('.nav-item').forEach((item) => {
      const rect = item.getBoundingClientRect()
      const influence = Math.max(0, 1 - Math.abs(event.clientY - rect.top - rect.height / 2) / 180)
      item.style.setProperty('--nav-shift', `${36 * influence * influence}px`)
    })
  }
  return (
    <nav ref={nav} id={mobile ? 'main-nav' : undefined} aria-label={t('主選單')}
      className={mobile ? `mobile-nav ${open ? 'is-open' : ''}` : 'desktop-nav'}
      onPointerMove={followPointer} onPointerLeave={reset}>
      {GROUPS.map((group) => {
        const links = group.links.filter(([to]) => !omitMobileTabs || !Object.hasOwn(mobileTabIcons, to))
        if (!links.length) return null
        return <div className="nav-group" key={group.title}>
          <p className="nav-heading">{labels[group.title]}</p>
          {links.map(([to, label, path]) => {
            const content = <>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
              <span>{labels[label]}</span>
            </>
            if (to === gameCollectionUrl) {
              return <a key={to} href={to} className="nav-item" target="_blank" rel="noopener noreferrer" title={t('在新分頁開啟')}>{content}</a>
            }
            return <NavLink key={to} to={to} className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`}>{content}</NavLink>
          })}
        </div>
      })}
      <LanguageMenu />
      <button className="chat-switch" role="switch" aria-checked={ballEnabled} onClick={onToggleBall}>
        {t('顯示客服小球')}<span aria-hidden="true" />
      </button>
    </nav>
  )
}
