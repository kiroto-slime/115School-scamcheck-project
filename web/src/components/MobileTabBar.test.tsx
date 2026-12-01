import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
import { MobileTabBar } from './MobileTabBar'

function BrowserControls() {
  const location = useLocation()
  const navigate = useNavigate()
  return <><output>{location.pathname + location.search}</output><button onClick={() => navigate(-1)}>上一頁</button></>
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('orientation: portrait'), addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
  vi.stubGlobal('scrollTo', vi.fn())
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('沿用語言網址，點當前頁收起選單並保留查核草稿與網址，上一頁恢復選取', async () => {
  render(<MemoryRouter basename="/en" initialEntries={['/en/check/?demo=1']}><App /><BrowserControls /></MemoryRouter>)
  const bottom = within(screen.getByRole('navigation', { name: '底部導覽' }))
  const check = bottom.getByRole('link', { name: '查核' })
  expect(check).toHaveAttribute('aria-current', 'page')
  const text = screen.getByLabelText(/貼上可疑訊息/)
  await userEvent.type(text, '保留這段草稿')
  await userEvent.click(screen.getByRole('button', { name: '開啟選單' }))
  const menu = within(document.querySelector<HTMLElement>('#main-nav')!)
  expect(menu.queryByRole('link', { name: '查核紀錄' })).toBeNull()
  expect(menu.getByRole('link', { name: '研究測驗' })).toBeInTheDocument()
  await userEvent.click(check)
  expect(screen.getByRole('button', { name: '開啟選單' })).toHaveAttribute('aria-expanded', 'false')
  expect(text).toHaveValue('保留這段草稿')
  expect(screen.getByText('/check/?demo=1')).toBeInTheDocument()
  const history = bottom.getByRole('link', { name: '紀錄' })
  expect(history).toHaveAttribute('href', '/en/history')
  await userEvent.click(history)
  expect(history).toHaveAttribute('aria-current', 'page')
  await userEvent.click(screen.getByRole('button', { name: '上一頁' }))
  expect(check).toHaveAttribute('aria-current', 'page')
  expect(screen.getByLabelText(/貼上可疑訊息/)).toHaveValue('保留這段草稿')
})

it('跑酷直式使用共用底列，漢堡選單保留其他分頁', () => {
  render(<MemoryRouter initialEntries={['/game']}><App /></MemoryRouter>)
  const tabs = within(screen.getByRole('navigation', { name: '底部導覽' }))
  expect(tabs.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['/', '/check', '/history'])
  const menu = within(document.querySelector<HTMLElement>('#main-nav')!)
  expect(menu.queryByRole('link', { name: '查核紀錄' })).toBeNull()
  expect(menu.getByRole('link', { name: '意見回饋' })).toBeInTheDocument()
})

it('管理頁保留原有的全部漢堡入口', () => {
  render(<MemoryRouter initialEntries={['/admin/']}><App /></MemoryRouter>)
  expect(screen.queryByRole('navigation', { name: '底部導覽' })).toBeNull()
  expect(within(document.querySelector<HTMLElement>('#main-nav')!).getByRole('link', { name: '查核紀錄' })).toBeInTheDocument()
})

it('放大螢幕仍可用底列，鍵盤遮住內容時暫收，輸入框失焦後恢復', () => {
  vi.stubGlobal('innerHeight', 810)
  const viewport = Object.assign(new EventTarget(), { height: 540, scale: 1.5 })
  vi.stubGlobal('visualViewport', viewport)
  render(<MemoryRouter><textarea aria-label="文字" /><MobileTabBar pathname="/check" onSelect={() => {}} /></MemoryRouter>)
  const field = screen.getByRole('textbox')
  const nav = screen.getByRole('navigation', { name: '底部導覽' })
  act(() => field.focus())
  expect(nav).not.toHaveAttribute('data-mobile-tabs-paused')
  act(() => {
    viewport.height = (810 - 280) / viewport.scale
    viewport.dispatchEvent(new Event('resize'))
  })
  expect(nav).toHaveAttribute('data-mobile-tabs-paused')
  act(() => field.blur())
  expect(nav).not.toHaveAttribute('data-mobile-tabs-paused')
})
