import { expect, test } from '@playwright/test'

async function noHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
}

test('意見回饋完成後顯示謝頁，從同一個導覽入口可再填', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '一次測桌面與 375px 手機的選單')
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    const openFeedback = async () => {
      const menu = page.getByRole('button', { name: '開啟選單' })
      if (await menu.isVisible()) await menu.click()
      await page.getByRole('link', { name: '意見回饋', exact: true }).filter({ visible: true }).click()
    }
    await openFeedback()
    const feature = page.getByRole('combobox', { name: '你對網站哪個功能最感興趣？' })
    const rating = page.getByRole('combobox', { name: '如果滿分十分，你會想給網站打幾分？' })
    const submit = page.getByRole('button', { name: '送出意見回饋' })
    for (const select of [feature, rating]) {
      await expect(select).toHaveJSProperty('tagName', 'SELECT')
      await expect(select).toHaveJSProperty('required', true)
      await expect(select).toHaveValue('')
    }
    expect(await rating.evaluate((select: HTMLSelectElement) =>
      Array.from(select.options, option => option.value).filter(Boolean),
    )).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
    await submit.click()
    await expect(feature).toBeFocused()
    await feature.selectOption({ label: '防詐查核' })
    await submit.click()
    await expect(rating).toBeFocused()
    await rating.selectOption('8')
    const ideas = page.getByLabel('有什麼想法或是我們能為您改善的呢？')
    await ideas.fill('園'.repeat(501))
    await submit.click()
    await expect(page.getByRole('alert')).toContainText('1～500')
    await ideas.fill('本機合成測試，希望提供更多防詐範例。')
    const saved = page.waitForResponse(res => res.url().endsWith('/api/site-feedback') && res.request().method() === 'POST')
    await submit.click()
    const response = await saved
    expect(response.request().postDataJSON()).toMatchObject({ features: ['check'], rating: 8 })
    expect(response.ok()).toBe(true)
    expect(await response.json()).toMatchObject({ recorded: true })
    await expect(page.getByRole('heading', { name: '感謝填寫' })).toBeFocused()
    await expect(ideas).toHaveCount(0)
    await openFeedback()
    await expect(ideas).toHaveValue('')
    await expect(feature).toHaveValue('')
    await expect(rating).toHaveValue('')
    await noHorizontalOverflow(page)
  }
})

test('公開教學可直接閱讀，分享資訊隨頁面切換', async ({ page, request }, info) => {
  test.skip(info.project.name !== 'Desktop', '初始 HTML 和路由標籤只需驗證一次')
  const guide = await request.get('/guides/parcel-message')
  expect(await guide.text()).toContain('新臺幣 12 元重新配送費')
  const initialHome = await (await request.get('/')).text()
  expect(initialHome).toContain('application/ld+json')
  expect(initialHome).toContain('常見問題')

  await page.goto('/')
  const schema = page.locator('head script[type="application/ld+json"]')
  await expect(schema).toHaveCount(1)
  expect(JSON.parse(await schema.innerText())).toMatchObject({ '@type': 'WebApplication', isAccessibleForFree: true })
  const image = page.locator('meta[property="og:image"]')
  await expect(image).toHaveAttribute('content', /^https:\/\//)
  const preview = await request.get(new URL((await image.getAttribute('content'))!).pathname)
  expect(preview.status()).toBe(200)
  expect(preview.headers()['content-type']).toContain('image/jpeg')

  await page.getByRole('link', { name: '閱讀範例' }).click()
  await expect(schema).toHaveCount(0)
  await expect(image).toHaveCount(1)
  await page.getByRole('link', { name: '查核紀錄', exact: true }).filter({ visible: true }).click()
  await expect(image).toHaveCount(0)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
})

test('主要查核流程：輸入文字 → 結果頁', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '識詐數據庫', level: 1 })).toBeVisible()
  await noHorizontalOverflow(page)
  await page.getByRole('link', { name: '開始防詐查核' }).click()
  await page.getByLabel(/貼上可疑訊息/).fill('【物流通知】您的包裹地址錯誤，請於24小時內點擊 https://bit.ly/abc 更新資料並支付手續費。')
  // 不送 Cofacts：測試結果才不會受外部資料影響
  await page.locator('#service-settings > summary').click()
  await page.getByLabel(/送至 Cofacts/).uncheck()
  await page.getByRole('button', { name: '開始查核' }).click()
  const receipt = page.getByRole('dialog', { name: '已收到' })
  await expect(receipt.getByRole('link', { name: '查核下一則' })).toBeVisible()
  await receipt.getByRole('button', { name: '了解，我已明白' }).click()
  await expect(page.getByRole('heading', { name: '查核結果', exact: true })).toBeVisible()
  await expect(page.getByText('風險等級：高').first()).toBeVisible()
  // 結論卡與建議行動直接顯示；詳細結果要點「查看完整分析」才展開
  await expect(page.getByText('建議你這樣做')).toBeVisible()
  await expect(page.getByText(/未查詢（使用者選擇不送出/)).toBeHidden()
  await page.getByText('查看完整分析').click()
  await expect(page.getByText(/未查詢（使用者選擇不送出/)).toBeVisible()
  await noHorizontalOverflow(page)
  await page.getByRole('button', { name: '有幫助' }).click()
  await expect(page.getByText('感謝回饋！')).toBeVisible()
})

test('切換介面語言保留輸入與服務選擇', async ({ page }) => {
  await page.goto('/check')
  await page.locator('#text').fill('這是留在欄位的測試訊息')
  await page.locator('#service-settings > summary').click()
  const cofacts = page.getByRole('checkbox', { name: /Cofacts/ })
  await cofacts.uncheck()
  const menu = page.locator('.mobile-menu-toggle')
  if (await menu.isVisible()) await menu.click()
  const language = page.getByRole('combobox', { name: /Language/ })
  for (const lang of ['en', 'ja', 'ko']) {
    await language.selectOption(lang)
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await expect(page.locator('#text')).toHaveValue('這是留在欄位的測試訊息')
    await expect(cofacts).not.toBeChecked()
    await noHorizontalOverflow(page)
  }
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko')
})

