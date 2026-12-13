import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { AccentMenu } from './AccentMenu'
import { useAccent, useBackground } from '../prefs'

function Palette() {
  const appearance = useBackground()
  const palette = useAccent()
  return <AccentMenu {...palette} {...appearance} />
}

afterEach(() => { cleanup(); localStorage.clear(); delete document.documentElement.dataset.accent })

describe('配色主題選單', () => {
  it('預設青綠；選其他配色會套用並記住，選回青綠恢復原樣', async () => {
    render(<Palette />)
    const btn = screen.getByRole('button', { name: /配色主題：青綠（預設）/ })
    expect(document.documentElement.dataset.accent).toBeUndefined()
    await userEvent.click(btn)
    expect(screen.getByRole('menuitemradio', { name: '黑白' })).toBeVisible()
    await userEvent.click(screen.getByRole('menuitemradio', { name: /海洋藍/ }))
    expect(document.documentElement.dataset.accent).toBe('blue')
    expect(localStorage.getItem('accent')).toBe('blue')
    expect(screen.queryByRole('menu')).toBeNull() // 選完自動關閉
    await userEvent.click(screen.getByRole('button', { name: /配色主題：海洋藍/ }))
    await userEvent.click(screen.getByRole('menuitemradio', { name: /青綠/ }))
    expect(document.documentElement.dataset.accent).toBeUndefined()
  })

  it('按 Esc 關閉選單', async () => {
    render(<Palette />)
    await userEvent.click(screen.getByRole('button', { name: /配色主題/ }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('未知背景回到霧光透鏡，換背景保留所選配色', async () => {
    localStorage.setItem('backgroundStyle', 'old')
    localStorage.setItem('accent', 'pink')
    render(<Palette />)
    await userEvent.click(screen.getByRole('button', { name: /配色主題/ }))
    expect(screen.getByRole('menuitemradio', { name: /霧光透鏡/ })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(screen.getByRole('menuitemradio', { name: '防偽波紋' }))
    expect(localStorage.getItem('backgroundStyle')).toBe('waves')
    expect(localStorage.getItem('accent')).toBe('pink')
  })
})
