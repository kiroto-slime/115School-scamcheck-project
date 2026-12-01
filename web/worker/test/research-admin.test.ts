import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { clearExpiredContent, purgeExpired } from '../analysis'
import { twTime } from '../export-format'
import { DEFAULT_SETTINGS } from '../settings'
import { ADMIN_PASSWORD, adminHeaders, call, count, SCAM } from './helpers'

describe('結果頁心得隱私', () => {
  it('僅於收件期間接受心得，遮蔽聯絡方式，管理清單不提供刪除碼', async () => {
    const path = '/api/result-opinions'
    const body = { topic: 'helpful', suggestion: '測試聯絡信箱 example@example.invalid' }
    expect((await call(path, { body })).status).toBe(410)
    const headers = await adminHeaders()
    const day = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
    expect((await call('/api/admin/settings', { headers, method: 'PUT', body: { opinion_deadline: day, opinion_keep_until: day } })).status).toBe(200)
    const sent = await call(path, { body })
    expect(sent.status).toBe(201)
    const code = sent.json.deletion_code
    const row = await env.DB.prepare('SELECT id,suggestion FROM result_opinions').first<{ id: string; suggestion: string }>()
    expect(row?.id).not.toBe(code)
    expect(row?.suggestion).toContain('[Email]')
    expect((await call('/api/admin/result-opinions')).status).toBe(401)
    const list = await call('/api/admin/result-opinions', { headers })
    expect(list.json).toHaveLength(1)
    expect(list.json[0]).not.toHaveProperty('id')
    expect((await call(path, { method: 'DELETE', body: { code } })).status).toBe(200)
    expect(await count('result_opinions')).toBe(0)
  })
})

async function fullFlow() {
  const s = (await call('/api/research/start', { body: { consent_research: true, consent_secondary: false } })).json
  const { research_id, pre_case, post_case } = s
  expect(pre_case.case_id).not.toBe(post_case.case_id)
  expect(pre_case.verified_label).toBeUndefined() // 作答前看不到答案
  const base = { research_id, decision_reason_code: 'link', response_time_ms: 5000 }
  expect((await call('/api/research/answer', { body: { ...base, case_id: pre_case.case_id, phase: 'pre', user_decision: 'scam' } })).status).toBe(200)
  expect((await call('/api/research/answer', { body: { ...base, case_id: post_case.case_id, phase: 'post_initial', user_decision: 'legit' } })).status).toBe(200)
  const help = await call('/api/research/assistance', { body: { research_id } })
  expect(['general_tips', 'system_evidence']).toContain(help.json.type)
  const last = await call('/api/research/answer', { body: { ...base, case_id: post_case.case_id, phase: 'post_assisted', user_decision: 'scam' } })
  expect(last.json.reveal).toHaveLength(2)
  return research_id as string
}