test('研究測驗流程：同意 → 前測 → 輔助 → 後測', async ({ page }) => {
  await page.goto('/research')
  await page.getByLabel(/我自願將匿名作答資料/).check()
  await page.getByRole('button', { name: '同意並開始' }).click()
  for (const title of ['第一題', '第二題：先憑第一印象']) {
    await expect(page.getByRole('heading', { name: new RegExp(title) })).toBeVisible()
    await page.getByLabel('可能是詐騙').check()
    await page.getByLabel('主要判斷理由').selectOption('link')
    await page.getByRole('button', { name: '送出判斷' }).click()
  }
  await page.getByRole('button', { name: '我看完了，再判斷一次' }).click()
  await page.getByLabel('應該是正常訊息').check()
  await page.getByLabel('主要判斷理由').selectOption('system_hint')
  await page.getByRole('button', { name: '送出判斷' }).click()
  await expect(page.getByRole('heading', { name: /測驗完成/ })).toBeVisible()
  await noHorizontalOverflow(page)
})

test('分頁圖示與品牌盾牌同步切換配色，重載後沿用', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '六種配色共用同一個圖示來源')
  await page.goto('/')
  const icon = page.locator('link[rel="icon"]')
  const logo = page.locator('.brand-symbol img')
  const box = page.locator('.brand-symbol')
  await expect(logo).toBeVisible()
  const original = await icon.getAttribute('href')
  const files = new Set([original])
  const originalFill = await box.evaluate(el => getComputedStyle(el).backgroundImage)
  for (const name of ['海洋藍', '紫羅蘭', '暖陽橘', '黑白', '櫻花粉']) {
    await page.getByRole('button', { name: /^配色主題：/ }).click()
    await page.getByRole('menuitemradio', { name }).click()
    await expect(icon).not.toHaveAttribute('href', original!)
    const href = await icon.getAttribute('href')
    await expect(logo).toHaveAttribute('src', href!)
    expect(await logo.evaluate(async img => {
      await (img as HTMLImageElement).decode()
      return (img as HTMLImageElement).naturalWidth
    })).toBeGreaterThan(0)
    expect(await box.evaluate(el => getComputedStyle(el).backgroundImage)).not.toEqual(originalFill)
    files.add(href)
  }
  expect(files.size).toBe(6)
  const selected = await icon.getAttribute('href')
  await page.reload()
  await expect(icon).toHaveAttribute('href', selected!)
  await expect(logo).toHaveAttribute('src', selected!)
  await page.getByRole('button', { name: /^配色主題：/ }).click()
  await page.getByRole('menuitemradio', { name: /青綠/ }).click()
  await expect(icon).toHaveAttribute('href', original!)
  await expect(logo).toHaveAttribute('src', original!)
})

test('配色與背景在桌面左右並排，手機直列，各用一個勾顯示選擇', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '一次驗證桌面與窄螢幕')
  await page.goto('/')
  await page.getByRole('button', { name: /^配色主題：/ }).click()
  const menu = page.getByRole('menu', { name: '配色主題' })
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 })
    const left = (await menu.getByRole('group', { name: '配色主題' }).boundingBox())!
    const right = (await menu.getByRole('group', { name: '背景樣式' }).boundingBox())!
    if (width === 1280) {
      expect(right.x).toBeGreaterThan(left.x + left.width)
      expect(right.y).toBeCloseTo(left.y)
    } else {
      expect(right.y).toBeGreaterThan(left.y + left.height)
      expect(right.x).toBeCloseTo(left.x)
    }
    await expect(menu.getByRole('menuitemradio', { checked: true }).locator('svg')).toHaveCount(2)
    await expect(menu).not.toContainText('使用中')
    await noHorizontalOverflow(page)
  }
})

test('配色選單可獨立切換背景、重新載入後保留且不攔截操作', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const palette = page.getByRole('button', { name: /^配色主題：/ })
  const canvas = page.locator('canvas.site-background')
  await expect(canvas).toHaveAttribute('data-style', 'glass', { timeout: 3000 })
  await expect(canvas).toHaveCSS('pointer-events', 'none')
  await expect(canvas).toHaveAttribute('aria-hidden', 'true')
  for (const [name, style] of [['防偽波紋', 'waves'], ['查核星圖', 'stars']]) {
    await palette.click()
    await page.getByRole('menuitemradio', { name }).click()
    await expect(canvas).toHaveAttribute('data-style', style)
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
  await palette.click()
  await page.getByRole('menuitemradio', { name: '海洋藍' }).click()
  await page.reload()
  await expect(canvas).toHaveAttribute('data-style', 'stars')
  await expect(palette).toHaveAccessibleName(/海洋藍/)
  await palette.click()
  await expect(page.getByRole('menuitemradio', { name: /查核星圖/ })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('menuitemradio', { name: '靜態背景' }).click()
  await expect(canvas).toHaveCount(0)
  await page.getByRole('link', { name: '開始防詐查核' }).click()
  await expect(page).toHaveURL(/\/check$/)
  await expect(canvas).toHaveCount(0)
  await noHorizontalOverflow(page)
})

test('首頁動效只在首次滑入時顯示，兩題預設展開且可獨立收合', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 500 })
  await page.goto('/')
  const questions = page.locator('.guide-pair.qa details')
  const first = questions.first()
  await expect(page.locator('.guide-pair.qa details[open]')).toHaveCount(2)
  await expect(page.locator('.guide-pair.more details:not([open])')).toHaveCount(2)
  await expect(first).toHaveCSS('opacity', '0')
  await first.locator('summary').evaluate(el => el.scrollIntoView({ block: 'end' }))
  await expect(first).toHaveCSS('opacity', '1')
  await first.locator('summary').press('Enter')
  await expect(first).toHaveJSProperty('open', false)
  await expect(questions.last()).toHaveJSProperty('open', true)
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(first).not.toBeInViewport()
  await expect(first).toHaveCSS('opacity', '1')
  await noHorizontalOverflow(page)
})

