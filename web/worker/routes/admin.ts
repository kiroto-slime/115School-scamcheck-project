/** 管理員 API（全部需要登入，除了 /admin/login） */
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { AppEnv, checkPassword, createToken, rateLimit, readBody, requireAdmin } from '../auth'
import { clearDemo, seedDemo } from '../demo'
import { Gemini, GeminiError } from '../gemini'
import { BACKUP_CATALOG, BACKUP_KEYS, backupAvailable, backupModelsFor, groqModelIds, PROVIDER_LABEL, runBackupModel } from '../backup-ai'
import { calibrateUsage, currentModel, modelStates, siteErrors, siteUsage } from '../aimodels'
import { adminQuota, refreshQuota, saveQuotaSchedule } from '../quota-sync'
import { aiMode, AppSettings, saveSettings } from '../settings'
import { computeStatistics, exportData, listSiteFeedback } from '../stats'
import { finalLevelOf, originLabel, savedResult } from '../export-format'
import { redactPii, stripUrlQueries } from '../redact'
import { audit, HttpError, newId, nowIso, parseJson } from '../util'
import { checkUploadVersion, startTw165Upload, storeTw165Shard, publishTw165Upload, uploadedShardKey } from '../tw165-upload'

export const admin = new Hono<AppEnv>()
const passwordBody = z.object({ password: z.string().min(1).max(200) })

admin.post('/admin/login', async (c) => {
  await rateLimit(c, 'LOGIN_LIMITER')
  if (!c.env.ADMIN_PASSWORD) throw new HttpError(503, '管理員密碼尚未設定，請在 Cloudflare 後台的 Variables and Secrets 新增 ADMIN_PASSWORD。')
  const b = await readBody(c, passwordBody)
  if (!(await checkPassword(c.env, b.password))) {
    await audit(c.env.DB, 'unknown', 'login_failed')
    console.warn('admin_login_failed')
    throw new HttpError(401, '密碼錯誤。')
  }
  await audit(c.env.DB, 'admin', 'login')
  return c.json({ token: await createToken(c.env), expires_minutes: 120 })
})

const guarded = new Hono<AppEnv>()
guarded.use('*', requireAdmin)
guarded.get('/ai/quota', async (c) => c.json(await adminQuota(c.env, c.get('settings').gemini_models)))
guarded.post('/ai/quota/refresh', async (c) => {
  const models = c.get('settings').gemini_models
  const message = await refreshQuota(c.env, models, 'manual')
  const state = await adminQuota(c.env, models)
  return c.json({ ...state, message: state.status === 'error' ? message : undefined })
})
guarded.put('/ai/quota/settings', async (c) => {
  const b = await readBody(c, z.object({
    interval_minutes: z.union([z.literal(5), z.literal(15), z.literal(30), z.literal(45)]),
    auto_enabled: z.boolean(),
  }).strict())
  return c.json(await saveQuotaSchedule(c.env, c.get('settings').gemini_models, b.interval_minutes, b.auto_enabled))
})
// 手動校準：網站自己數的每日次數，可依 Google AI Studio／Explorer 看到的數字修正（只影響今天）
// AI 錯誤紀錄：最近 7 天各模型的錯誤分類與次數（不含任何訊息內容）
guarded.get('/ai/errors', async (c) => c.json(await siteErrors(c.env.DB)))
guarded.get('/ai/usage', async (c) => c.json(await siteUsage(c.env.DB, c.get('settings').gemini_models)))
guarded.put('/ai/usage', async (c) => {
  const b = await readBody(c, z.object({ model: z.string().min(1).max(80), used: z.number().int().min(0).max(1_000_000) }).strict())
  const models = c.get('settings').gemini_models
  if (!models.some(m => m.id === b.model)) throw new HttpError(404, '找不到這個模型，請重新整理後再選一次。')
  await calibrateUsage(c.env.DB, b.model, b.used)
  await audit(c.env.DB, c.get('admin'), 'calibrate_model_usage', b.model, String(b.used))
  return c.json(await siteUsage(c.env.DB, models))
})
guarded.post('/logout', async (c) => {
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM admin_sessions WHERE key_hash = ?').bind(c.get('sessionHash')),
    c.env.DB.prepare("INSERT INTO audit_logs (log_id, actor, action, created_at) VALUES (?, 'admin', 'logout', ?)")
      .bind(newId(), nowIso()),
  ])
  return c.json({ logged_out: true })
})
const datasetOf = (c: { req: { query: (k: string) => string | undefined } }) => {
  const d = c.req.query('dataset') ?? 'formal'
  if (d !== 'formal' && d !== 'demo') throw new HttpError(422, '資料集只能是 formal 或 demo。')
  return d === 'demo'
}

