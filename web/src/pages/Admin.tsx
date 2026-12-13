import { Disclosure } from '../components/Disclosure'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, formatTime, postJson } from '../api'
import { Alert, Section, Spinner } from '../components/ui'
import { AdminAiQuota } from '../components/AdminAiQuota'
import { AdminUsageCalibration } from '../components/AdminUsageCalibration'
import { AdminAiErrors } from '../components/AdminAiErrors'
import { BackupAiTest } from '../components/BackupAiTest'
import { BackupModelPicker } from '../components/BackupModelPicker'
import { GameQuestions } from '../components/GameQuestions'
import { opinionTopics, type OpinionTopic } from '../../shared/result-opinion'
import { buildWorkbook, downloadBlob, type ExportData } from '../excel'
import { buildUploadChunks, parseCsvFiles, TW165_DATASETS } from '../tw165'

const TOKEN_KEY = 'scamcheck_admin_token'
const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) } catch { return null } }
type Dataset = 'formal' | 'demo'
type Tab = 'overview' | 'records' | 'cases' | 'patterns' | 'business' | 'data' | 'settings' | 'game'

/* eslint-disable @typescript-eslint/no-explicit-any */
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '無資料' : `${(v * 100).toFixed(1)}%`)
const CATEGORIES = ['', 'ignored_link', 'trusted_authority', 'greed', 'fear', 'trusted_acquaintance', 'over_trust_system', 'over_suspicion', 'careless', 'other']
const CAT_ZH: Record<string, string> = { '': '未分類', ignored_link: '忽略連結', trusted_authority: '信任權威', greed: '貪心', fear: '恐懼', trusted_acquaintance: '信任熟人',
  over_trust_system: '過度信任系統', over_suspicion: '過度懷疑', careless: '粗心', other: '其他' }

export default function Admin() {
  const [token, setToken] = useState<string | null>(getToken())
  const [tab, setTab] = useState<Tab>('overview')
  // 預設看「使用者查核／正式研究」：一般查核都在這裡，避免誤匯出只有舊測試的 DEMO
  const [dataset, setDataset] = useState<Dataset>('formal')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const call = useCallback(async <T,>(path: string, init: RequestInit = {}): Promise<T | null> => {
    setError(null)
    try {
      return await api<T>(path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } })
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { sessionStorage.removeItem(TOKEN_KEY); setToken(null) }
      setError(e instanceof ApiError ? e.message : '操作失敗')
      return null
    }
  }, [token])

  if (!token) return <Login onLogin={(t) => { sessionStorage.setItem(TOKEN_KEY, t); setToken(t) }} />

  const logout = async () => {
    if (await call('/api/admin/logout', { method: 'POST' })) {
      sessionStorage.removeItem(TOKEN_KEY)
      setToken(null)
      setNotice(null)
      setTab('overview')
    }
  }

  const tabs: [Tab, string][] = [['overview', '總覽與統計'], ['records', '研究紀錄'], ['cases', '案例管理'], ['patterns', '風險模式審核'], ['business', '商業指標'], ['data', '匯出與資料管理'], ['settings', '系統設定'], ['game', '遊戲題庫']]
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1>管理員</h1>
        <button className="btn-secondary" onClick={logout}>登出</button>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist">
        {tabs.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'btn-primary' : 'btn-secondary'} onClick={() => setTab(t)}>{l}</button>)}
      </div>
      <label className="flex items-center gap-2 text-sm">資料集：
        <select className="input min-h-11 w-auto" value={dataset} onChange={(e) => setDataset(e.target.value as Dataset)}>
          <option value="formal">使用者查核／正式研究（一般查核都在這裡）</option><option value="demo">DEMO／舊查核待確認（10/23 以前的測試）</option>
        </select>
      </label>
      <p className="text-sm text-slate-600">一般查核與前後測研究模式分開管理。舊查核維持原分類，DEMO 中可能包含使用者紀錄，請看每筆來源；尚未確認前不要清除。</p>
      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      {tab === 'overview' && <Overview call={call} dataset={dataset} />}
      {tab === 'records' && <Records call={call} dataset={dataset} />}
      {tab === 'cases' && <Cases call={call} />}
      {tab === 'game' && <GameQuestions call={call} />}
      {tab === 'patterns' && <Patterns call={call} />}
      {tab === 'business' && <Business call={call} dataset={dataset} onDone={setNotice} />}
      {tab === 'data' && <DataTools token={token} call={call} dataset={dataset} onDone={setNotice} onError={setError} />}
      {tab === 'settings' && <>
        <AdminUsageCalibration call={call} />
        <AdminAiErrors call={call} />
        <AdminAiQuota call={call} />
        <SettingsTab call={call} onDone={setNotice} />
      </>}
    </div>
  )
}

type Call = <T>(path: string, init?: RequestInit) => Promise<T | null>