test('手機首頁動效在瀏覽器工具列收起時仍會漸入，且保留起始延遲', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '固定窄螢幕尺寸模擬工具列收合')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 375, height: 750 })
  await page.goto('/')
  const first = page.locator('.guide-pair.qa details').first()
  await expect(first).toHaveAttribute('data-waiting', '')
  // 同一幀先捲動再改變可視高度，模擬手機瀏覽器收起底列。
  const sample = await first.evaluate(async el => {
    window.scrollTo(0, el.getBoundingClientRect().top - innerHeight * .4)
    window.dispatchEvent(new Event('resize'))
    for (let i = 0; i < 30 && el.hasAttribute('data-waiting'); i++) {
      await new Promise(requestAnimationFrame)
    }
    const animation = el.getAnimations().find(a => a instanceof CSSAnimation && a.animationName === 'home-arrive')
    if (!animation) return null
    animation.currentTime = 220
    return { delay: animation.effect!.getTiming().delay, opacity: Number(getComputedStyle(el).opacity) }
  })
  expect(sample).not.toBeNull()
  expect(sample!.delay).toBeGreaterThanOrEqual(70)
  expect(sample!.opacity).toBeGreaterThan(0)
  expect(sample!.opacity).toBeLessThan(.5)
  await expect(first).toHaveCSS('opacity', '1')
})

test('大螢幕還沒捲動就收起兩題，頁面縮短後仍能讀到下排卡片', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '需同時容納兩欄的寬螢幕')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 1480, height: 1190 })
  await page.goto('/')
  const last = page.locator('.guide-pair.more details').last()
  await expect(last).toHaveCSS('opacity', '0')
  for (const summary of await page.locator('.guide-pair.qa summary').all()) await summary.click()
  await expect(page.locator('.guide-pair.qa details[open]')).toHaveCount(0)
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await expect(last).toHaveCSS('opacity', '1')
})

test('查核頁動效不延遲顯示，可反向收合並尊重減少動態設定', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/check')
  const settings = page.locator('#service-settings')
  await expect(settings).toHaveCSS('opacity', '1')
  await expect(page.locator('#research-consent')).toHaveJSProperty('open', true)
  // 直接將展開動畫移到中途再反向點按，避免依賴瀏覽器的執行速度。
  const toggle = () => settings.evaluate(el => {
    const summary = el.querySelector('summary')!
    summary.click()
    const animation = el.getAnimations({ subtree: true }).find(a =>
      a.effect instanceof KeyframeEffect && a.effect.getKeyframes().some(frame => 'height' in frame))
    if (!animation) return false
    animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) / 2
    summary.click()
    return true
  })
  expect(await toggle()).toBe(true)
  await expect(settings).toHaveJSProperty('open', false)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await toggle()).toBe(false)
  await expect(settings).toHaveJSProperty('open', true)
  await expect(page.getByLabel(/送至 Cofacts/)).toBeVisible()
  await page.goto('/')
  await expect(page.locator('.guide-pair.qa details').first()).toHaveCSS('opacity', '1')
})

test('首頁輪播可手動切換，手機底列跟隨網址並保留查核草稿', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '同一情境依序核對桌面與 375px 手機')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const width of [1365, 375]) {
    await page.setViewportSize({ width, height: 812 })
    await page.goto('/')
    const hero = page.locator('.home-hero')
    const next = hero.getByRole('button', { name: '下一個情境' })
    for (const title of [/包裹地址有誤/, /開通收款/, /急用錢/]) {
      await expect(hero.locator('.home-lead')).toHaveText(title)
      await expect(hero.getByRole('link', { name: '開始防詐查核' })).toHaveAttribute('href', '/check')
      await next.focus()
      await page.keyboard.press('Enter')
    }
    await expect(hero.locator('.home-lead')).toHaveText(/包裹地址有誤/)
    await noHorizontalOverflow(page)
    const dock = page.getByRole('navigation', { name: '底部導覽' })
    if (width === 1365) {
      await expect(dock).toBeHidden()
      await expect(page.locator('.desktop-nav').getByRole('link', { name: '防詐查核' })).toBeVisible()
      continue
    }
    const selected = dock.locator('a[aria-current="page"]')
    await expect(selected).toHaveText('首頁')
    const links = dock.getByRole('link')
    await expect(links).toHaveText(['首頁', '查核', '紀錄'])
    const sizes = await links.evaluateAll(items => items.map(item => {
      const { width, height } = item.getBoundingClientRect()
      return { width, height }
    }))
    expect(sizes.every(item => Math.abs(item.width - sizes[0].width) <= 1 && item.height === sizes[0].height && item.height >= 44)).toBe(true)
    await links.nth(1).click()
    await expect(selected).toHaveText('查核')
    const draft = page.getByLabel(/貼上可疑訊息/)
    await draft.fill('本機導覽草稿')
    await draft.blur()
    await page.locator('.mobile-menu-toggle').click()
    await expect(page.locator('#main-nav a')).toHaveCount(7)
    await expect(page.locator('#main-nav').getByRole('link', { name: '意見回饋' })).toHaveAttribute('href', '/feedback')
    await expect(page.locator('#main-nav select option')).toHaveCount(8)
    await links.nth(1).click()
    await expect(page.locator('#main-nav')).toBeHidden()
    await expect(draft).toHaveValue('本機導覽草稿')
    await links.nth(2).click()
    await expect(selected).toHaveText('紀錄')
    await page.goBack()
    await expect(selected).toHaveText('查核')
    await expect(draft).toHaveValue('本機導覽草稿')
    await page.goto('/privacy')
    await expect(links).toHaveCount(3)
    await expect(selected).toHaveCount(0)
  }
})

test('手機底列會隨底部安全區調整，按鈕與浮動工具維持可用', async ({ page }, info) => {
  test.skip(info.project.name !== 'iPhone 13 (模擬)', '在行動 Chromium 模擬不同的系統底部安全區')
  await page.setViewportSize({ width: 440, height: 956 })
  await page.goto('/')
  const dock = page.getByRole('navigation', { name: '底部導覽' })
  await expect(dock).toBeVisible()
  const session = await page.context().newCDPSession(page)
  for (const [inset, gap] of [[0, 8], [34, 34], [4, 8]]) {
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: inset } })
    await expect(dock).toHaveCSS('bottom', `${gap}px`)
    const panel = (await dock.boundingBox())!
    const screenHeight = await page.evaluate(() => innerHeight)
    expect(screenHeight - panel.y - panel.height).toBeCloseTo(gap, 0)
    const links = dock.getByRole('link')
    await expect(links).toHaveCount(3)
    for (const link of await links.all()) {
      const box = (await link.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.y + box.height).toBeLessThanOrEqual(screenHeight - inset)
      await link.tap({ trial: true })
    }
    const tools = (await page.locator('.floating-tools').boundingBox())!
    expect(panel.y - tools.y - tools.height).toBeCloseTo(10, 0)
    await expect(page.locator('html')).toHaveCSS('scroll-padding-bottom', `${gap + panel.height + 8}px`)
  }
})

