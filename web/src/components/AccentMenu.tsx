import { useEffect, useRef, useState } from 'react'
import { ACCENTS, BACKGROUNDS, type Accent, type Background } from '../prefs'
import { useLanguage } from '../language'

function SelectedMark() {
  return (
    <svg className="accent-check" viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4 10 4 4 8-8" />
    </svg>
  )
}

/** 右上角配色選單：每個主題用一個左上淺、右下深的斜切小方塊表示；深淺色仍由旁邊的深淺按鈕切換 */
export function AccentMenu({ accent, choose, background, chooseBackground }: {
  accent: Accent
  choose: (value: Accent) => void
  background: Background
  chooseBackground: (value: Background) => void
}) {
  const { t } = useLanguage()
  const labels = {
    teal: t('青綠（預設）'),
    blue: t('海洋藍'),
    violet: t('紫羅蘭'),
    orange: t('暖陽橘'),
    pink: t('櫻花粉'),
    mono: t('黑白'),
  }
  const caption = t('配色主題')
  const styles = {
    waves: t('防偽波紋'),
    glass: t('霧光透鏡'),
    stars: t('查核星圖'),
    static: t('靜態背景'),
  }
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // 點選單外面或按 Esc 就關閉
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  return (
    <div className="accent-menu" ref={box}>
      <button className="header-button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        aria-label={t('配色主題：{0}', labels[accent])} title={caption}>
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5C21 6.6 17 3 12 3z" />
          <circle cx="7.5" cy="11" r="1" /><circle cx="10.5" cy="7.5" r="1" /><circle cx="15" cy="8" r="1" />
        </svg>
      </button>
      {open && (
        <div className="accent-popover" role="menu" aria-label={caption}>
          <div role="group" aria-label={caption} className="accent-group">
            <div className="accent-heading" aria-hidden="true">{caption}</div>
            {ACCENTS.map((a) => (
              <button type="button" key={a.id} role="menuitemradio" aria-checked={a.id === accent} className="accent-option"
                onClick={() => { choose(a.id); setOpen(false) }}>
                <span className="accent-swatch" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${a.swatch[0]} 50%, ${a.swatch[1]} 50%)` }} />
                <span>{labels[a.id]}</span>
                {a.id === accent && <SelectedMark />}
              </button>
            ))}
          </div>
          <div role="group" aria-label={t('背景樣式')} className="accent-group">
            <div className="accent-heading" aria-hidden="true">{t('背景樣式')}</div>
            {BACKGROUNDS.map(value => (
              <button key={value} type="button" role="menuitemradio" className="accent-option"
                aria-checked={value === background} onClick={() => { chooseBackground(value); setOpen(false) }}>
                <span className={`accent-swatch swatch-${value}`} aria-hidden="true" />
                <span>{styles[value]}</span>
                {value === background && <SelectedMark />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