guarded.get('/statistics', async (c) => c.json(await computeStatistics(c.env.DB, datasetOf(c))))

guarded.get('/export-data', async (c) => {
  const demo = datasetOf(c)
  const data = await exportData(c.env.DB, demo)
  await audit(c.env.DB, c.get('admin'), 'export', demo ? 'demo' : 'formal')
  return c.json(data)
})

/** 讀取研究資料表前，每次都重新驗證管理密碼。 */
guarded.post('/backup.json', async (c) => {
  await rateLimit(c, 'LOGIN_LIMITER')
  const { password } = await readBody(c, passwordBody)
  if (!(await checkPassword(c.env, password))) {
    await audit(c.env.DB, 'admin', 'backup_password_failed')
    throw new HttpError(403, '管理密碼不正確，請重新輸入再下載。')
  }
  const tables = ['analysis_records', 'source_results', 'research_participants', 'research_responses', 'consent_records', 'pattern_dataset', 'research_cases',
    'feedback_records', 'product_survey_responses', 'business_events', 'app_settings', 'audit_logs', 'game_questions']
  const out: Record<string, unknown[]> = {}
  for (const t of tables) out[t] = (await c.env.DB.prepare(`SELECT * FROM ${t}`).all()).results
  out.result_opinions = (await c.env.DB.prepare("SELECT topic,suggestion,submitted_day,keep_until FROM result_opinions WHERE keep_until >= date('now','+8 hours')").all()).results
  out.site_feedback = await listSiteFeedback(c.env.DB)
  await audit(c.env.DB, c.get('admin'), 'backup')
  return c.json({ exported_at: nowIso(), version: c.env.APP_VERSION, tables: out }, 200, { 'Content-Disposition': `attachment; filename="scamcheck-backup-${nowIso().slice(0, 10)}.json"` })
})

guarded.get('/analysis-records', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT * FROM analysis_records WHERE is_demo = ? AND consent_research = 1 ORDER BY created_at DESC LIMIT 200').bind(datasetOf(c) ? 1 : 0)
    .all<{ analysis_id: string; research_id_nullable: string; created_at: string; media_type: string; risk_level: string; risk_score_nullable: number; risk_tags_json: string; result_json: string; is_demo: number; content_text: string | null; content_urls_json: string | null; content_edited: number }>()).results
  return c.json(rows.map((a) => ({ analysis_id: a.analysis_id, research_id: a.research_id_nullable, created_at: a.created_at, media_type: a.media_type,
    risk_level: a.risk_level, final_level: finalLevelOf(a.risk_level, a.result_json), risk_score: a.risk_score_nullable, risk_tags: parseJson(a.risk_tags_json, []), origin_label: originLabel(savedResult(a.result_json), !!a.is_demo),
    content_text: a.content_text ?? null, content_urls: parseJson<string[]>(a.content_urls_json, []), content_edited: !!a.content_edited })))
})

/** 已保存訊息內容：只有同意研究的紀錄才有，編號格式不符或未同意一律視同找不到 */
const ANALYSIS_ID = /^[a-f0-9]{32}$/
const contentId = (c: { req: { param: (k: string) => string } }) => {
  const id = c.req.param('id')
  if (!ANALYSIS_ID.test(id)) throw new HttpError(404, '找不到這筆分析紀錄。')
  return id
}

guarded.patch('/analysis-records/:id/content', async (c) => {
  const id = contentId(c)
  const b = await readBody(c, z.object({ content_text: z.string().trim().min(1).max(4000) }))
  const r = await c.env.DB.prepare('UPDATE analysis_records SET content_text = ?, content_edited = 1 WHERE analysis_id = ? AND consent_research = 1 AND content_text IS NOT NULL')
    .bind(redactPii(stripUrlQueries(b.content_text)), id).run()
  if (!r.meta.changes) throw new HttpError(404, '找不到這筆分析紀錄。')
  await audit(c.env.DB, c.get('admin'), 'edit_content', id)
  return c.json({ updated: true })
})

guarded.delete('/analysis-records/:id/content', async (c) => {
  const id = contentId(c)
  const r = await c.env.DB.prepare('UPDATE analysis_records SET content_text = NULL, content_urls_json = NULL WHERE analysis_id = ? AND consent_research = 1').bind(id).run()
  if (!r.meta.changes) throw new HttpError(404, '找不到這筆分析紀錄。')
  await audit(c.env.DB, c.get('admin'), 'delete_content', id)
  return c.json({ deleted: true })
})