test('手機工具列收合後，底列按鈕下緣點一次就能切頁', async ({ page }, info) => {
  const iphone = info.project.name === 'iPhone 13 (模擬)'
  test.skip(!iphone && info.project.name !== 'Pixel 7 (模擬)', '比對兩種直向手機的底列定位')
  await page.goto('/')
  if (iphone) {
    // 桌面 Chromium 缺少 iOS 的平台能力；只指定避讓上限，視窗單位由瀏覽器計算。
    await page.evaluate(() => document.documentElement.style.setProperty('--mobile-tabs-toolbar-cap', '44px'))
  }
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } })
  const dock = page.getByRole('navigation', { name: '底部導覽' })
  for (const [difference, iphoneGap] of [[0, 34], [24, 58], [64, 78], [0, 34]]) {
    await session.send('Emulation.setSmallViewportHeightDifferenceOverride', { difference })
    await expect(dock).toHaveCSS('bottom', `${iphone ? iphoneGap : 34}px`)
    if (difference !== 64) continue

    // 用網頁元素模擬被瀏覽器占用的底緣，讓落進去的觸碰確實無法啟動連結。
    if (iphone) await page.addStyleTag({ content: 'body::after { content: ""; position: fixed; inset: auto 0 0; height: 78px; z-index: 9999; }' })
    const box = (await dock.getByRole('link', { name: '查核' }).boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 2)
    await expect(page).toHaveURL(/\/check$/)
    await page.goBack()
    await expect(page).toHaveURL(/\/$/)
  }
})

test('導覽選單可用觸控操作（不依賴 hover）', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const menu = page.getByRole('button', { name: '選單' })
  if (await menu.isVisible()) {
    const panel = page.locator('.mobile-nav')
    await menu.click()
    await expect(panel).toHaveCSS('transition-duration', /0\.3775s/)
    await expect(panel).toHaveCSS('opacity', '1')
    await panel.getByRole('link').first().focus()
    await page.keyboard.press('Escape')
    await expect(menu).toBeFocused()
    await expect(panel).toHaveJSProperty('inert', true)
    await expect(panel).toHaveCSS('transition-duration', /0\.275s/)
    await expect(panel).toBeHidden()
    await menu.click()
  }
  await expect(page.locator('nav[aria-label="主選單"] a[href="/admin"]')).toHaveCount(0)
  await page.locator('nav[aria-label="主選單"]:visible').getByRole('link', { name: '隱私與說明' }).click()
  await expect(page.getByRole('heading', { name: '隱私與研究說明', level: 1 })).toBeVisible()
  // 寬螢幕：左側導覽列中目前頁面的選項有框起來（手機選單點完會自動收起）
  if (!(await menu.isVisible())) await expect(page.locator('aside').getByRole('link', { name: '隱私與說明' })).toHaveAttribute('aria-current', 'page')
  await noHorizontalOverflow(page)
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: '管理員登入', exact: true })).toBeVisible()
  await noHorizontalOverflow(page)
})

test('遊戲合集從小遊戲下方開新分頁，原本的小遊戲仍可在本站開啟', async ({ page, context, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 375, height: 812 })
  const collectionUrl = 'https://kiroto-slime.github.io/slimeScamCheck_Game1/'
  await context.route(collectionUrl, route => route.fulfill({ contentType: 'text/html', body: '<title>遊戲合集</title>' }))
  await page.goto('/privacy')
  const menu = page.locator('.mobile-menu-toggle')
  if (isMobile) await menu.tap()
  const nav = page.getByRole('navigation', { name: '主選單', exact: true })
  await expect(nav.getByRole('link', { name: '小遊戲', exact: true })).toBeVisible()
  const links = await nav.getByRole('link').evaluateAll(items => items.map(link => link.getAttribute('href')))
  expect(links).toContain('/game')
  expect(links[links.indexOf('/game') + 1]).toBe(collectionUrl)
  const external = page.locator('nav:visible').getByRole('link', { name: /遊戲合集/ })
  await expect(external).toHaveAttribute('target', '_blank')
  const [opened] = await Promise.all([page.waitForEvent('popup'), isMobile ? external.tap() : external.click()])
  await expect(opened).toHaveURL(collectionUrl)
  expect(await opened.evaluate(() => window.opener === null)).toBe(true)
  await opened.close()
  await expect(page).toHaveURL(/\/privacy$/)

  if (isMobile && await menu.getAttribute('aria-expanded') === 'false') await menu.tap()
  await page.getByRole('combobox', { name: /Language/ }).selectOption('en')
  const translated = page.locator(`nav:visible a[href="${collectionUrl}"]`)
  await expect(translated).toHaveAccessibleName('Game collection')
  await expect(translated).toHaveAttribute('target', '_blank')
  await page.locator('nav:visible a[href="/game"]').click()
  await expect(page).toHaveURL(/\/game$/)
  await expect(page.locator('iframe[src*="block-parkour"]')).toBeVisible()
  await noHorizontalOverflow(page)
})