function Login({ onLogin }: { onLogin: (t: string) => void }) {
  const [p, setP] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    try { onLogin((await postJson<{ token: string }>('/api/admin/login', { password: p })).token) } catch (x) { setErr(x instanceof ApiError ? x.message : '登入失敗') }
  }
  return (
    <form className="card mx-auto max-w-sm space-y-3" onSubmit={submit}>
      <h1>管理員登入</h1>
      <p className="text-sm text-slate-600">密碼是在 Cloudflare 後台設定的 ADMIN_PASSWORD。</p>
      <label className="block"><span className="label">密碼</span><input className="input" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} /></label>
      {err && <Alert kind="error">{err}</Alert>}
      <button className="btn-primary w-full" disabled={!p}>登入</button>
    </form>
  )
}

function useLoad<T>(call: Call, path: string) {
  const [data, setData] = useState<T | null>(null)
  const reload = useCallback(() => { call<T>(path).then(setData) }, [call, path])
  useEffect(reload, [reload])
  return { data, reload }
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{label}</p><p className="text-xl font-semibold">{value}</p></div>
}

function Overview({ call, dataset }: { call: Call; dataset: Dataset }) {
  const { data: s } = useLoad<any>(call, `/api/admin/statistics?dataset=${dataset}`)
  if (!s) return <Spinner label="載入統計…" />
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="已同意研究的分析紀錄" value={s.analysis_records} /><Stat label="研究參與者" value={s.participants} />
        <Stat label="有效樣本（完成前後測）" value={s.valid_samples} /><Stat label="查核成功率" value={pct(s.source_check.success_rate)} />
        <Stat label="判斷正確率" value={pct(s.judgement.accuracy)} /><Stat label="誤判（正常→詐騙）" value={s.judgement.false_positive} />
        <Stat label="漏判（詐騙→正常）" value={s.judgement.false_negative} /><Stat label="回饋數" value={s.feedback.count} />
      </div>
      <Section title="各組前後測">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead><tr className="border-b"><th className="py-2">組別</th><th>人數</th><th>有效樣本</th><th>前測正確率</th><th>後測正確率</th><th>差異</th><th>看輔助後改變決策</th></tr></thead>
            <tbody>{Object.entries(s.groups).map(([g, v]: [string, any]) => (
              <tr key={g} className="border-b"><td className="py-2">{g} 組（{g === 'A' ? '一般防詐資訊' : '網站風險解釋'}）</td><td>{v.participants}</td><td>{v.valid_samples}</td>
                <td>{pct(v.pre_accuracy)}</td><td>{pct(v.post_accuracy)}</td><td>{pct(v.accuracy_change)}</td><td>{v.decision_changed_after_assist}</td></tr>))}</tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">便利樣本結果不能代表全臺灣青少年；樣本數小時差異可能只是隨機波動。</p>
      </Section>
      <Section title="常見風險特徵次數">
        {Object.keys(s.risk_tag_counts).length === 0 ? <p className="text-sm text-slate-600">尚無資料</p> : (
          <ul className="space-y-1 text-sm">{Object.entries(s.risk_tag_counts).map(([k, v]) => <li key={k} className="flex justify-between border-b py-1"><span>{k}</span><span>{v as number}</span></li>)}</ul>
        )}
      </Section>
    </div>
  )
}

function Records({ call, dataset }: { call: Call; dataset: Dataset }) {
  const { data: rows, reload } = useLoad<any[]>(call, `/api/admin/responses?dataset=${dataset}`)
  const { data: analyses, reload: reloadAnalyses } = useLoad<any[]>(call, `/api/admin/analysis-records?dataset=${dataset}`)
  const setCat = async (id: string, v: string) => { await call(`/api/admin/responses/${id}`, { method: 'PATCH', body: JSON.stringify({ researcher_category: v || null }) }); reload() }
  if (!rows || !analyses) return <Spinner label="載入紀錄…" />
  return (
    <div className="space-y-4">
      <Section title={`研究作答（最近 ${rows.length} 筆）`}>
        <p className="text-xs text-slate-500">「自述理由」由參與者選擇；「研究者分類」由研究團隊人工判斷，兩者分開儲存。</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead><tr className="border-b"><th className="py-2">研究編號</th><th>組</th><th>階段</th><th>判斷</th><th>正確</th><th>錯誤類型</th><th>自述理由</th><th>研究者分類</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.response_id} className="border-b"><td className="py-1 font-mono text-xs">{r.research_id}</td><td>{r.group}</td><td>{r.phase}</td><td>{r.user_decision}</td>
                <td>{r.correctness === null ? '—' : r.correctness ? '✓' : '✗'}</td><td>{r.error_type ?? ''}</td><td>{r.decision_reason_code}</td>
                <td><select aria-label="研究者分類" className="input min-h-9 py-1 text-xs" value={r.researcher_category ?? ''} onChange={(e) => setCat(r.response_id, e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{CAT_ZH[c]}</option>)}</select></td></tr>))}</tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="text-sm text-slate-600">尚無資料</p>}
      </Section>
      <Section title={`已同意研究的分析紀錄（最近 ${analyses.length} 筆）`}>
        <p className="text-xs text-slate-500">內容為已遮蔽個資的版本，超過「訊息內容保存到」日期會自動清空。可疑網址只顯示文字，請勿直接開啟。</p>
        <ul className="space-y-2 text-sm">{analyses.map((a) => <AnalysisItem key={a.analysis_id} a={a} call={call} onChanged={reloadAnalyses} />)}</ul>
        {analyses.length === 0 && <p className="text-sm text-slate-600">尚無資料</p>}
      </Section>
    </div>
  )
}