describe('研究流程', () => {
  it('拒絕研究同意：不建立紀錄，查核照常', async () => {
    const r = await call('/api/research/start', { body: { consent_research: false } })
    expect(r.status).toBe(400)
    expect(r.json.detail).toContain('基本查核服務不受影響')
    expect(await count('research_participants')).toBe(0)
    expect(await count('consent_records')).toBe(0)
    expect((await call('/api/analyze/text', { body: { text: '請立即匯款到這個帳戶' } })).status).toBe(200)
  })

  it('依序作答、不可重複', async () => {
    const s = (await call('/api/research/start', { body: { consent_research: true } })).json
    const base = { research_id: s.research_id, decision_reason_code: 'link', response_time_ms: 100 }
    expect((await call('/api/research/answer', { body: { ...base, case_id: s.post_case.case_id, phase: 'post_initial', user_decision: 'scam' } })).status).toBe(409)
    const ok = { ...base, case_id: s.pre_case.case_id, phase: 'pre', user_decision: 'scam' }
    const responses = await Promise.all([call('/api/research/answer', { body: ok }), call('/api/research/answer', { body: ok })])
    expect(responses.map(r => r.status).sort()).toEqual([200, 409])
    expect(await count('research_responses')).toBe(1)
    expect((await call('/api/research/answer', { body: ok })).status).toBe(409)
  })

  it('撤回同意後停止蒐集；刪除研究資料', async () => {
    const rid = await fullFlow()
    expect(await count('research_responses')).toBe(3)
    expect((await call('/api/consent', { body: { research_id: rid, purpose: 'research', status: 'withdrawn' } })).status).toBe(200)
    expect((await call('/api/research/assistance', { body: { research_id: rid } })).status).toBe(404)
    expect((await call('/api/feedback', { body: { research_id: rid, rating: 4 } })).status).toBe(404)
    expect((await call('/api/consent', { body: { research_id: rid, purpose: 'secondary_use', status: 'granted' } })).status).toBe(400)
    const d = await call('/api/privacy/delete', { body: { research_id: rid } })
    expect(d.json.deleted.research_responses).toBe(3)
    expect(await count('research_responses')).toBe(0)
    expect(await count('consent_records', `research_id = '${rid}' AND consent_status = 'granted'`)).toBe(0)
  })

  it('刪除同一研究編號的查核評價，保留其他查核的評價，稽核不留操作編號', async () => {
    const rid = (await call('/api/consent', { body: { purpose: 'research', status: 'granted' } })).json.research_id
    const linked = (await call('/api/analyze/text', { body: { text: SCAM, research_id: rid } })).json.analysis_id
    const other = (await call('/api/analyze/text', { body: { text: SCAM } })).json.analysis_id
    for (const feedback of [{ analysis_id: linked }, { research_id: rid }, { analysis_id: other }]) {
      expect((await call('/api/feedback', { body: { ...feedback, helpful: true } })).status).toBe(200)
    }
    const [deleted, rating] = await Promise.all([
      call('/api/privacy/delete', { body: { research_id: rid } }),
      call('/api/feedback', { body: { analysis_id: linked, helpful: false } }),
    ])
    expect([200, 404]).toContain(rating.status)
    expect(deleted.json.deleted).toMatchObject({ feedback: rating.status === 200 ? 3 : 2, analysis_records: 1 })
    expect((await env.DB.prepare('SELECT analysis_id FROM feedback_records').all()).results).toEqual([{ analysis_id: other }])
    const audit = await env.DB.prepare("SELECT target,detail FROM audit_logs WHERE action = 'privacy_delete'").first()
    expect(audit).toMatchObject({ target: null })
    expect(JSON.stringify(audit)).not.toContain(rid)
  })

  it('同意研究的查核紀錄會連結研究編號；撤回後不再連結', async () => {
    const rid = (await call('/api/consent', { body: { purpose: 'research', status: 'granted' } })).json.research_id
    expect((await call('/api/analyze/text', { body: { text: '請立即匯款到這個帳戶', research_id: rid } })).json.consent_research).toBe(true)
    await call('/api/consent', { body: { research_id: rid, purpose: 'research', status: 'withdrawn' } })
    expect((await call('/api/analyze/text', { body: { text: '請立即匯款到這個帳戶', research_id: rid } })).json.consent_research).toBe(false)
  })

  it('研究結束後停止蒐集', async () => {
    const h = await adminHeaders()
    await call('/api/admin/settings', { method: 'PUT', body: { research_collection_enabled: false }, headers: h })
    expect((await call('/api/research/start', { body: { consent_research: true } })).status).toBe(403)
  })
})