guarded.get('/responses', async (c) => {
  const rows = (await c.env.DB.prepare('SELECT * FROM research_responses WHERE is_demo = ? ORDER BY created_at DESC LIMIT 200').bind(datasetOf(c) ? 1 : 0).all<Record<string, unknown>>()).results
  return c.json(rows.map((r) => ({ response_id: r.response_id, research_id: r.research_id, group: r.experiment_group, phase: r.phase, user_decision: r.user_decision,
    decision_reason_code: r.decision_reason_code, correctness: r.correctness === null ? null : Boolean(r.correctness), error_type: r.error_type,
    researcher_category: r.researcher_category, created_at: r.created_at })))
})

guarded.patch('/responses/:id', async (c) => {
  const b = await readBody(c, z.object({ researcher_category: z.enum(['ignored_link', 'trusted_authority', 'greed', 'fear', 'trusted_acquaintance', 'over_trust_system', 'over_suspicion', 'careless', 'other']).nullable() }))
  const r = await c.env.DB.prepare('UPDATE research_responses SET researcher_category = ? WHERE response_id = ?').bind(b.researcher_category, c.req.param('id')).run()
  if (!r.meta.changes) throw new HttpError(404, '找不到作答紀錄。')
  await audit(c.env.DB, c.get('admin'), 'update_researcher_category', c.req.param('id'), String(b.researcher_category))
  return c.json({ updated: true })
})

guarded.get('/cases', async (c) => c.json((await c.env.DB.prepare('SELECT * FROM research_cases ORDER BY difficulty, case_id').all()).results))

guarded.post('/cases', async (c) => {
  const b = await readBody(c, z.object({
    title: z.string().min(1).max(120), simulated_content: z.string().min(5).max(2000), verified_label: z.enum(['scam', 'legit']),
    label_basis: z.string().min(1).max(1000), difficulty: z.enum(['easy', 'medium', 'hard']), category: z.string().min(1).max(60),
  }))
  const id = newId()
  await c.env.DB.prepare("INSERT INTO research_cases (case_id, title, simulated_content, verified_label, label_basis, difficulty, category, reviewer_status) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')")
    .bind(id, b.title, b.simulated_content, b.verified_label, b.label_basis, b.difficulty, b.category).run()
  await audit(c.env.DB, c.get('admin'), 'create_case', id)
  return c.json({ case_id: id })
})

guarded.patch('/cases/:id', async (c) => {
  const b = await readBody(c, z.object({ status: z.enum(['pending', 'approved', 'rejected']) }))
  const r = await c.env.DB.prepare('UPDATE research_cases SET reviewer_status = ? WHERE case_id = ?').bind(b.status, c.req.param('id')).run()
  if (!r.meta.changes) throw new HttpError(404, '找不到案例。')
  await audit(c.env.DB, c.get('admin'), 'review_case', c.req.param('id'), b.status)
  return c.json({ updated: true })
})

guarded.get('/patterns', async (c) => c.json((await c.env.DB.prepare('SELECT * FROM pattern_dataset ORDER BY pattern_id').all()).results))

guarded.patch('/patterns/:id', async (c) => {
  const b = await readBody(c, z.object({ human_review_status: z.enum(['pending', 'approved', 'rejected']), verification_status: z.enum(['draft', 'verified', 'deprecated']).nullish() }))
  const r = await c.env.DB.prepare('UPDATE pattern_dataset SET human_review_status = ?, verification_status = COALESCE(?, verification_status) WHERE pattern_id = ?')
    .bind(b.human_review_status, b.verification_status ?? null, c.req.param('id')).run()
  if (!r.meta.changes) throw new HttpError(404, '找不到風險模式。')
  await audit(c.env.DB, c.get('admin'), 'review_pattern', c.req.param('id'), b.human_review_status)
  return c.json({ updated: true })
})