function AnalysisItem({ a, call, onChanged }: { a: any; call: Call; onChanged: () => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const hasContent = typeof a.content_text === 'string'
  const startEdit = () => { setText(a.content_text ?? ''); setEditing(true) }
  const saveEdit = async () => {
    setBusy(true)
    const r = await call(`/api/admin/analysis-records/${a.analysis_id}/content`, { method: 'PATCH', body: JSON.stringify({ content_text: text }) })
    setBusy(false)
    if (r) { setEditing(false); onChanged() }
  }
  const remove = async () => {
    if (!window.confirm('確定刪除這筆訊息內容？刪除後無法復原。')) return
    setBusy(true)
    const r = await call(`/api/admin/analysis-records/${a.analysis_id}/content`, { method: 'DELETE' })
    setBusy(false)
    if (r) { setEditing(false); onChanged() }
  }
  return (
    <li className="space-y-1 border-b py-2">
      <div className="flex flex-wrap justify-between gap-2">
        <span>{formatTime(a.created_at)} · {a.media_type} · {a.origin_label}</span>
        <span className="break-words">綜合 {a.final_level ?? a.risk_level}・規則 {a.risk_level}（{a.risk_score ?? '—'}）{a.risk_tags.join(', ')}</span>
      </div>
      {hasContent ? (
        <Disclosure className="rounded-lg bg-slate-50 p-2">
          <summary className="cursor-pointer">訊息內容{a.content_edited ? '（已人工編輯）' : ''}</summary>
          <p className="mt-1 whitespace-pre-wrap break-words">{a.content_text}</p>
          {a.content_urls.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs">{a.content_urls.map((u: string, i: number) => <li key={i}>網址：<code className="break-all">{u}</code></li>)}</ul>
          )}
        </Disclosure>
      ) : <p className="text-xs text-slate-500">未保存內容</p>}
      {hasContent && !editing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" disabled={busy} onClick={startEdit}>編輯遮蔽</button>
          <button type="button" className="btn-danger" disabled={busy} onClick={remove}>刪除內容</button>
        </div>
      )}
      {editing && (
        <div className="space-y-2">
          <textarea aria-label="編輯訊息內容" className="input min-h-32 break-words" maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
          <p className="text-xs text-slate-500">編輯只會改文字內容；網址清單要用「刪除內容」一起清除。</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy || !text.trim()} onClick={saveEdit}>儲存編輯</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => setEditing(false)}>取消</button>
          </div>
        </div>
      )}
    </li>
  )
}

