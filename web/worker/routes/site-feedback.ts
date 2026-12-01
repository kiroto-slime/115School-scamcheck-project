import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { featureLabels, type FeedbackFeature } from '../../shared/site-feedback'
import { type AppEnv, rateLimit, readBody } from '../auth'
import { redactPii, stripUrlQueries } from '../redact'
import { DEFAULT_SETTINGS, getSettings, type AppSettings } from '../settings'
import { HttpError } from '../util'
import { taipeiDay } from './opinions'

export const siteFeedback = new Hono<AppEnv>()
const features = Object.keys(featureLabels) as [FeedbackFeature, ...FeedbackFeature[]]
const submission = z.object({
  submission_id: z.uuid().transform(id => id.toLowerCase()),
  features: z.tuple([z.enum(features)]),
  rating: z.number().int().min(1).max(10),
  suggestion: z.string().trim().min(1).refine(value => [...value].length <= 500),
  consent_version: z.string().min(1).max(100),
  research_mode: z.enum(['simulation', 'formal']),
  content_retention_until: z.iso.date(),
}).strict()

function checkCollection(settings: AppSettings, body: z.infer<typeof submission>) {
  if (!settings.research_collection_enabled) throw new HttpError(403, '研究資料蒐集已結束，目前無法送出回饋。')
  if (settings.content_retention_until < taipeiDay()) throw new HttpError(410, '已超過資料保存期限，目前無法送出回饋。')
  if (body.consent_version !== settings.consent_version || body.research_mode !== settings.research_mode
    || body.content_retention_until !== settings.content_retention_until) {
    throw new HttpError(409, '同意說明已更新，請重新整理並確認後再送出。')
  }
}

siteFeedback.post('/site-feedback', bodyLimit({ maxSize: 8192, onError: () => { throw new HttpError(413, '回饋內容過長，請縮短後再送出。') } }), async c => {
  await rateLimit(c, 'DEFAULT_LIMITER')
  const body = await readBody(c, submission)
  checkCollection(c.get('settings'), body)
  const db = c.env.DB
  const suggestion = redactPii(stripUrlQueries(body.suggestion))
  const feature = body.features[0]
  // 寫入當下再查同意版本、模式與期限，期間管理員關閉收件時亦不寫入。
  const result = await db.prepare(`WITH policy AS (
    SELECT
      coalesce(max(CASE WHEN key = 'research_collection_enabled' THEN value END), ?) AS collecting,
      coalesce(max(CASE WHEN key = 'research_mode' THEN json_extract(value, '$') END), ?) AS mode,
      coalesce(max(CASE WHEN key = 'consent_version' THEN json_extract(value, '$') END), ?) AS version,
      coalesce(max(CASE WHEN key = 'content_retention_until' THEN json_extract(value, '$') END), ?) AS deadline,
      coalesce(max(CASE WHEN key = 'research_retention_days' THEN json_extract(value, '$') END), ?) AS days,
      date('now', '+8 hours') AS today
    FROM app_settings WHERE key IN ('research_collection_enabled','research_mode','consent_version','content_retention_until','research_retention_days')
      AND json_valid(value)
  ) INSERT INTO site_feedback(submission_id,feature,rating,suggestion,consent_version,is_demo,submitted_day,keep_until)
    SELECT ?, ?, ?, ?, version, mode != 'formal', today, min(deadline, date(today, printf('+%d days', days)))
    FROM policy WHERE collecting = 'true' AND version = ? AND mode = ? AND deadline = ? AND today <= deadline
    ON CONFLICT(submission_id) DO NOTHING`).bind(
    JSON.stringify(DEFAULT_SETTINGS.research_collection_enabled), DEFAULT_SETTINGS.research_mode, DEFAULT_SETTINGS.consent_version,
    DEFAULT_SETTINGS.content_retention_until, DEFAULT_SETTINGS.research_retention_days,
    body.submission_id, feature, body.rating, suggestion, body.consent_version, body.research_mode, body.content_retention_until,
  ).run()
  if (!result.meta.changes) {
    checkCollection(await getSettings(db), body)
    const same = await db.prepare(`SELECT 1 FROM site_feedback WHERE submission_id = ? AND feature = ? AND rating = ?
      AND suggestion = ? AND consent_version = ? AND is_demo = ?`)
      .bind(body.submission_id, feature, body.rating, suggestion, body.consent_version, body.research_mode === 'formal' ? 0 : 1).first()
    if (!same) throw new HttpError(409, '送件資料已變更，請重新整理後再送出。')
  }
  return c.json({ recorded: true })
})