guarded.post('/business-events', async (c) => {
  const b = await readBody(c, z.object({ product: z.enum(['A', 'B', 'C']), event_type: z.enum(['actual_trial', 'actual_payment']), count: z.number().int().min(1).max(10_000), amount_twd: z.number().min(0).nullish() }))
  await c.env.DB.prepare('INSERT INTO business_events (event_id, product, event_type, count, amount_twd, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(newId(), b.product, b.event_type, b.count, b.amount_twd ?? null, c.get('settings').research_mode === 'formal' ? 0 : 1, nowIso()).run()
  await audit(c.env.DB, c.get('admin'), 'business_event', b.event_type)
  return c.json({ recorded: true })
})

/** 系統設定（取代 v0.1 的 config.env） */
guarded.get('/settings', (c) => c.json(c.get('settings')))
guarded.get('/result-opinions', async c => {
  const rows = await c.env.DB.prepare("SELECT topic,suggestion,submitted_day FROM result_opinions WHERE keep_until >= date('now','+8 hours') ORDER BY rowid DESC LIMIT 200").all()
  return c.json(rows.results)
})

guarded.put('/settings', async (c) => {
  const b = await readBody(c, z.object({
    opinion_deadline: z.union([z.literal(''), z.iso.date()]),
    opinion_keep_until: z.union([z.literal(''), z.iso.date()]),
    research_mode: z.enum(['simulation', 'formal']),
    research_group_mode: z.enum(['balanced', 'A', 'B']),
    research_collection_enabled: z.boolean(),
    gemini_models: z.array(z.object({
      id: z.string().regex(/^[a-z0-9][a-z0-9.\-]{2,60}$/),
      daily: z.number().int().min(0).max(1_000_000),
      rpm: z.number().int().min(1).max(10_000),
      media: z.boolean(),
    })).min(1).max(20),
    gemini_daily_limit: z.number().int().min(0).max(100_000),
    backup_models: z.array(z.enum(BACKUP_KEYS)).max(BACKUP_KEYS.length).refine(v => new Set(v).size === v.length, '備援模型不能重複。'),
    cofacts_enabled: z.boolean(),
    cofacts_daily_limit: z.number().int().min(0).max(100_000),
    google_daily_limit: z.number().int().min(0).max(100_000),
    virustotal_daily_limit: z.number().int().min(0).max(500),
    content_retention_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => {
      const d = new Date(v + 'T00:00:00Z')
      if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return false
      const today = nowIso().slice(0, 10)
      const max = new Date(today + 'T00:00:00Z')
      max.setUTCFullYear(max.getUTCFullYear() + 10)
      return v >= today && v <= max.toISOString().slice(0, 10)
    }, '保存日期必須是真實存在的日期，且介於今天到 10 年後之間。'),
  }).partial())
  const next = { ...c.get('settings'), ...b }
  if (next.opinion_deadline && next.opinion_keep_until < next.opinion_deadline)
    throw new HttpError(422, '意見保存日期必須在收件截止日當天或之後。')
  await saveSettings(c.env.DB, b as Partial<AppSettings>)
  await audit(c.env.DB, c.get('admin'), 'update_settings', null, JSON.stringify(b))
  return c.json({ updated: true })
})

guarded.post('/tw165/uploads', bodyLimit({ maxSize: 24 * 1024, onError: () => { throw new HttpError(413, '名單摘要過大，請重新選擇檔案。') } }), async c => {
  const b = await readBody(c, z.object({ hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).length(256) }))
  return c.json({ version: await startTw165Upload(c.env, b.hashes) })
})

guarded.put('/tw165/shards', bodyLimit({ maxSize: 512 * 1024, onError: () => { throw new HttpError(413, '分片過大，請重新檢查選擇的 CSV。') } }), async c => {
  const version = c.req.query('version') ?? ''
  checkUploadVersion(version)
  const key = c.req.query('key') ?? ''
  if (!/^[a-f0-9]{2}$/.test(key)) throw new HttpError(422, '分片編號不正確，請重新選擇檔案。')
  const result = await storeTw165Shard(c.env, version, key, await c.req.text())
  if (result.retired) c.executionCtx.waitUntil(c.env.TW165.delete(uploadedShardKey(result.retired, key)))
  return c.json(result.pending ? { pending: true } : { saved: true })
})

guarded.put('/tw165/meta', async (c) => {
  const version = c.req.query('version') ?? ''
  checkUploadVersion(version)
  const b = await readBody(c, z.object({
    count: z.number().int().min(1000),
    sources: z.array(z.object({ code: z.enum(['s', 'i']), name: z.string().max(80), page: z.string().max(256).url(), rows: z.number().int().min(0) })).min(1).max(2),
  }))
  const result = await publishTw165Upload(c.env, version, b.count, b.sources)
  if (result.changed) await audit(c.env.DB, c.get('admin'), 'update_tw165', null, `${b.count} 筆`)
  return c.json(result)
})