function Cases({ call }: { call: Call }) {
  const { data: cases, reload } = useLoad<any[]>(call, '/api/admin/cases')
  const [f, setF] = useState({ title: '', simulated_content: '', verified_label: 'scam', label_basis: '', difficulty: 'easy', category: '' })
  const review = async (id: string, status: string) => { await call(`/api/admin/cases/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); reload() }
  const create = async (e: FormEvent) => { e.preventDefault(); if (await call('/api/admin/cases', { method: 'POST', body: JSON.stringify(f) })) { setF({ ...f, title: '', simulated_content: '', label_basis: '' }); reload() } }
  if (!cases) return <Spinner label="載入案例…" />
  return (
    <div className="space-y-4">
      <Alert kind="warn">正式研究只會使用「已核准」的案例；案例需為自行撰寫或已取得授權的內容，不可放入真實個資。</Alert>
      {cases.map((c) => (
        <div key={c.case_id} className="card space-y-2">
          <div className="flex flex-wrap items-center gap-2"><strong>{c.title}</strong>
            <span className="pill bg-slate-100">{c.difficulty}</span><span className="pill bg-slate-100">{c.verified_label === 'scam' ? '詐騙' : '正常'}</span>
            <span className={`pill ${c.reviewer_status === 'approved' ? 'bg-emerald-100 text-emerald-800' : c.reviewer_status === 'rejected' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}`}>{c.reviewer_status}</span></div>
          <p className="break-words text-sm">{c.simulated_content}</p>
          <p className="text-xs text-slate-500">判定依據：{c.label_basis}</p>
          <div className="flex gap-2"><button className="btn-secondary" onClick={() => review(c.case_id, 'approved')}>核准</button><button className="btn-secondary" onClick={() => review(c.case_id, 'rejected')}>退回</button><button className="btn-secondary" onClick={() => review(c.case_id, 'pending')}>改為待審</button></div>
        </div>
      ))}
      <Section title="新增模擬案例">
        <form className="space-y-2" onSubmit={create}>
          <input className="input" placeholder="標題" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required />
          <textarea className="input min-h-24" placeholder="模擬內容（自行撰寫）" value={f.simulated_content} onChange={(e) => setF({ ...f, simulated_content: e.target.value })} required />
          <input className="input" placeholder="判定依據與來源" value={f.label_basis} onChange={(e) => setF({ ...f, label_basis: e.target.value })} required />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select className="input min-h-11" value={f.verified_label} onChange={(e) => setF({ ...f, verified_label: e.target.value })}><option value="scam">詐騙</option><option value="legit">正常</option></select>
            <select className="input min-h-11" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })}><option value="easy">easy</option><option value="medium">medium</option><option value="hard">hard</option></select>
            <input className="input" placeholder="類別，如：假投資" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} required />
          </div>
          <button className="btn-primary">新增（預設待審）</button>
        </form>
      </Section>
    </div>
  )
}

function Patterns({ call }: { call: Call }) {
  const { data, reload } = useLoad<any[]>(call, '/api/admin/patterns')
  const review = async (id: string, s: string) => { await call(`/api/admin/patterns/${id}`, { method: 'PATCH', body: JSON.stringify({ human_review_status: s, verification_status: s === 'approved' ? 'verified' : 'draft' }) }); reload() }
  if (!data) return <Spinner label="載入…" />
  return (
    <div className="space-y-2">
      {data.map((p) => (
        <div key={p.pattern_id} className="card space-y-1 text-sm">
          <p><strong>{p.scam_category}</strong>（{p.psychological_trigger}）<span className="pill ml-2 bg-slate-100">審核：{p.human_review_status}</span><span className="pill ml-1 bg-slate-100">驗證：{p.verification_status}</span></p>
          <p>指標：{p.risk_indicators}</p><p>防範：{p.prevention_method}</p><p className="text-xs text-slate-500">來源：{p.evidence_source} · 授權：{p.source_license}</p>
          <div className="flex gap-2"><button className="btn-secondary" onClick={() => review(p.pattern_id, 'approved')}>核准</button><button className="btn-secondary" onClick={() => review(p.pattern_id, 'rejected')}>退回</button></div>
        </div>
      ))}
    </div>
  )
}

function Business({ call, dataset, onDone }: { call: Call; dataset: Dataset; onDone: (s: string) => void }) {
  const { data: s, reload } = useLoad<any>(call, `/api/admin/statistics?dataset=${dataset}`)
  const [ev, setEv] = useState({ product: 'A', event_type: 'actual_trial', count: '1' })
  const add = async (e: FormEvent) => { e.preventDefault(); if (await call('/api/admin/business-events', { method: 'POST', body: JSON.stringify({ ...ev, count: Number(ev.count) }) })) { onDone('已登錄行為紀錄'); reload() } }
  if (!s) return <Spinner label="載入…" />
  const cols: [string, string][] = [['survey_responses', '問卷數'], ['avg_perceived_value', '平均價值'], ['verbal_interest', '口頭興趣'], ['trial_intent', '試用意願'], ['actual_trial', '實際試用'], ['payment_intent', '付款意願'], ['actual_payment', '實際付款']]
  return (
    <div className="space-y-4">
      <Section title="五種需求指標（分開統計）">
        <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm">
          <thead><tr className="border-b"><th className="py-2">產品</th>{cols.map(([, l]) => <th key={l}>{l}</th>)}</tr></thead>
          <tbody>{Object.entries(s.business).map(([p, v]: [string, any]) => <tr key={p} className="border-b"><td className="py-2">{p}</td>{cols.map(([k]) => <td key={k}>{v[k] ?? '無資料'}</td>)}</tr>)}</tbody>
        </table></div>
        <p className="text-xs text-slate-500">「願意購買」是自述意願，不等於營收；實際試用與實際付款由研究團隊依真實行為登錄。</p>
      </Section>
      <Section title="登錄實際行為">
        <form className="grid gap-2 sm:grid-cols-4" onSubmit={add}>
          <select className="input min-h-11" value={ev.product} onChange={(e) => setEv({ ...ev, product: e.target.value })}><option>A</option><option>B</option><option>C</option></select>
          <select className="input min-h-11" value={ev.event_type} onChange={(e) => setEv({ ...ev, event_type: e.target.value })}><option value="actual_trial">實際試用</option><option value="actual_payment">實際付款</option></select>
          <input className="input" type="number" min={1} value={ev.count} onChange={(e) => setEv({ ...ev, count: e.target.value })} aria-label="次數" />
          <button className="btn-primary">登錄</button>
        </form>
      </Section>
    </div>
  )
}

function AiTest({ call }: { call: Call }) {
  const [r, setR] = useState<{ ok: boolean; model: string; reply?: string; message?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); setR(await call('/api/admin/ai/test', { method: 'POST' })); setBusy(false) }
  return (
    <Section title="Gemini AI 連線測試">
      <p className="text-sm">檢查 Cloudflare 後台的 GEMINI_API_KEY 與「系統設定」中的模型名稱是否正確（會使用一次極少量的額度）。</p>
      {busy ? <Spinner label="測試中…" /> : <button className="btn-secondary" onClick={run}>測試 Gemini 連線</button>}
      {r && (r.ok ? <Alert kind="success">連線成功（模型 {r.model}）。</Alert> : <Alert kind="error">連線失敗（模型 {r.model}）：{r.message}</Alert>)}
    </Section>
  )
}

function DataTools({ token, call, dataset, onDone, onError }: { token: string; call: Call; dataset: Dataset; onDone: (s: string) => void; onError: (s: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmBackup, setConfirmBackup] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const { data: logs, reload } = useLoad<any[]>(call, '/api/admin/audit-logs')
  const day = new Date().toISOString().slice(0, 10)
  // 匯出區自己選資料集；「全選」= 兩個資料集各下載一個檔案（DEMO 與正式不能混在同一檔）
  const [pick, setPick] = useState<Dataset | 'all'>(dataset)
  const { data: formalRows } = useLoad<any[]>(call, '/api/admin/analysis-records?dataset=formal')
  const { data: demoRows } = useLoad<any[]>(call, '/api/admin/analysis-records?dataset=demo')
  const info = (rows: any[] | null | undefined) =>
    !rows ? '讀取中…' : rows.length === 0 ? '0 筆' : `${rows.length >= 200 ? '200 筆以上' : `${rows.length} 筆`}，最新 ${formatTime(rows[0].created_at)}`
  const count = (rows: any[] | null | undefined) => rows?.length ?? 0
  const total = pick === 'all' ? count(formalRows) + count(demoRows) : count(pick === 'formal' ? formalRows : demoRows)
  const exportExcel = async () => {
    const targets: Dataset[] = pick === 'all' ? ['formal', 'demo'] : [pick]
    setBusy('產生 Excel 中…')
    try {
      for (const ds of targets) {
        const data = await call<ExportData>(`/api/admin/export-data?dataset=${ds}`)
        if (!data) return
        downloadBlob(await buildWorkbook(data), `識詐數據庫_${ds === 'demo' ? 'DEMO' : '正式'}_${day}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      }
      onDone(targets.length > 1 ? '已匯出 2 個 Excel 檔（正式、DEMO 各一）' : '已匯出 Excel')
      reload()
    } catch (e) { onError(e instanceof Error ? e.message : '匯出失敗，請重新整理後再試一次。') } finally { setBusy(null) }
  }
  const choices: [Dataset | 'all', string, string][] = [
    ['formal', '使用者查核／正式研究', `一般查核都在這裡：${info(formalRows)}`],
    ['demo', 'DEMO／舊查核待確認', `10/23 以前的測試：${info(demoRows)}`],
    ['all', '全選', '兩個都匯出，會下載 2 個檔案'],
  ]
  const backup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('password')
    event.currentTarget.reset()
    onError('')
    onDone('')
    setBusy('產生備份中…')
    try {
      const r = await fetch('/api/admin/backup.json', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? '備份失敗')
      downloadBlob(await r.blob(), `識詐數據庫_完整備份_${day}.json`, 'application/json')
      onDone('已下載完整備份')
      setConfirmBackup(false)
      reload()
    } catch (e) { onError(e instanceof Error ? e.message : '備份失敗') } finally { setBusy(null) }
  }
  const seed = async () => { const r = await call<any>('/api/admin/demo/seed', { method: 'POST' }); if (r) { onDone(`已建立 ${r.participants} 位 DEMO 參與者的合成資料`); reload() } }
  const clear = async () => { setConfirmClear(false); if (await call('/api/admin/demo/clear', { method: 'POST' })) { onDone('已清除所有 DEMO 測試資料（正式資料不受影響）'); reload() } }
  return (
    <div className="space-y-4">
      <Section title="匯出研究資料">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">要匯出哪個資料集？（只含有同意研究的紀錄）</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {choices.map(([v, label, desc]) => (
              <label key={v} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border-2 p-3 ${pick === v ? 'border-teal-600 bg-teal-50' : 'border-slate-300'}`}>
                <input type="radio" name="export-dataset" className="mt-1 h-5 w-5" checked={pick === v} onChange={() => setPick(v)} />
                <span className="min-w-0 break-words"><span className="block font-medium">{label}</span><span className="block text-xs text-slate-600">{desc}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-sm text-slate-600">先看第一頁「查核摘要」：訊息內容（遮蔽後）、可疑網址、多嚴重、AI 的判斷（標示 Gemini 或備援 AI）、問題與建議；11/12 以前的紀錄沒有保存訊息內容。公開或製作教材前，仍須人工檢查並確認同意範圍。</p>
        {busy ? <Spinner label={busy} /> : (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button className="btn-primary" onClick={exportExcel}>匯出研究資料（.xlsx，將匯出 {total >= 200 ? '200 筆以上' : `${total} 筆`}查核及各項研究資料）</button>
            {!confirmBackup && <button className="btn-secondary" onClick={() => setConfirmBackup(true)}>下載完整備份（.json）</button>}
          </div>
        )}
        {confirmBackup && !busy && <form onSubmit={backup} className="space-y-2">
          <label className="label">請再次輸入管理密碼以下載完整備份
            <input autoFocus required name="password" type="password" autoComplete="current-password" className="input mt-1" maxLength={200} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" type="submit">確認並下載 JSON</button>
            <button className="btn-secondary" type="button" onClick={() => setConfirmBackup(false)}>取消</button>
          </div>
        </form>}
        <p className="text-xs text-slate-500">完整備份包含研究與管理資料，每次下載都需要重新驗證管理密碼。</p>
      </Section>
      <AiTest call={call} />
      <BackupAiTest call={call} />
      <Section title="測試資料">
        <p className="text-sm">合成資料一律標示為 DEMO，不會混入正式資料。</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <button className="btn-secondary" onClick={seed}>建立 DEMO 合成資料</button>
          {confirmClear ? (<><button className="btn-danger" onClick={clear}>確定清除所有 DEMO 資料</button><button className="btn-secondary" onClick={() => setConfirmClear(false)}>取消</button></>)
            : <button className="btn-danger" onClick={() => setConfirmClear(true)}>清除測試資料</button>}
        </div>
      </Section>
      <Tw165Updater call={call} onDone={onDone} onError={onError} />
      <Section title="操作紀錄（最近 100 筆）">
        <ul className="max-h-72 space-y-1 overflow-y-auto text-xs">{logs?.map((l, i) => <li key={i} className="border-b py-1">{formatTime(l.created_at)} · {l.actor} · {l.action} {l.target ?? ''} {l.detail ?? ''}</li>)}</ul>
      </Section>
    </div>
  )
}

function SettingsTab({ call, onDone }: { call: Call; onDone: (s: string) => void }) {
  const { data, reload } = useLoad<any>(call, '/api/admin/settings')
  const [opinions, setOpinions] = useState<{topic: OpinionTopic; suggestion: string; submitted_day: string}[] | null>(null)
  const [f, setF] = useState<any>(null)
  const [confirmFormal, setConfirmFormal] = useState(false)
  useEffect(() => { if (data) setF({ ...data, content_retention_until: data.content_retention_until ?? '', models_text: modelsToText(data.gemini_models ?? []) }) }, [data])
  const [available, setAvailable] = useState<{ id: string; name: string }[] | null>(null)
  const listModels = async () => { const r = await call<{ models: { id: string; name: string }[] }>('/api/admin/ai/models'); if (r) setAvailable(r.models) }
  if (!f) return <Spinner label="載入設定…" />
  const save = async () => {
    if (f.research_mode === 'formal' && data.research_mode !== 'formal' && !confirmFormal) return setConfirmFormal(true)
    const body = { research_mode: f.research_mode, research_group_mode: f.research_group_mode, research_collection_enabled: f.research_collection_enabled,
      opinion_deadline: f.opinion_deadline ?? '', opinion_keep_until: f.opinion_keep_until ?? '',
      gemini_models: parseModels(f.models_text), gemini_daily_limit: Number(f.gemini_daily_limit), backup_models: f.backup_models ?? [],
      cofacts_enabled: Boolean(f.cofacts_enabled), cofacts_daily_limit: Number(f.cofacts_daily_limit),
      google_daily_limit: Number(f.google_daily_limit), virustotal_daily_limit: Number(f.virustotal_daily_limit),
      // 只有改過日期才送出，避免日期過期後存其他設定被擋下
      ...(f.content_retention_until !== (data.content_retention_until ?? '') ? { content_retention_until: f.content_retention_until } : {}) }
    if (await call('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) })) { setConfirmFormal(false); onDone('設定已儲存，立即生效'); reload() }
  }
  const set = (k: string, v: unknown) => setF({ ...f, [k]: v })
  return (
    <div className="space-y-4">
      <Section title="研究設定">
        <label className="block"><span className="label">研究模式</span>
          <select className="input min-h-11" value={f.research_mode} onChange={(e) => set('research_mode', e.target.value)}>
            <option value="simulation">模擬（DEMO，預設）</option><option value="formal">正式（須學校審查核准後才可使用）</option>
          </select></label>
        <label className="block"><span className="label">分組方式</span>
          <select className="input min-h-11" value={f.research_group_mode} onChange={(e) => set('research_group_mode', e.target.value)}>
            <option value="balanced">自動平衡 A／B 組</option><option value="A">全部 A 組（一般防詐資訊）</option><option value="B">全部 B 組（網站風險解釋）</option>
          </select></label>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={f.research_collection_enabled} onChange={(e) => set('research_collection_enabled', e.target.checked)} />蒐集研究資料（研究結束後取消勾選）</label>
        <label className="block"><span className="label">訊息內容保存到</span>
          <input className="input" type="date" value={f.content_retention_until} onChange={(e) => set('content_retention_until', e.target.value)} /></label>
        <p className="text-xs text-slate-500">超過這個日期，已保存的（遮蔽後）訊息內容會自動清空；日期須介於今天到 10 年內。</p>
      </Section>
      <Section title="結果頁改善意見">
        <label className="block">收件截止日（臺灣時間，留空即關閉）
          <input className="input" type="date" value={f.opinion_deadline ?? ''} onChange={e => set('opinion_deadline', e.target.value)} /></label>
        <label className="block">新回覆保存到
          <input className="input" type="date" min={f.opinion_deadline || undefined} value={f.opinion_keep_until ?? ''} onChange={e => set('opinion_keep_until', e.target.value)} /></label>
        <button className="btn-secondary" onClick={async () => setOpinions(await call('/api/admin/result-opinions'))}>查看最近 200 則意見</button>
        {opinions && (opinions.length ? <ul className="space-y-2">{opinions.map((row,i) => <li key={i} className="break-words"><strong>{opinionTopics[row.topic]}</strong> · {row.submitted_day}<p>{row.suggestion || '未填簡答'}</p></li>)}</ul> : <p>尚無保存中的意見。</p>)}
      </Section>
      <Section title="AI 與外部查詢">
        <label className="block"><span className="label">AI 模型順序（用完一個自動換下一個）</span>
          <textarea className="input min-h-40 font-mono text-sm" value={f.models_text} onChange={(e) => set('models_text', e.target.value)} /></label>
        <p className="text-xs text-slate-500">每行一個：「模型代號 每日次數 每分鐘次數」，只能分析文字的模型在最後加「文字」。次數請依 Google AI Studio 額度頁（ai.dev/rate-limit）填寫。</p>
        <button type="button" className="btn-secondary" onClick={listModels}>列出這把金鑰可用的模型代號</button>
        {available && <p className="max-h-40 overflow-y-auto break-words rounded-lg bg-slate-50 p-2 font-mono text-xs">{available.map((m) => m.id).join('、') || '沒有可用模型'}</p>}
        <p className="text-xs text-slate-500">Google 推出新模型時改這裡即可，例如 gemini-3.8-flash。金鑰在 Cloudflare 後台的 GEMINI_API_KEY 設定。</p>
        <BackupModelPicker call={call} value={f.backup_models ?? []} onChange={(v) => set('backup_models', v)} />
        <label className="block"><span className="label">AI 每日總上限（所有模型合計，次）</span><input className="input" type="number" min={0} value={f.gemini_daily_limit} onChange={(e) => set('gemini_daily_limit', e.target.value)} /></label>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={f.cofacts_enabled} onChange={(e) => set('cofacts_enabled', e.target.checked)} />啟用 Cofacts 查核比對（公開 API，不需要憑證）</label>
        <label className="block"><span className="label">Cofacts 每日上限（次）</span><input className="input" type="number" min={0} value={f.cofacts_daily_limit} onChange={(e) => set('cofacts_daily_limit', e.target.value)} /></label>
        <label className="block"><span className="label">Google 每日上限（次，安全瀏覽與事實查核各自計算）</span><input className="input" type="number" min={0} value={f.google_daily_limit} onChange={(e) => set('google_daily_limit', e.target.value)} /></label>
        <label className="block"><span className="label">VirusTotal 每日上限（次，免費版最多 500）</span><input className="input" type="number" min={0} max={500} value={f.virustotal_daily_limit} onChange={(e) => set('virustotal_daily_limit', e.target.value)} /></label>
        <p className="text-xs text-slate-500">Google 與 VirusTotal 的金鑰在 Cloudflare 後台設定：GOOGLE_CLOUD_API_KEY、VIRUSTOTAL_API_KEY（類型選「秘密」）。沒設定時查核頁不會顯示這兩個選項。</p>
      </Section>
      {confirmFormal && <Alert kind="warn">切換到正式模式前，請確認已通過學校審查、取得法定代理人同意，並已核准研究案例。確定請再按一次「儲存設定」。</Alert>}
      <button className="btn-primary" onClick={save}>儲存設定</button>
    </div>
  )
}

/** 165 涉詐網站名單：下載政府 CSV → 選檔 → 在瀏覽器整理後上傳 */
function Tw165Updater({ call, onDone, onError }: { call: Call; onDone: (s: string) => void; onError: (s: string) => void }) {
  const [meta, setMeta] = useState<{ available: boolean; origin?: string; updated_at: string | null; count: number } | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(() => { api<{ modes: { tw165: typeof meta } }>('/api/health').then((h) => setMeta(h.modes.tw165)).catch(() => setMeta(null)) }, [])
  useEffect(load, [load])
  const days = meta?.updated_at ? Math.floor((Date.now() - Date.parse(meta.updated_at)) / 86_400_000) : null
  const update = async () => {
    try {
      setBusy('讀取檔案中…')
      const { map, sources } = parseCsvFiles(await Promise.all(files.map((f) => f.text())))
      if (map.size < 1000) throw new Error('檔案內的網域太少，可能下載不完整，請重新下載。')
      setBusy(`整理 ${map.size.toLocaleString()} 個網域中…`)
      const chunks = await buildUploadChunks(map)
      const upload = await call<{ version: string }>('/api/admin/tw165/uploads', {
        method: 'POST', body: JSON.stringify({ hashes: chunks.map(part => part.hash) }),
      })
      if (!upload) return
      // 各區的 KV 需要時間同步，只在伺服器表示仍在同步時重試。
      const put = async (url: string, body: string) => {
        for (let attempt = 0; attempt < 20; attempt++) {
          const response = await call<{ pending?: boolean }>(url, { method: 'PUT', body })
          if (!response) return false
          if (!response.pending) return true
          await new Promise(resolve => setTimeout(resolve, 4000))
        }
        throw new Error('名單同步時間較長，目前仍使用原名單。請稍後再更新。')
      }
      const query = `?version=${encodeURIComponent(upload.version)}`
      for (let i = 0; i < chunks.length; i += 4) {
        setBusy(`上傳中（${i}/${chunks.length}）…`)
        const saved = await Promise.all(chunks.slice(i, i + 4).map(part =>
          put(`/api/admin/tw165/shards${query}&key=${part.key}`, part.body)))
        if (!saved.every(Boolean)) return
      }
      setBusy('確認分片與筆數中…')
      if (await put('/api/admin/tw165/meta' + query, JSON.stringify({ count: map.size, sources }))) {
        onDone(`165 名單已發布，共 ${map.size.toLocaleString()} 個網域。`)
        setFiles([])
        load()
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : '更新失敗')
    } finally {
      setBusy(null)
    }
  }
  return (
    <Section title="165 涉詐網站名單">
      {meta?.available ? (
        <p className="text-sm">目前使用：{meta.origin === 'upload' ? '管理員上傳' : '部署時內建'} · {meta.count.toLocaleString()} 個網域 · 更新於 {formatTime(meta.updated_at!)}</p>
      ) : <Alert kind="warn">目前沒有可用的 165 名單，請依下面步驟上傳。</Alert>}
      {days !== null && days >= 14 && <Alert kind="warn">名單已經 {days} 天沒有更新，建議重新上傳。</Alert>}
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        <li>下載政府最新資料：{TW165_DATASETS.map((d, i) => <span key={d.code}>{i > 0 && '、'}<a href={d.download} rel="noopener noreferrer">{d.code === 's' ? '涉詐網站' : '假投資網站'} CSV</a></span>)}</li>
        <li>選擇剛下載的兩個檔案（可一次選兩個）</li>
        <li>按「更新名單」，等候檢查完全部分片後發布。</li>
      </ol>
      <input type="file" accept=".csv,text/csv" multiple className="block w-full text-sm" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
      <button className="btn-primary" disabled={!files.length || Boolean(busy)} onClick={update}>{busy ?? '更新名單'}</button>
    </Section>
  )
}

type ModelRow = { id: string; daily: number; rpm: number; media: boolean }
const modelsToText = (ms: ModelRow[]) => ms.map((m) => `${m.id} ${m.daily} ${m.rpm}${m.media ? '' : ' 文字'}`).join('\n')
/** 「代號 每日 每分鐘 [文字]」→ 設定；格式錯的行略過 */
function parseModels(text: string): ModelRow[] {
  return String(text ?? '').split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p[0] && /^[a-z0-9][a-z0-9.\-]{2,60}$/.test(p[0]))
    .map((p) => ({ id: p[0], daily: Math.max(0, Number(p[1]) || 0), rpm: Math.max(1, Number(p[2]) || 1), media: p[3] !== '文字' }))
}

