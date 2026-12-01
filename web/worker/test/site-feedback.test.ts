import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { purgeExpired } from '../analysis'
import { clearDemo } from '../demo'
import { DEFAULT_SETTINGS, saveSettings } from '../settings'
import { ADMIN_PASSWORD, adminHeaders, call, count } from './helpers'

const path = '/api/site-feedback'
const future = '2099-12-31'
const answers = () => ({
  submission_id: crypto.randomUUID(), features: ['check'], rating: 8,
  suggestion: '=回饋 example@example.invalid https://example.org/a?private=1#token',
  consent_version: DEFAULT_SETTINGS.consent_version,
  research_mode: 'simulation', content_retention_until: future,
})
const open = () => saveSettings(env.DB, { content_retention_until: future })

describe('匿名網站意見回饋', () => {
  it('同一筆重送只存一次，寫入前遮蔽個資，回應不含身分或建議內容', async () => {
    await open()
    const body = answers()
    const sent = await Promise.all([call(path, { body }), call(path, { body })])
    for (const reply of sent) {
      expect(reply.status).toBe(200)
      expect(reply.json).toEqual({ recorded: true })
    }
    expect(await count('site_feedback')).toBe(1)
    expect(await env.DB.prepare('SELECT feature, rating, suggestion, is_demo, consent_version FROM site_feedback').first()).toEqual({
      feature: 'check', rating: 8, is_demo: 1, suggestion: '=回饋 [Email] https://example.org/a', consent_version: body.consent_version,
    })
    expect((await call(path, { body: { ...body, rating: 2 } })).status).toBe(409)
    expect(await count('research_participants')).toBe(0)
    expect(await count('consent_records')).toBe(0)
    expect(await count('audit_logs')).toBe(0)
  })

  it('只接受單選、整數評分、UUID、版本與最多 500 個碼點的非空建議', async () => {
    await open()
    expect((await call(path, { body: { ...answers(), suggestion: '🌱'.repeat(500) } })).status).toBe(200)
    for (const invalid of [
      { features: [] }, { features: ['games', 'other'] }, { features: ['secret'] },
      { rating: 1.5 }, { rating: 0 }, { rating: 11 }, { consent_version: undefined }, { research_mode: undefined },
      { content_retention_until: undefined },
      { submission_id: 'device' }, { suggestion: '  ' }, { suggestion: '🌱'.repeat(501) },
      { research_id: 'R012345678901' }, { is_demo: 0 },
    ]) {
      expect((await call(path, { body: { ...answers(), ...invalid } })).status).toBe(422)
    }
    expect(await count('site_feedback')).toBe(1)
  })

  it('不同意目前版本、研究關閉及保存期已過，均不收件', async () => {
    await open()
    expect((await call(path, { body: { ...answers(), consent_version: '舊版' } })).status).toBe(409)
    await saveSettings(env.DB, { research_collection_enabled: false })
    expect((await call(path, { body: answers() })).status).toBe(403)
    await saveSettings(env.DB, { research_collection_enabled: true, content_retention_until: '2000-01-01' })
    expect((await call(path, { body: answers() })).status).toBe(410)
    expect(await count('site_feedback')).toBe(0)
  })

  it('獨立工作表依資料集分流，備份省略送件識別碼，清 DEMO 保留正式', async () => {
    await open()
    const demo = answers()
    expect((await call(path, { body: demo })).status).toBe(200)
    await saveSettings(env.DB, { research_mode: 'formal' })
    expect((await call(path, { body: { ...answers(), research_mode: 'formal', features: ['games'], rating: 10 } })).status).toBe(200)
    const headers = await adminHeaders()
    for (const [dataset, label] of [['demo', '防詐查核'], ['formal', '小遊戲']]) {
      const exported = await call('/api/admin/export-data?dataset=' + dataset, { headers })
      const sheet = exported.json.sheets.find((s: { name: string }) => s.name === '網站意見回饋')
      expect(sheet.rows).toHaveLength(1)
      expect(sheet.rows[0]).toContain(label)
      expect(sheet.rows[0]).toContain('=回饋 [Email] https://example.org/a')
      expect(sheet.dateColumns).not.toContain(sheet.rows[0].indexOf('=回饋 [Email] https://example.org/a'))
      expect(JSON.stringify(sheet)).not.toContain(demo.submission_id)
    }
    const backup = await call('/api/admin/backup.json', { body: { password: ADMIN_PASSWORD }, headers })
    expect(backup.json.tables.site_feedback).toHaveLength(2)
    expect(backup.json.tables.site_feedback[0]).not.toHaveProperty('submission_id')
    expect((await clearDemo(env.DB)).site_feedback).toBe(1)
    expect(await count('site_feedback', 'is_demo = 0')).toBe(1)
    expect(await count('feedback_records')).toBe(0)
  })

  it('畫面顯示的模式或保存期限已改變須重新確認，舊 DEMO 送件編號不會算作正式送件', async () => {
    await open()
    const body = answers()
    expect((await call(path, { body })).status).toBe(200)
    await saveSettings(env.DB, { research_mode: 'formal', content_retention_until: '2098-12-31' })
    const current = { research_mode: 'formal', content_retention_until: '2098-12-31' }
    for (const changed of [{}, { research_mode: current.research_mode }, { content_retention_until: current.content_retention_until }]) {
      expect((await call(path, { body: { ...answers(), ...changed } })).status).toBe(409)
    }
    expect((await call(path, { body: { ...body, ...current } })).status).toBe(409)
    expect(await count('site_feedback', 'is_demo = 0')).toBe(0)
    expect((await call(path, { body: { ...answers(), ...current } })).status).toBe(200)
    expect(await count('site_feedback', 'is_demo = 0')).toBe(1)
  })

  it('原來的保存上限不因延長設定而延長，縮短期限後即時從報表與備份隱藏並由排程刪除', async () => {
    await saveSettings(env.DB, { content_retention_until: future, research_retention_days: 1 })
    expect((await call(path, { body: answers() })).status).toBe(200)
    const initial = await env.DB.prepare("SELECT keep_until = date(submitted_day, '+1 day') AS ok FROM site_feedback").first('ok')
    expect(initial).toBe(1)
    await saveSettings(env.DB, { research_retention_days: 730 })
    expect(await env.DB.prepare("SELECT keep_until = date(submitted_day, '+1 day') FROM site_feedback").raw()).toEqual([[1]])
    await saveSettings(env.DB, { content_retention_until: '2000-01-01' })
    const headers = await adminHeaders()
    const exported = await call('/api/admin/export-data?dataset=demo', { headers })
    expect(exported.json.sheets.find((s: { name: string }) => s.name === '網站意見回饋').rows).toEqual([])
    const backup = await call('/api/admin/backup.json', { body: { password: ADMIN_PASSWORD }, headers })
    expect(backup.json.tables.site_feedback).toEqual([])
    await purgeExpired(env.DB, DEFAULT_SETTINGS)
    expect(await count('site_feedback')).toBe(0)
  })
})