guarded.post('/ai/test', async (c) => {
  const s = c.get('settings')
  const cur = currentModel(await modelStates(c.env.DB, s.gemini_models))
  const id = cur?.id ?? s.gemini_models[0]?.id ?? ''
  if (aiMode(c.env) !== 'gemini') return c.json({ ok: false, model: id, message: '尚未設定 GEMINI_API_KEY（請在 Cloudflare 後台的 Variables and Secrets 新增）。' })
  // 只測目前會用到的模型，避免把每個模型的免費額度都用掉
  const out = await new Gemini(c.env, id).testConnection()
  await audit(c.env.DB, c.get('admin'), 'ai_test', id, out.ok ? 'ok' : 'failed')
  return c.json(out)
})

/** 測試備援 AI：用一則固定的假詐騙訊息實際呼叫候選名單的每個模型（正式站才連得到 Workers AI） */
guarded.post('/ai/backup-test', async (c) => {
  await rateLimit(c, 'DEFAULT_LIMITER')
  const sample = '【客服通知】您上月訂單被誤設為分期付款，每月將自動扣款，請立即到 ATM 操作解除，否則帳戶將被凍結。'
  const enabled = new Set(backupModelsFor(c.get('settings').backup_models).map(m => m.key))
  const results = []
  for (const m of BACKUP_CATALOG) {
    const base = { key: m.key, provider: m.provider, provider_label: PROVIDER_LABEL[m.provider], model: m.model, label: m.label, enabled: enabled.has(m.key) }
    if (!backupAvailable(c.env, m)) {
      results.push({ ...base, status: 'skipped', message: m.provider === 'groq' ? '尚未設定 GROQ_API_KEY，自動略過。' : '尚未設定 Workers AI 綁定。' })
      continue
    }
    const started = Date.now()
    try {
      const r = await runBackupModel(c.env, m, sample, 'zh-Hant')
      results.push({ ...base, status: 'ok', seconds: Math.round((Date.now() - started) / 100) / 10,
        risk_level: r.risk_level, summary: (r.summary ?? '').slice(0, 200) })
    } catch (e) {
      results.push({ ...base, status: 'error', seconds: Math.round((Date.now() - started) / 100) / 10,
        message: e instanceof GeminiError ? `${e.message}（${e.status || '連線'}）` : '回覆無法解讀。' })
    }
  }
  await audit(c.env.DB, c.get('admin'), 'backup_ai_test')
  return c.json({ results })
})

/**
 * 備援模型選單的候選名單與即時狀態：Groq 用現有金鑰讀取模型清單比對（不消耗分析額度）；
 * Workers AI 沒有讀取清單的方法，標示「未確認」，請用「測試備援 AI」確認。
 */
guarded.get('/ai/backup-catalog', async (c) => {
  let groq: Set<string> | null | 'error' = null
  try { groq = await groqModelIds(c.env) } catch { groq = 'error' }
  const models = BACKUP_CATALOG.map(m => {
    let status: 'available' | 'missing' | 'no_key' | 'unknown' | 'unchecked' | 'no_binding'
    if (m.provider === 'groq') status = groq === null ? 'no_key' : groq === 'error' ? 'unknown' : groq.has(m.model) ? 'available' : 'missing'
    else status = backupAvailable(c.env, m) ? 'unchecked' : 'no_binding'
    return { key: m.key, provider: m.provider, provider_label: PROVIDER_LABEL[m.provider], model: m.model, label: m.label, maker: m.maker, status }
  })
  return c.json({ models })
})

/** 列出這把金鑰能用的模型代號（不消耗分析額度），用來設定模型順序 */
guarded.get('/ai/models', async (c) => {
  if (aiMode(c.env) !== 'gemini') throw new HttpError(400, '尚未設定 GEMINI_API_KEY。')
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': c.env.GEMINI_API_KEY ?? '' } })
  if (!r.ok) throw new HttpError(502, `無法取得模型清單（${r.status}），請確認金鑰是否正確。`)
  const data = (await r.json()) as { models?: { name?: string; displayName?: string; supportedGenerationMethods?: string[] }[] }
  const models = (data.models ?? [])
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => ({ id: String(m.name ?? '').replace(/^models\//, ''), name: m.displayName ?? '' }))
  return c.json({ models })
})

guarded.post('/demo/seed', async (c) => {
  const out = await seedDemo(c.env.DB)
  await audit(c.env.DB, c.get('admin'), 'demo_seed', null, JSON.stringify(out))
  return c.json(out)
})

guarded.post('/demo/clear', async (c) => {
  const out = await clearDemo(c.env.DB)
  await audit(c.env.DB, c.get('admin'), 'demo_clear', null, JSON.stringify(out))
  return c.json(out)
})

guarded.get('/audit-logs', async (c) =>
  c.json((await c.env.DB.prepare('SELECT actor, action, target, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 100').all()).results))

admin.route('/admin', guarded)
