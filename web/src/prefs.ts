/** 使用者偏好：深淺色、大字模式。存在瀏覽器（無法存取時就用預設，不影響使用） */
import { useEffect, useState } from 'react'
import shield from '../public/favicon.svg?raw'

export type Theme = 'light' | 'dark'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* 無痕模式等情況存不了，沒關係 */
  }
}

const systemTheme = (): Theme => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

export function applyTheme(t: Theme) {
  document.documentElement.classList.toggle('dark', t === 'dark')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#020617' : '#0f766e')
}

/** 文字大小三段：小（預設）→ 中 → 大。Tailwind 的大小都用 rem，改根字級就能整頁一起縮放 */
export type TextSize = 'small' | 'medium' | 'large'
export const TEXT_SIZES: TextSize[] = ['small', 'medium', 'large']
export const TEXT_SIZE_LABEL: Record<TextSize, string> = { small: '小', medium: '中', large: '大' }
const ROOT_SIZE: Record<TextSize, string> = { small: '', medium: '118.75%', large: '137.5%' }

export function applyTextSize(size: TextSize) {
  document.documentElement.style.fontSize = ROOT_SIZE[size]
}

/** 讀取設定；舊版只有「大字模式」開或關，開著的對應到「中」 */
function readTextSize(): TextSize {
  const v = read('textSize')
  if (v === 'small' || v === 'medium' || v === 'large') return v
  return read('largeText') === '1' ? 'medium' : 'small'
}

/** 配色主題：青綠是預設（index.css 原樣），其他由 scripts/gen-accents.mjs 產生；深淺色仍由深淺按鈕切換 */
export type Accent = 'teal' | 'blue' | 'violet' | 'orange' | 'pink' | 'mono'
/** 名稱與選單方塊的兩個顏色（左上淺、右下深） */
export const ACCENTS: { id: Accent; label: string; swatch: [string, string] }[] = [
  { id: 'teal', label: '青綠（預設）', swatch: ['#99f6e4', '#0f766e'] },
  { id: 'blue', label: '海洋藍', swatch: ['#bfdbfe', '#1d4ed8'] },
  { id: 'violet', label: '紫羅蘭', swatch: ['#ddd6fe', '#6d28d9'] },
  { id: 'orange', label: '暖陽橘', swatch: ['#fed7aa', '#c2410c'] },
  { id: 'pink', label: '櫻花粉', swatch: ['#fbcfe8', '#be185d'] },
  { id: 'mono', label: '黑白', swatch: ['#fff', '#000'] },
]
const readAccent = (): Accent => {
  const v = read('accent')
  return ACCENTS.some((a) => a.id === v) ? (v as Accent) : 'teal'
}

// 分頁和頁首共用原始盾牌。只取內建色票，不把瀏覽器儲存的字串寫進 SVG。
function brandColor(accent: Accent) {
  return (ACCENTS.find(item => item.id === accent) ?? ACCENTS[0]).swatch[1]
}
export function brandIcon(accent: Accent) {
  if (accent === 'teal') return '/favicon.svg'
  const svg = shield.replace(brandColor('teal'), brandColor(accent))
  return 'data:image/svg+xml,' + encodeURIComponent(svg)
}
export function applyAccent(a: Accent) {
  if (a === 'teal') delete document.documentElement.dataset.accent
  else document.documentElement.dataset.accent = a
  document.documentElement.style.setProperty('--brand-ink', brandColor(a))
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  const href = brandIcon(a)
  if (icon && icon.getAttribute('href') !== href) icon.href = href
}
export function useAccent() {
  const [accent, setAccent] = useState<Accent>(readAccent)
  useEffect(() => applyAccent(accent), [accent])
  const choose = (a: Accent) => { write('accent', a); setAccent(a) }
  return { accent, choose }
}

export const BACKGROUNDS = ['waves', 'glass', 'stars', 'static'] as const
export type Background = typeof BACKGROUNDS[number]

export function useBackground() {
  const [background, setBackground] = useState<Background>(() => {
    const saved = read('backgroundStyle')
    return BACKGROUNDS.find(value => value === saved) ?? 'glass'
  })
  const chooseBackground = (value: Background) => {
    write('backgroundStyle', value)
    setBackground(value)
  }
  return { background, chooseBackground }
}

/** 在畫面出現前先套用，避免閃一下 */
export function initPrefs() {
  applyTheme((read('theme') as Theme | null) ?? systemTheme())
  applyTextSize(readTextSize())
  applyAccent(readAccent())
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => ((read('theme') as Theme | null) ?? systemTheme()))
  useEffect(() => applyTheme(theme), [theme])
  const toggle = () => setTheme((t) => {
    const next = t === 'dark' ? 'light' : 'dark'
    write('theme', next)
    return next
  })
  return { theme, toggle }
}

export function useTextSize() {
  const [size, setSize] = useState<TextSize>(readTextSize)
  useEffect(() => applyTextSize(size), [size])
  /** 小 → 中 → 大 → 小 */
  const next = () => setSize((cur) => {
    const n = TEXT_SIZES[(TEXT_SIZES.indexOf(cur) + 1) % TEXT_SIZES.length]
    write('textSize', n)
    return n
  })
  return { size, next }
}