test('導覽列可常駐或自動隱藏，橫向遊戲取消左側占位', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'Desktop', '同一情境檢查桌面、375px與手機橫向')
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/privacy')
  const panel = page.locator('#sidebar-panel')
  const content = page.locator('.content-column')
  await expect(panel).toBeVisible()
  const pinnedX = (await content.boundingBox())!.x
  expect(pinnedX).toBeGreaterThan(200)
  await page.getByRole('button', { name: '將導覽列設為自動隱藏', exact: true }).click()
  await expect(panel).toBeHidden()
  expect((await content.boundingBox())!.x).toBeLessThan(2)
  await page.locator('.sidebar-edge').hover()
  await expect(panel).toBeVisible()
  expect((await content.boundingBox())!.x).toBeLessThan(2)
  await page.mouse.move(900, 500)
  await expect(panel).toBeHidden()
  const handle = page.getByRole('button', { name: '展開左側導覽列', exact: true })
  await handle.click()
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(handle).toBeFocused()
  await handle.press('Enter')
  await expect(panel.getByRole('link', { name: '防詐查核', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(panel.getByRole('link', { name: '查核紀錄', exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await page.getByRole('button', { name: '將導覽列設為常駐', exact: true }).click()
  expect((await content.boundingBox())!.x).toBeGreaterThan(200)
  await noHorizontalOverflow(page)

  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/game')
  const dock = page.getByRole('navigation', { name: '底部導覽' })
  await expect(dock).toBeHidden()
  await expect(panel).toBeHidden()
  expect((await content.boundingBox())!.x).toBeLessThan(2)
  await handle.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 1 })
  await handle.click()
  await expect(panel).toBeVisible()
  expect((await content.boundingBox())!.x).toBeLessThan(2)
  await page.getByRole('button', { name: '關閉左側導覽列', exact: true }).click({ position: { x: 600, y: 150 } })
  await expect(panel).toBeHidden()
  await noHorizontalOverflow(page)

  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.locator('.sidebar-toggle')).toBeHidden()
  await expect(handle).toBeHidden()
  await page.getByRole('button', { name: '開啟選單', exact: true }).click()
  const menu = page.locator('.mobile-nav')
  await expect(menu).toBeVisible()
  await expect(dock.getByRole('link')).toHaveText(['首頁', '查核', '紀錄'])
  await expect(menu.locator('a[href="/"],a[href="/check"],a[href="/history"]')).toHaveCount(0)
  await expect(menu.locator('select option')).toHaveCount(8)
  await expect(menu.getByRole('switch', { name: '顯示客服小球' })).toBeVisible()
  const gameMenuText = await menu.innerText()
  await dock.getByRole('link', { name: '紀錄' }).click()
  await expect(menu).toBeHidden()
  await expect(page).toHaveURL(/\/history$/)
  await page.getByRole('button', { name: '開啟選單', exact: true }).click()
  await expect(menu).toHaveText(gameMenuText, { useInnerText: true })
  await expect(panel).toBeHidden()
  await noHorizontalOverflow(page)

  const touchContext = await browser.newContext({ hasTouch: true, isMobile: true, locale: 'zh-TW', viewport: { width: 844, height: 390 } })
  try {
    const touchPage = await touchContext.newPage()
    await touchPage.goto(new URL('/game', page.url()).href)
    await expect(touchPage.locator('#sidebar-panel')).toBeHidden()
    await touchPage.getByRole('button', { name: '展開左側導覽列', exact: true }).tap()
    await expect(touchPage.locator('#sidebar-panel')).toBeVisible()
    expect((await touchPage.locator('.content-column').boundingBox())!.x).toBeLessThan(2)
    await touchPage.getByRole('button', { name: '關閉左側導覽列', exact: true }).tap({ position: { x: 600, y: 150 } })
    await expect(touchPage.locator('#sidebar-panel')).toBeHidden()
    await touchPage.setViewportSize({ width: 375, height: 812 })
    await expect(touchPage.getByRole('button', { name: '開啟選單', exact: true })).toBeVisible()
    const touchDock = touchPage.getByRole('navigation', { name: '底部導覽' })
    const tools = touchPage.getByRole('group', { name: '閱讀工具' })
    await expect(touchDock).toBeVisible()
    const toolBox = (await tools.boundingBox())!
    expect(toolBox.y + toolBox.height).toBeLessThan((await touchDock.boundingBox())!.y)
    const game = touchPage.frameLocator('iframe[title="小方塊跑酷遊戲"]')
    await game.locator('#ex-name').fill('直向測試')
    await game.locator('#ex-start').tap()
    await game.locator('#ex-canvas').tap({ trial: true })
    await game.locator('[data-control="jump"]').tap()
    await touchPage.setViewportSize({ width: 844, height: 390 })
    await expect(touchDock).toBeHidden()
    await expect(game.locator('#ex-canvas')).toBeVisible()
    await noHorizontalOverflow(touchPage)
  } finally { await touchContext.close() }
})

test('小方塊跑酷每百分讀後台題庫，作答與音效只存本機且手機可操作', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '同一情境會直接檢查桌面與375px版面')
  for (const [path, type] of [['css/style.css', 'text/css'], ['css/ex.css', 'text/css'], ['js/ex.js', 'javascript']]) {
    const response = await page.request.get(`/games/block-parkour/${path}`)
    expect(response.ok()).toBe(true)
    expect(response.headers()['content-type']).toContain(type)
  }
  const frameDocument = await page.request.get('/games/block-parkour/index.html')
  if (frameDocument.headers()['content-security-policy']) {
    expect(frameDocument.headers()['content-security-policy']).toContain("frame-ancestors 'self'")
    expect(frameDocument.headers()['x-frame-options']).toBe('SAMEORIGIN')
    const checkDocument = await page.request.get('/check')
    expect(checkDocument.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(checkDocument.headers()['x-frame-options']).toBe('DENY')
  }
  let reads = 0
  await page.route('**/api/game/question', async route => {
    expect(route.request().method()).toBe('GET'); reads++
    await route.fulfill({ json: { id: 'practice-test', question: '教學範例：驗證碼應如何處理？', options: ['交給陌生人', '不提供並查證'], correct_index: 1, explanation: '驗證碼應保密。' } })
  })
  await page.goto('/game')
  await expect(page.getByRole('heading', { name: '小方塊跑酷', exact: true })).toBeVisible()
  const brand = (await page.locator('.brand').boundingBox())!
  const toggle = (await page.locator('.sidebar-toggle').boundingBox())!
  expect(Math.abs(brand.y + brand.height / 2 - toggle.y - toggle.height / 2)).toBeLessThan(2)
  const game = page.frameLocator('iframe[title="小方塊跑酷遊戲"]')
  const bar = (await game.locator('.topbar').boundingBox())!
  const sound = (await game.locator('#sound-btn').boundingBox())!
  const rank = (await game.locator('#rank-btn').boundingBox())!
  expect(sound.width).toBe(rank.width)
  expect(sound.height).toBe(rank.height)
  expect(sound.height).toBeGreaterThanOrEqual(44)
  expect(sound.y).toBe(rank.y)
  expect(sound.y - bar.y).toBeGreaterThanOrEqual(6)
  expect(bar.y + bar.height - sound.y - sound.height).toBeGreaterThanOrEqual(6)
  await game.getByRole('button', { name: '關閉音效', exact: true }).click()
  await expect(game.getByRole('button', { name: '開啟音效', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await game.locator('#ex-name').fill('測試玩家')
  await game.locator('#ex-start').click()
  await expect(game.locator('#ex-canvas')).toBeVisible()
  const frame = page.frames().find((f) => f.url().includes('/games/block-parkour/'))!
  expect(await frame.evaluate("localStorage.getItem('scamcheck-block-parkour-sound')")).toBe('off')
  expect(await frame.evaluate('Sfx.enabled')).toBe(false)
  await game.getByRole('button', { name: '開啟音效', exact: true }).click()
  expect(await frame.evaluate('Sfx.enabled')).toBe(true)
  const milestone = await frame.evaluate('Run.bonus = 100; Run.step(); ({level: Run.level, next: Run.nextLevel, paused: Run.paused})')
  expect(milestone).toEqual({ level: 2, next: 200, paused: 'quiz' })
  await expect(game.locator('#ex-quiz')).toBeVisible()
  await game.getByRole('button', { name: '不提供並查證', exact: true }).click()
  await expect(game.locator('#quiz-feedback')).toContainText('答對了')
  await expect(game.locator('#quiz-feedback')).toContainText('能量已補滿')
  expect(await frame.evaluate("JSON.parse(localStorage.getItem('scamcheck-block-parkour-practice')).at(-1).correct")).toBe(true)
  expect(await frame.evaluate('({life: Run.life, energy: Run.energy})')).toEqual({ life: 5, energy: 1 })
  await game.locator('#quiz-continue').click()
  // 往右前進才消耗能量；能量用完改成慢慢扣生命
  const drained = await frame.evaluate('Run.energy = 0.01; Run.drain(32 + 400); ({energy: Run.energy, life: Run.life})') as { energy: number; life: number }
  expect(drained.energy).toBe(0)
  expect(drained.life).toBeCloseTo(4.5, 5)
  // 出題時腳下是虛空：繼續後移到右邊地面
  await frame.evaluate(`Run.life = 5; Run.gen(Run.genX + 20000);
    const grounds = Run.plats.filter(pl => pl.ground);
    const gap = grounds.find((pl, i) => i > 0 && pl.x > Run.p.x + 400 && pl.x - (grounds[i - 1].x + grounds[i - 1].w) >= 60);
    Object.assign(Run.p, { x: gap.x - 50, y: 300, vx: 0, vy: 0 })`)
  const cleared = await frame.evaluate('Run.bonus = 1000; Run.step(); ({cleared: Run.hasCleared, running: Run.running, paused: Run.paused})')
  expect(cleared).toEqual({ cleared: true, running: true, paused: 'quiz' })
  await game.getByRole('button', { name: '交給陌生人', exact: true }).click()
  await expect(game.locator('#quiz-feedback')).toContainText('正確答案')
  await expect(game.locator('#quiz-feedback')).toContainText('生命 -0.1 格')
  expect(await frame.evaluate('Run.life')).toBeCloseTo(4.9, 5)
  await game.locator('#quiz-continue').click()
  const placed = await frame.evaluate('({paused: Run.paused, onGround: Run.p.onGround, overGround: Run.plats.some(pl => pl.ground && pl.x <= Run.p.x && pl.x + pl.w >= Run.p.x + Run.p.w && pl.y === Run.p.y + Run.p.h)})')
  expect(placed).toEqual({ paused: false, onGround: true, overGround: true })
  expect(await frame.evaluate('Run.answerQuiz(false); Run.answerQuiz(false); Run.life')).toBeCloseTo(4.9 - 0.11 - 0.121, 5)
  expect(reads).toBe(2)
  await noHorizontalOverflow(page)
  await page.setViewportSize({ width: 375, height: 900 })
  await noHorizontalOverflow(page)
  await expect(game.locator('[data-control="left"]')).toBeVisible()
  await expect(game.locator('[data-control="right"]')).toBeVisible()
  await expect(game.locator('[data-control="jump"]')).toBeVisible()
  const mobileCanvas = (await game.locator('#ex-canvas').boundingBox())!
  const mobileControls = []
  for (const selector of ['[data-control="left"]', '[data-control="right"]', '[data-control="jump"]', '#pause-btn', '#rank-btn', '#sound-btn']) {
    const box = (await game.locator(selector).boundingBox())!
    if (selector.startsWith('[data-control')) {
      expect(box.width).toBeGreaterThanOrEqual(48)
      expect(box.height).toBeGreaterThanOrEqual(48)
      expect(box.width).toBeLessThanOrEqual(mobileCanvas.width * .2)
      const bottomGap = mobileCanvas.y + mobileCanvas.height - box.y - box.height
      expect(bottomGap).toBeGreaterThanOrEqual(10)
      expect(bottomGap).toBeLessThanOrEqual(Math.max(14, mobileCanvas.height * .05))
    }
    mobileControls.push(box)
  }
  for (let i = 0; i < mobileControls.length; i++) for (let j = i + 1; j < mobileControls.length; j++) {
    const a = mobileControls[i], b = mobileControls[j]
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
  }
  if (await game.locator('#resume-btn').isVisible()) await game.locator('#resume-btn').click()
  await game.locator('[data-control="right"]').dispatchEvent('pointerdown', { pointerId: 10, pointerType: 'touch' })
  await game.locator('[data-control="jump"]').dispatchEvent('pointerdown', { pointerId: 11, pointerType: 'touch' })
  expect(await frame.evaluate('({right: Keys.right, jump: Keys.jump})')).toEqual({ right: true, jump: true })
  await game.locator('[data-control="right"]').dispatchEvent('pointercancel', { pointerId: 10 })
  await game.locator('[data-control="jump"]').dispatchEvent('pointercancel', { pointerId: 11 })
  expect(await frame.evaluate('({right: Keys.right, jump: Keys.jump})')).toEqual({ right: false, jump: false })
  expect(await frame.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(1)
  await expect(game.locator('#ex-quiz')).toBeHidden()
  // 獨立遊戲在手機橫向時也要放大，控制鍵需在畫面內。
  await page.goto('/games/block-parkour/index.html')
  await page.setViewportSize({ width: 844, height: 390 })
  await page.locator('#ex-name').fill('橫向測試')
  await page.locator('#ex-start').click()
  const canvas = await page.locator('#ex-canvas').boundingBox()
  expect(canvas!.width).toBeGreaterThan(844 * 0.80)
  const controls = []
  for (const selector of ['[data-control="left"]', '[data-control="right"]', '[data-control="jump"]', '#pause-btn']) {
    const box = (await page.locator(selector).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(canvas!.x)
    expect(box.y).toBeGreaterThanOrEqual(canvas!.y)
    expect(box.x + box.width).toBeLessThanOrEqual(canvas!.x + canvas!.width + 1)
    expect(box.y + box.height).toBeLessThanOrEqual(canvas!.y + canvas!.height + 1)
    expect(box.width).toBeGreaterThanOrEqual(48)
    expect(box.height).toBeGreaterThanOrEqual(48)
    if (selector.startsWith('[data-control')) {
      expect(box.width).toBeGreaterThanOrEqual(72)
      expect(box.height).toBeGreaterThanOrEqual(72)
      const bottomGap = canvas!.y + canvas!.height - box.y - box.height
      expect(bottomGap).toBeGreaterThanOrEqual(10)
      expect(bottomGap).toBeLessThanOrEqual(Math.max(14, canvas!.height * .05))
    }
    controls.push(box)
  }
  const leftControl = (await page.locator('[data-control="left"]').boundingBox())!
  const jumpControl = (await page.locator('[data-control="jump"]').boundingBox())!
  expect(leftControl.x - canvas!.x).toBeGreaterThanOrEqual(10)
  expect(leftControl.x - canvas!.x).toBeLessThanOrEqual(canvas!.width * .04)
  expect(canvas!.x + canvas!.width - jumpControl.x - jumpControl.width).toBeGreaterThanOrEqual(10)
  expect(canvas!.x + canvas!.width - jumpControl.x - jumpControl.width).toBeLessThanOrEqual(canvas!.width * .04)
  for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
    const a = controls[i], b = controls[j]
    expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
  }
  await noHorizontalOverflow(page)
  await page.evaluate('Run.finish(false, "wrongEnd")')
  await page.locator('#ex-result #rank-btn').click()
  await expect(page.locator('#ex-board-modal')).toBeVisible()
  await page.locator('#board-close').click()
  await page.locator('#r-new').click()
  await expect(page.locator('.topbar #rank-btn')).toBeVisible()
  await expect(page.locator('.topbar #sound-btn')).toBeVisible()
  await expect(page.locator('#pause-btn')).toBeHidden()
})

test('閱讀工具不重疊、頂端固定且平順回到真正頂端', async ({ page }) => {
  await page.goto('/privacy')
  const font = page.getByRole('button', { name: /文字大小/ })
  const top = page.getByRole('button', { name: '回到頁面頂端' })
  await expect(top).toBeHidden()
  const original = await font.boundingBox()
  await page.keyboard.press('Control+End')
  await expect(top).toBeVisible()
  await expect.poll(async () => {
    const upper = await font.boundingBox()
    const lower = await top.boundingBox()
    return lower!.y - upper!.y - upper!.height
  }).toBeCloseTo(10, 0)
  expect((await top.boundingBox())!.y).toBeCloseTo(original!.y, 0)
  expect(await page.locator('header').evaluate((el) => el.getBoundingClientRect().top)).toBe(0)
  await top.click()
  await expect(top).toBeHidden()
  expect(await page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(1)
  await noHorizontalOverflow(page)
})

test('375px 與桌面：深淺色及大字下各分頁均可閱讀', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '固定寬度的全站版面巡檢只需執行一次')
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/check')
    // 用最大的「大」檢查版面（小 → 中 → 大）
    await page.getByRole('button', { name: /文字大小：小/ }).click()
    await page.getByRole('button', { name: /文字大小：中/ }).click()
    for (const dark of [false, true]) {
      const currentlyDark = await page.locator('html').evaluate((el) => el.classList.contains('dark'))
      if (currentlyDark !== dark) await page.getByRole('button', { name: /切換成.*色模式/ }).click()
      for (const path of ['/', '/check', '/history', '/research', '/products', '/privacy', '/chat', '/admin']) {
        await page.goto(path)
        await expect(page.locator('h1')).toBeVisible()
        if (path === '/check') {
          await page.locator('#service-settings > summary').click()
          // 研究同意區預設展開，沒展開才點開
          if (!(await page.locator('#research-consent').evaluate((el) => (el as HTMLDetailsElement).open))) await page.locator('#research-consent > summary').click()
        }
        await noHorizontalOverflow(page)
      }
    }
    await page.getByRole('button', { name: /文字大小：大/ }).click() // 回到「小」
  }
})

test('桌面與大字模式能完整顯示目前的 AI 模型選項', async ({ page }, info) => {
  test.skip(info.project.name !== 'Desktop', '此情境檢查桌面模型選單寬度')
  await page.route('**/api/health', async (route) => {
    const response = await route.fetch()
    const health = await response.json()
    health.modes.ai = 'gemini'
    health.modes.ai_model = 'Gemini 3.8 Flash'
    health.modes.ai_models = [{ id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', remaining: 8, daily: 20, media: true, minute_left: 5, cooldown_seconds: 0 }]
    await route.fulfill({ response, json: health })
  })
  await page.goto('/check')
  await page.locator('#service-settings > summary').click()
  const model = page.getByLabel('選擇 AI 模型', { exact: true })
  await expect(model).toContainText('自動（Gemini 3.8 Flash，估剩 8 次）')
  for (const large of [false, true]) {
    if (large) {
      await page.getByRole('button', { name: /文字大小：小/ }).click()
      await page.getByRole('button', { name: /文字大小：中/ }).click()
    }
    for (const width of [1280, 1024, 768]) {
      await page.setViewportSize({ width, height: 900 })
      const fits = await model.evaluate((element) => {
        const select = element as HTMLSelectElement
        const context = document.createElement('canvas').getContext('2d')!
        context.font = getComputedStyle(select).font
        // 預留左右內距與原生下拉箭頭，文字本身必須完整容納。
        return context.measureText(select.selectedOptions[0].text).width + 40 <= select.clientWidth
      })
      expect(fits, `視窗 ${width}px，大字模式 ${large}`).toBe(true)
      await noHorizontalOverflow(page)
    }
  }
})

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

test('圖片上傳：瀏覽器縮圖後送出，沒有 AI 時改用補充文字', async ({ page }) => {
  await page.goto('/check')
  await page.getByRole('tab', { name: '圖片截圖' }).click()
  await page.locator('#file').setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG })
  await page.getByRole('button', { name: '開始查核' }).click()
  await expect(page.getByText(/請在「補充文字」輸入圖片中的文字/)).toBeVisible()
  await page.getByLabel(/補充文字/).fill('請立即匯款到指定帳戶，逾期將停權')
  await page.getByRole('button', { name: '開始查核' }).click()
  await expect(page.getByRole('heading', { name: '查核結果', exact: true })).toBeVisible()
  await expect(page.getByText('要求付款或匯款').first()).toBeVisible()
})

test('還沒輸入時「開始查核」會躲開，不跑出畫面；輸入後回到原位', async ({ page }) => {
  await page.goto('/check')
  const btn = page.getByRole('button', { name: '開始查核' })
  await btn.scrollIntoViewIfNeeded()
  const before = (await btn.boundingBox())!
  await btn.click()
  await expect(page.getByText('先貼上要查核的訊息喔！')).toBeVisible()
  await expect(btn).toHaveAttribute('data-moved', 'true')
  await expect.poll(async () => { const b = (await btn.boundingBox())!; return Math.abs(b.x - before.x) + Math.abs(b.y - before.y) }).toBeGreaterThan(5)
  const after = (await btn.boundingBox())!
  const width = page.viewportSize()!.width
  expect(after.x).toBeGreaterThanOrEqual(0)
  expect(after.x + after.width).toBeLessThanOrEqual(width)
  await noHorizontalOverflow(page)
  await page.getByLabel(/貼上可疑訊息/).fill('請立即匯款')
  await expect(btn).not.toHaveAttribute('data-moved', 'true')
})
test('站內問答依入口回覆，手機可切換小球，問題只在當頁顯示', async ({ page, isMobile }) => {
  await page.goto('/chat')
  await expect(page.getByRole('heading', { name: '對話', exact: true })).toBeVisible()
  const orb = page.getByRole('button', { name: '客服問答', exact: true })
  if (!isMobile) {
    const initial = (await orb.boundingBox())!
    await page.mouse.move(initial.x + 24, initial.y + 24)
    await page.mouse.down()
    await page.mouse.move(4, 4, { steps: 8 })
    await page.mouse.up()
    const dragged = (await orb.boundingBox())!
    const sidebar = (await page.locator('#sidebar-panel').boundingBox())!
    const header = (await page.locator('.topbar').boundingBox())!
    expect(dragged.x).toBeLessThan(initial.x)
    expect(dragged.x).toBeGreaterThanOrEqual(sidebar.x + sidebar.width)
    expect(dragged.y).toBeGreaterThanOrEqual(header.y + header.height)
    await expect(page.getByRole('dialog', { name: '客服問答' })).toHaveCount(0)
  }
  if (isMobile) {
    await expect(orb).toBeHidden()
    const menu = page.getByRole('button', { name: '開啟選單' })
    if (await menu.isVisible()) await menu.click()
    await page.getByRole('switch', { name: '顯示客服小球' }).click()
    const close = page.getByRole('button', { name: '關閉選單' })
    if (await close.isVisible()) await close.click()
    const start = (await orb.boundingBox())!
    const x = start.x + start.width / 2
    const y = start.y + start.height / 2
    const scrollBefore = await page.evaluate(() => window.scrollY)
    const touch = await page.context().newCDPSession(page)
    try {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 60, y: y - 90 }] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await touch.detach()
    }
    await expect.poll(async () => (await orb.boundingBox())!.x).toBeCloseTo(start.x - 60, 0)
    expect((await orb.boundingBox())!.y).toBeCloseTo(start.y - 90, 0)
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore)
    await expect(orb).toHaveAttribute('aria-expanded', 'false')
  }
  const reading = (await page.locator('.reading-toggle').boundingBox())!
  const ball = (await orb.boundingBox())!
  expect(ball.width).toBeGreaterThanOrEqual(reading.width * 1.5)
  expect(ball.height).toBe(ball.width)
  expect(ball.x + ball.width).toBeLessThan(reading.x)
  if (isMobile) await orb.tap()
  else await orb.click()
  const panel = page.getByRole('dialog', { name: '客服問答' })
  await panel.getByRole('button', { name: '這個網站怎麼用？' }).click()
  await expect(panel.getByRole('log')).toContainText('結果會列出')
  await panel.getByRole('textbox').fill('who are you')
  await panel.getByRole('textbox').press('Enter')
  await expect(panel.getByRole('log')).toContainText('防詐小知識：')
  await panel.getByRole('button', { name: '關閉客服問答' }).click()
  const input = page.getByRole('textbox', { name: '輸入訊息' })
  const marker = '這個網站怎麼用？測試字串742'
  const requests: string[] = []
  page.on('request', request => requests.push(request.url() + (request.postData() ?? '')))
  await input.fill(marker)
  await input.press('Enter')
  const replies = page.locator('.chat-answer')
  await expect(replies.last()).toContainText('防詐小知識：')
  for (const message of ['888', '你是啥', 'who are you']) {
    await input.fill(message)
    await input.press('Enter')
  }
  await expect(replies).toHaveCount(4)
  const tips = await replies.allTextContents()
  expect(tips.every(tip => tip.includes('防詐小知識：'))).toBe(true)
  expect(new Set(tips).size).toBe(4)
  await input.fill('<b>這是一段純文字</b>')
  await input.press('Enter')
  await expect(page.getByRole('log')).toContainText('<b>這是一段純文字</b>')
  await expect(page.getByRole('log').locator('b')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('log')).not.toContainText(marker)
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(marker)
  expect(requests.join('')).not.toContain(marker)
  expect(requests.join('')).not.toContain(encodeURIComponent(marker))
  await expect(orb).toBeVisible()
})