describe('管理員', () => {
  it('遊戲題庫獨立管理，只有發布題目可抽取，作答不寫入研究資料', async () => {
    expect((await call('/api/game/question')).status).toBe(404)
    const body = { question: '教學練習：陌生人要求提供驗證碼，應該怎麼做？', options: ['提供驗證碼', '停止提供並查證'], correct_index: 1, explanation: '驗證碼不能交給他人。', published: false }
    expect((await call('/api/admin/game-questions', { body })).status).toBe(401)
    const h = await adminHeaders()
    expect((await call('/api/admin/game-questions', { body: { ...body, correct_index: 3 }, headers: h })).status).toBe(422)
    const created = await call('/api/admin/game-questions', { body, headers: h })
    expect(created.status).toBe(201)
    expect((await call('/api/game/question')).status).toBe(404)
    const id = created.json.id
    expect((await call(`/api/admin/game-questions/${id}`, { method: 'PUT', body: { ...body, published: true }, headers: h })).status).toBe(200)
    const question = (await call('/api/game/question')).json
    expect(question).toMatchObject({ id, question: body.question, options: body.options, correct_index: 1, explanation: body.explanation })
    expect(await count('research_responses')).toBe(0)
    expect(await count('research_participants')).toBe(0)
    expect((await call('/api/admin/game-questions', { headers: h })).json).toHaveLength(1)
  })
  it('未登入不能匯出或看統計；密碼錯誤被拒', async () => {
    expect((await call('/api/admin/export-data')).status).toBe(401)
    expect((await call('/api/admin/statistics')).status).toBe(401)
    expect((await call('/api/admin/backup.json', { body: { password: ADMIN_PASSWORD } })).status).toBe(401)
    expect((await call('/api/admin/statistics', { headers: { Authorization: 'Bearer forged.token' } })).status).toBe(401)
    expect((await call('/api/admin/login', { body: { password: 'wrong' } })).status).toBe(401)
  })

  it('登出立即撤銷該次登入，其他登入仍可用', async () => {
    const first = await adminHeaders()
    const other = await adminHeaders()
    expect((await call('/api/admin/logout', { headers: first, method: 'POST' })).status).toBe(200)
    expect((await call('/api/admin/statistics', { headers: first })).status).toBe(401)
    expect((await call('/api/admin/backup.json', { headers: first, body: { password: ADMIN_PASSWORD } })).status).toBe(401)
    expect((await call('/api/admin/statistics', { headers: other })).status).toBe(200)
  })

  it('沒設定密碼時管理功能關閉', async () => {
    expect((await call('/api/admin/login', { body: { password: 'x' }, envOverride: { ADMIN_PASSWORD: undefined } })).status).toBe(503)
  })

  it('空資料庫的統計與匯出：只有欄位，不產生假資料', async () => {
    const h = await adminHeaders()
    const st = (await call('/api/admin/statistics', { headers: h })).json
    expect(st.valid_samples).toBe(0)
    expect(st.judgement.accuracy).toBeNull()
    expect(st.risk_tag_counts).toEqual({})
    const ex = (await call('/api/admin/export-data', { headers: h })).json
    expect(ex.sheets.map((s: { name: string }) => s.name)).toEqual(['查核摘要', '統計總覽', '分析紀錄', '查核來源', '研究作答', '風險模式資料集', '同意紀錄', '產品需求問卷', '網站意見回饋', '匯出說明', '技術欄位'])
    expect(ex.sheets.find((s: { name: string }) => s.name === '研究作答').rows).toEqual([])
    const summary = Object.fromEntries(ex.sheets.find((s: { name: string }) => s.name === '統計總覽').rows)
    expect(summary['有效樣本數（完成前後測）']).toBe(0)
    expect(summary['判斷正確率']).toBe('無資料')
  })

  it('匯出資料：完成一位參與者後有一筆有效樣本，標示 DEMO', async () => {
    const rid = await fullFlow()
    const h = await adminHeaders()
    const ex = (await call('/api/admin/export-data?dataset=demo', { headers: h })).json
    const responses = ex.sheets.find((s: { name: string }) => s.name === '研究作答')
    expect(responses.rows).toHaveLength(3)
    expect(responses.rows[0][0]).toBe('模擬研究（DEMO）')
    expect(responses.rows[0][5]).toBe('前測（無輔助）')
    expect(responses.rows[0][6]).toBe('可能是詐騙')
    const consent = ex.sheets.find((s: { name: string }) => s.name === '同意紀錄').rows[0]
    expect(responses.rows.every((r: unknown[]) => r[2] === consent[2])).toBe(true)
    expect(JSON.stringify(ex)).not.toContain(rid)
    expect(Object.fromEntries(ex.sheets.find((s: { name: string }) => s.name === '統計總覽').rows)['有效樣本數（完成前後測）']).toBe(1)
  })

  it('匯出既有摘要、分開規則與 AI 判斷、原因及建議；再次遮蔽且不匯出未同意者', async () => {
    const rid = (await call('/api/consent', { body: { purpose: 'research', status: 'granted' } })).json.research_id
    const a = (await call('/api/analyze/text', { body: { text: SCAM, research_id: rid } })).json
    const saved = { ...a, cofacts: { status: 'found', matches: [{ reply_type: 'RUMOR', match_type: 'similar' }] }, ai: { status: 'ok', summary: '冒充客服索取驗證碼，聯絡 0912-345-678 或 a@example.com，前往 https://private.example/token。', risk_level: '低', risk_points: ['索取帳密'], advice: ['改用官方電話確認'] } }
    await env.DB.prepare('UPDATE analysis_records SET result_json = ?, content_text = ?, content_urls_json = ? WHERE analysis_id = ?')
      .bind(JSON.stringify(saved), '請把驗證碼給我，電話 0912-345-678，網址 https://bit.ly/abc', JSON.stringify(['https://bit.ly/abc']), a.analysis_id).run()
    const other = (await call('/api/analyze/text', { body: { text: SCAM } })).json
    const h = await adminHeaders()
    const ex = (await call('/api/admin/export-data?dataset=formal', { headers: h })).json
    const sheet = ex.sheets.find((s: { name: string }) => s.name === '查核摘要')
    expect(sheet.headers).toEqual(['查核時間（臺灣時間）', '訊息內容', '可疑網址', '多嚴重', 'AI 的判斷', '有哪些問題', '建議怎麼處理', '各來源查核結果', '資料來源'])
    expect(sheet.dateColumns).toEqual([])
    const row = Object.fromEntries(sheet.headers.map((k: string, i: number) => [k, sheet.rows[0][i]]))
    expect(sheet.rows).toHaveLength(1)
    expect(row['查核時間（臺灣時間）']).toMatch(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
    expect(row['訊息內容']).toContain('請把驗證碼給我')
    expect(row['訊息內容']).not.toContain('0912-345-678')
    expect(row['可疑網址']).toBe('https://bit.ly/abc')
    expect(row['AI 的判斷']).toContain('Gemini｜低：')
    expect(row['AI 的判斷']).toContain('冒充客服索取驗證碼')
    expect(row['多嚴重']).toContain('規則：高')
    expect(row['多嚴重']).toContain('很可能是詐騙，請不要照訊息的指示做')
    expect(row['多嚴重']).not.toContain('Gemini')
    expect(row['多嚴重']).toContain('綜合等級：高（依據：關鍵字規則）')
    expect(row['有哪些問題']).toContain('要求付款或匯款')
    expect(row['有哪些問題']).toContain('Cofacts 有相同或相似的訊息被查核為不實')
    expect(row['有哪些問題']).toContain('AI：索取帳密')
    expect(row['建議怎麼處理']).toContain('不要依對方指示匯款')
    expect(row['建議怎麼處理']).toContain('AI：改用官方電話確認')
    expect(row['各來源查核結果']).toContain('找到相關資料')
    const tech = ex.sheets.find((s: { name: string }) => s.name === '技術欄位')
    expect(ex.sheets[ex.sheets.length - 1].name).toBe('技術欄位')
    expect(tech.headers).toEqual(['查核對照碼', '參與者對照碼', '建立時間(UTC)', '規則版本', '規則風險指數', '規則風險等級', '風險特徵原始代碼', '分析狀態原始代碼', '同意研究', '同意衍生使用', '教材使用提醒'])
    const trow = Object.fromEntries(tech.headers.map((k: string, i: number) => [k, tech.rows[0][i]]))
    expect(trow['查核對照碼']).toMatch(/^查核-\d+$/)
    const records = ex.sheets.find((s: { name: string }) => s.name === '分析紀錄').rows
    const sources = ex.sheets.find((s: { name: string }) => s.name === '查核來源').rows
    expect(records[0].slice(1, 3)).toEqual([trow['查核對照碼'], trow['參與者對照碼']])
    expect(sources.length).toBeGreaterThan(0)
    expect(sources.every((r: unknown[]) => r[2] === trow['查核對照碼'])).toBe(true)
    expect(JSON.stringify(ex)).not.toContain(a.analysis_id)
    expect(JSON.stringify(ex)).not.toContain(rid)
    expect(trow['教材使用提醒']).toContain('未同意衍生使用')
    expect(JSON.stringify(ex)).not.toMatch(/0912-345-678|a@example.com|private\.example/)
    expect(JSON.stringify(ex)).not.toContain(other.analysis_id)
  })

  it('twTime 轉成臺灣時間，無效字串原樣回傳', () => {
    expect(twTime('2026-11-12T08:05:00.000Z')).toBe('2026/11/12 16:05')
    expect(twTime('不是日期')).toBe('不是日期')
  })

  it('沒有摘要或歷史結果欄位損壞時不編故事，保留舊分類且未知代碼可追溯', async () => {
    const rid = (await call('/api/consent', { body: { purpose: 'research', status: 'granted' } })).json.research_id
    const a = (await call('/api/analyze/text', { body: { text: SCAM, research_id: rid } })).json
    await env.DB.prepare("UPDATE analysis_records SET is_demo = 1, content_text = NULL, content_urls_json = NULL, result_json = ?, risk_tags_json = ? WHERE analysis_id = ?").bind('{"ai":{"status":"error","summary":"錯誤資訊不能當事件"},"features":"壞資料","basis":{},"safe_actions":null}', '["future_tag"]', a.analysis_id).run()
    const h = await adminHeaders()
    const ex = (await call('/api/admin/export-data?dataset=demo', { headers: h })).json
    const sheet = ex.sheets.find((s: { name: string }) => s.name === '查核摘要')
    expect(sheet.rows[0][1]).toBe('未保存內容（舊紀錄或未同意保存）')
    expect(sheet.rows[0][4]).toBe('查詢失敗')
    expect(JSON.stringify(sheet.rows[0])).not.toContain('錯誤資訊不能當事件')
    expect(JSON.stringify(sheet.rows[0])).toContain('來源待確認')
    expect(JSON.stringify(ex)).toContain('未定義代碼：future_tag')
    expect(await env.DB.prepare('SELECT is_demo FROM analysis_records WHERE analysis_id = ?').bind(a.analysis_id).first()).toMatchObject({ is_demo: 1 })
    await env.DB.prepare("UPDATE analysis_records SET result_json = 'null', risk_tags_json = 'null' WHERE analysis_id = ?").bind(a.analysis_id).run()
    expect((await call('/api/admin/export-data?dataset=demo', { headers: h })).status).toBe(200)
  })

  it('一般使用者查核與回饋獨立分類，前後測維持 DEMO，同意仍可對照', async () => {
    const rid = (await call('/api/consent', { body: { purpose: 'research', status: 'granted' } })).json.research_id
    const a = (await call('/api/analyze/text', { body: { text: SCAM, research_id: rid } })).json
    const row = await env.DB.prepare('SELECT is_demo, result_json FROM analysis_records WHERE analysis_id = ?').bind(a.analysis_id).first<{ is_demo: number; result_json: string }>()
    expect(row!.is_demo).toBe(0)
    expect(JSON.parse(row!.result_json).record_origin).toBe('user_submission')
    const study = (await call('/api/research/start', { body: { consent_research: true } })).json
    expect(study.is_demo).toBe(true)
    await call('/api/feedback', { body: { analysis_id: a.analysis_id, research_id: rid, helpful: true } })
    expect(await env.DB.prepare('SELECT is_demo FROM feedback_records WHERE analysis_id = ?').bind(a.analysis_id).first()).toMatchObject({ is_demo: 0 })
    const h = await adminHeaders()
    const ex = (await call('/api/admin/export-data?dataset=formal', { headers: h })).json
    const participantCode = ex.sheets.find((s: { name: string }) => s.name === '分析紀錄').rows[0][2]
    expect(participantCode).toMatch(/^參與者-\d+$/)
    expect(ex.sheets.find((s: { name: string }) => s.name === '同意紀錄').rows.some((r: unknown[]) => r[2] === participantCode)).toBe(true)
    expect(ex.sheets.find((s: { name: string }) => s.name === '研究作答').rows).toEqual([])
    expect((await call('/api/admin/statistics?dataset=formal', { headers: h })).json.analysis_records).toBe(1)
    expect((await call('/api/health')).json.modes.research_mode).toBe('simulation')
  })

  it('清除 DEMO 遇到來源未確認的舊查核先拒絕，合成與使用者資料均不誤刪', async () => {
    const a = (await call('/api/analyze/text', { body: { text: SCAM } })).json
    await env.DB.prepare("UPDATE analysis_records SET is_demo = 1, result_json = '{}' WHERE analysis_id = ?").bind(a.analysis_id).run()
    const h = await adminHeaders()
    await call('/api/admin/demo/seed', { method: 'POST', headers: h })
    const before = await count('analysis_records')
    const cleared = await call('/api/admin/demo/clear', { method: 'POST', headers: h })
    expect(cleared.status).toBe(409)
    expect(cleared.json.detail).toContain('來源待確認')
    expect(await count('analysis_records')).toBe(before)
    // JSON 數字 1 不能冒充 seedDemo 寫入的布林 true。
    await env.DB.prepare('UPDATE analysis_records SET result_json = ? WHERE analysis_id = ?').bind('{"demo":1}', a.analysis_id).run()
    expect((await call('/api/admin/demo/clear', { method: 'POST', headers: h })).status).toBe(409)
    expect(await count('analysis_records')).toBe(before)
  })

  it('清除 DEMO 不可刪掉新使用者查核所連結的原 DEMO 同意', async () => {
    const rid = (await call('/api/consent', { body: { purpose: 'research', status: 'granted' } })).json.research_id
    await call('/api/analyze/text', { body: { text: SCAM, research_id: rid } })
    const h = await adminHeaders()
    await call('/api/admin/demo/seed', { method: 'POST', headers: h })
    expect((await call('/api/admin/demo/clear', { method: 'POST', headers: h })).status).toBe(409)
    expect(await count('consent_records', `research_id = '${rid}' AND consent_status = 'granted'`)).toBe(1)
  })

  it('DEMO 與正式資料隔離；清除測試資料只刪 DEMO', async () => {
    const h = await adminHeaders()
    expect((await call('/api/admin/demo/seed', { method: 'POST', headers: h })).json.participants).toBe(12)
    expect((await call('/api/admin/statistics?dataset=demo', { headers: h })).json.participants).toBe(12)
    expect((await call('/api/admin/statistics?dataset=formal', { headers: h })).json.participants).toBe(0)
    // 正式模式只用已核准案例
    await call('/api/admin/settings', { method: 'PUT', body: { research_mode: 'formal' }, headers: h })
    expect((await call('/api/research/start', { body: { consent_research: true } })).status).toBe(503)
    for (const c of (await call('/api/admin/cases', { headers: h })).json) await call(`/api/admin/cases/${c.case_id}`, { method: 'PATCH', body: { status: 'approved' }, headers: h })
    expect((await call('/api/research/start', { body: { consent_research: true } })).json.is_demo).toBe(false)
    expect((await call('/api/admin/statistics?dataset=formal', { headers: h })).json.participants).toBe(1)
    await call('/api/admin/demo/clear', { method: 'POST', headers: h })
    expect((await call('/api/admin/statistics?dataset=demo', { headers: h })).json.participants).toBe(0)
    expect((await call('/api/admin/statistics?dataset=formal', { headers: h })).json.participants).toBe(1)
  })

  it('系統設定可修改並驗證輸入', async () => {
    const h = await adminHeaders()
    expect((await call('/api/admin/settings', { method: 'PUT', body: { gemini_models: [{ id: 'gemini-9-flash', daily: 20, rpm: 5, media: true }], gemini_daily_limit: 50 }, headers: h })).status).toBe(200)
    expect((await call('/api/admin/settings', { headers: h })).json).toMatchObject({ gemini_models: [{ id: 'gemini-9-flash' }], gemini_daily_limit: 50 })
    expect((await call('/api/admin/settings', { method: 'PUT', body: { gemini_models: [{ id: 'Bad Model!', daily: 1, rpm: 1, media: true }] }, headers: h })).status).toBe(422)
  })

  it('回饋與商業問卷：意願與實際行為分開', async () => {
    const aid = (await call('/api/analyze/text', { body: { text: '請立即匯款到這個帳戶' } })).json.analysis_id
    expect((await call('/api/feedback', { body: { analysis_id: aid, helpful: true, rating: 4 } })).status).toBe(200)
    expect((await call('/api/feedback', { body: { analysis_id: '0'.repeat(32) } })).status).toBe(404)
    // 只在查核頁勾了「B. 同意研究」（沒做研究測驗）的人，也能用自己的研究編號送評價
    const consent = await call('/api/consent', { body: { purpose: 'research', status: 'granted' } })
    const rid = consent.json.research_id
    const checked = await call('/api/analyze/text', { body: { text: SCAM, research_id: rid } })
    expect(checked.json.consent_research).toBe(true)
    expect((await call('/api/feedback', { body: { analysis_id: checked.json.analysis_id, research_id: rid, helpful: true } })).status).toBe(200)
    // 不存在的研究編號仍然拒絕
    expect((await call('/api/feedback', { body: { analysis_id: checked.json.analysis_id, research_id: 'RZZZZZZZZZZZZ', helpful: true } })).status).toBe(404)
    const survey = { respondent_role: 'teacher', product: 'B', perceived_value: 4, most_needed_feature: 'teaching_material', teacher_would_use: true,
      verbal_interest: true, trial_intent: true, payment_intent: false, acceptable_price_range: '1-99' }
    expect((await call('/api/survey', { body: survey })).status).toBe(200)
    const h = await adminHeaders()
    await call('/api/admin/business-events', { body: { product: 'B', event_type: 'actual_trial', count: 2 }, headers: h })
    const b = (await call('/api/admin/statistics?dataset=demo', { headers: h })).json.business.B
    expect(b).toMatchObject({ trial_intent: 1, actual_trial: 2, actual_payment: 0 })
  })

  it('完整備份不含原始投稿', async () => {
    await call('/api/analyze/text', { body: { text: SCAM } })
    const h = await adminHeaders()
    expect((await call('/api/admin/backup.json', { headers: h })).status).not.toBe(200)
    expect((await call('/api/admin/backup.json', { headers: h, body: {} })).status).toBe(422)
    expect((await call('/api/admin/backup.json', { headers: h, body: { password: 'incorrect' } })).status).toBe(403)
    expect(await count('audit_logs', "action = 'backup'")).toBe(0)
    const r = await call('/api/admin/backup.json', { headers: h, body: { password: ADMIN_PASSWORD } })
    expect(r.status).toBe(200)
    expect(Object.keys(r.json.tables)).toContain('research_responses')
    expect(JSON.stringify(r.json)).not.toContain('包裹地址錯誤')
  })
})

describe('保存期限', () => {
  it('過期的暫存紀錄會被清除', async () => {
    const aid = (await call('/api/analyze/text', { body: { text: SCAM } })).json.analysis_id
    await env.DB.prepare("UPDATE analysis_records SET expires_at = '2000-01-01T00:00:00Z' WHERE analysis_id = ?").bind(aid).run()
    expect((await call(`/api/analysis/${aid}`)).status).toBe(404)
    expect(await purgeExpired(env.DB, DEFAULT_SETTINGS)).toBe(1)
    expect(await count('analysis_records', `analysis_id = '${aid}'`)).toBe(0)
  })

  it('超過保存日期清空內容但保留統計', async () => {
    const aid = (await call('/api/analyze/text', { body: { text: SCAM } })).json.analysis_id
    await env.DB.prepare("UPDATE analysis_records SET content_text = '遮蔽後的訊息', content_urls_json = '[\"https://example.com\"]', content_edited = 1 WHERE analysis_id = ?").bind(aid).run()
    const s = { ...DEFAULT_SETTINGS, content_retention_until: '2026-01-01' }
    expect(await clearExpiredContent(env.DB, s, '2026-01-01')).toBe(0)
    expect(await clearExpiredContent(env.DB, s, '2026-01-02')).toBe(1)
    const row = await env.DB.prepare('SELECT content_text, content_urls_json, content_edited, risk_level FROM analysis_records WHERE analysis_id = ?').bind(aid).first<Record<string, unknown>>()
    expect(row?.content_text).toBeNull()
    expect(row?.content_urls_json).toBeNull()
    expect(row?.content_edited).toBe(1)
    expect(row?.risk_level).toBeTruthy()
    expect(await clearExpiredContent(env.DB, s, '2026-01-03')).toBe(0)
  })
})

const CONTENT_ID_OK = 'a'.repeat(32)
const CONTENT_ID_NOCONSENT = 'b'.repeat(32)

async function seedContent(id: string, consent: number) {
  await env.DB.prepare(`INSERT INTO analysis_records (analysis_id, created_at, media_type, source_count, risk_level, risk_tags_json, analysis_status, rule_version,
    external_ai_used, consent_research, consent_secondary_use, is_demo, result_json, content_text, content_urls_json, content_edited)
    VALUES (?, ?, 'text', 0, 'low', '[]', 'completed', 'x', 0, ?, 0, 0, '{}', '原始內容', '["https://a.example/x"]', 0)`)
    .bind(id, new Date().toISOString(), consent).run()
}

const contentRow = (id: string) => env.DB.prepare('SELECT content_text, content_urls_json, content_edited FROM analysis_records WHERE analysis_id = ?').bind(id)
  .first<{ content_text: string | null; content_urls_json: string | null; content_edited: number }>()

describe('後台：已保存訊息內容', () => {
  it('未登入 PATCH／DELETE 回 401', async () => {
    await seedContent(CONTENT_ID_OK, 1)
    expect((await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'PATCH', body: { content_text: 'x' } })).status).toBe(401)
    expect((await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'DELETE' })).status).toBe(401)
  })

  it('列表回傳內容欄位', async () => {
    await seedContent(CONTENT_ID_OK, 1)
    const r = await call('/api/admin/analysis-records?dataset=formal', { headers: await adminHeaders() })
    const rec = (r.json as any[]).find((x) => x.analysis_id === CONTENT_ID_OK) // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(rec).toBeTruthy()
    expect(rec.content_text).toBe('原始內容')
    expect(rec.content_urls).toEqual(['https://a.example/x'])
    expect(rec.content_edited).toBe(false)
  })

  it('PATCH 會遮蔽、標記已編輯並寫稽核', async () => {
    await seedContent(CONTENT_ID_OK, 1)
    const h = await adminHeaders()
    const r = await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'PATCH', headers: h, body: { content_text: '改成 王小明先生 的帳號 0912345678' } })
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ updated: true })
    const d = await contentRow(CONTENT_ID_OK)
    expect(d!.content_text).toBe('改成 [姓名]先生 的帳號 [手機]')
    expect(d!.content_edited).toBe(1)
    const log = await env.DB.prepare("SELECT target, detail FROM audit_logs WHERE action = 'edit_content' ORDER BY rowid DESC LIMIT 1").first<{ target: string; detail: string | null }>()
    expect(log!.target).toBe(CONTENT_ID_OK)
    expect(log!.detail ?? '').not.toContain('王小明')
  })

  it('PATCH 超過 4000 字回 422；格式不符或找不到回 404', async () => {
    await seedContent(CONTENT_ID_OK, 1)
    const h = await adminHeaders()
    expect((await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'PATCH', headers: h, body: { content_text: 'a'.repeat(4001) } })).status).toBe(422)
    expect((await call('/api/admin/analysis-records/bad-id/content', { method: 'PATCH', headers: h, body: { content_text: 'x' } })).status).toBe(404)
    expect((await call(`/api/admin/analysis-records/${'c'.repeat(32)}/content`, { method: 'PATCH', headers: h, body: { content_text: 'x' } })).status).toBe(404)
  })

  it('未同意研究的紀錄視同找不到', async () => {
    await seedContent(CONTENT_ID_NOCONSENT, 0)
    const h = await adminHeaders()
    expect((await call(`/api/admin/analysis-records/${CONTENT_ID_NOCONSENT}/content`, { method: 'PATCH', headers: h, body: { content_text: 'x' } })).status).toBe(404)
    expect((await call(`/api/admin/analysis-records/${CONTENT_ID_NOCONSENT}/content`, { method: 'DELETE', headers: h })).status).toBe(404)
    expect((await contentRow(CONTENT_ID_NOCONSENT))!.content_text).toBe('原始內容')
  })

  it('DELETE 清空兩個內容欄位', async () => {
    await seedContent(CONTENT_ID_OK, 1)
    const r = await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'DELETE', headers: await adminHeaders() })
    expect(r.json).toEqual({ deleted: true })
    const d = await contentRow(CONTENT_ID_OK)
    expect(d!.content_text).toBeNull()
    expect(d!.content_urls_json).toBeNull()
  })

  it('保存日期設定：合法可存取、格式錯誤 422', async () => {
    const h = await adminHeaders()
    expect((await call('/api/admin/settings', { method: 'PUT', headers: h, body: { content_retention_until: '2027-06-30' } })).status).toBe(200)
    expect((await call('/api/admin/settings', { headers: h })).json.content_retention_until).toBe('2027-06-30')
    expect((await call('/api/admin/settings', { method: 'PUT', headers: h, body: { content_retention_until: '2027/06/30' } })).status).toBe(422)
  })

  it('保存日期必須真實存在且介於今天到 10 年後', async () => {
    const h = await adminHeaders()
    const day = (offsetYears: number, offsetDays = 0) => {
      const d = new Date(Date.now() + offsetDays * 86_400_000)
      d.setUTCFullYear(d.getUTCFullYear() + offsetYears)
      return d.toISOString().slice(0, 10)
    }
    for (const bad of ['2027-13-45', '0000-00-00', '9999-99-99', day(0, -1), day(11)]) {
      const r = await call('/api/admin/settings', { method: 'PUT', headers: h, body: { content_retention_until: bad } })
      expect(r.status, bad).toBe(422)
    }
    expect((await call('/api/admin/settings', { method: 'PUT', headers: h, body: { content_retention_until: day(0) } })).status).toBe(200)
  })

  it('無效 Bearer token 對 PATCH／DELETE 回 401', async () => {
    await seedContent(CONTENT_ID_OK, 1)
    const headers = { Authorization: 'Bearer invalid' }
    expect((await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'PATCH', headers, body: { content_text: 'x' } })).status).toBe(401)
    expect((await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'DELETE', headers })).status).toBe(401)
  })

  it('已刪除的內容不能被 PATCH 寫回', async () => {
    await seedContent(CONTENT_ID_OK, 1)
    const h = await adminHeaders()
    await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'DELETE', headers: h })
    expect((await call(`/api/admin/analysis-records/${CONTENT_ID_OK}/content`, { method: 'PATCH', headers: h, body: { content_text: '寫回' } })).status).toBe(404)
    expect((await contentRow(CONTENT_ID_OK))!.content_text).toBeNull()
  })
})
