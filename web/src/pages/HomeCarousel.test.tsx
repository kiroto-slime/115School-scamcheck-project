import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Home from './Home'

vi.mock('../components/ui', () => ({ useHealth: () => ({ health: null }) }))

const next = () => screen.getByRole('button', { name: '下一個情境' })
const selected = () => screen.getByRole('button', { current: true }).getAttribute('aria-label')
const advance = (ms = 7000) => act(() => { vi.advanceTimersByTime(ms) })
function mount(reduced = false) {
  const motion = Object.assign(new EventTarget(), { matches: reduced })
  vi.stubGlobal('matchMedia', () => motion)
  return render(<MemoryRouter><Home /></MemoryRouter>)
}
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

it('每七秒換張，閱讀、分頁隱藏及離開首頁時停止計時', () => {
  const { unmount } = mount()
  expect(selected()).toContain('包裹')
  advance(6999)
  expect(selected()).toContain('包裹')
  advance(1)
  expect(selected()).toContain('網拍')
  act(() => next().focus())
  advance()
  expect(selected()).toContain('網拍')
  act(() => next().blur())
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  try {
    fireEvent(document, new Event('visibilitychange'))
    advance()
    expect(selected()).toContain('網拍')
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    advance()
    expect(selected()).toContain('朋友')
  } finally { hidden.mockRestore() }
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('減少動態時由訪客開始播放，手動切換後停在所選情境', () => {
  mount(true)
  advance()
  expect(selected()).toContain('包裹')
  fireEvent.click(screen.getByRole('button', { name: '繼續輪播' }))
  advance()
  expect(selected()).toContain('網拍')
  fireEvent.keyDown(next(), { key: 'ArrowRight' })
  expect(selected()).toContain('朋友')
  advance()
  expect(selected()).toContain('朋友')
  fireEvent.click(screen.getByRole('button', { name: /情境 1/ }))
  expect(selected()).toContain('包裹')
})

it('上下滑保留閱讀位置，左右滑才手動換張', () => {
  mount()
  const hero = next().closest('section')!
  const swipe = (x: number, y: number) => {
    fireEvent.touchStart(hero, { touches: [{ clientX: 160, clientY: 100 }] })
    fireEvent.touchEnd(hero, { changedTouches: [{ clientX: x, clientY: y }] })
  }
  swipe(152, 15)
  expect(selected()).toContain('包裹')
  swipe(65, 94)
  expect(selected()).toContain('網拍')
  advance()
  expect(selected()).toContain('網拍')
})
