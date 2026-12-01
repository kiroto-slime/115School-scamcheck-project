import { useEffect, useRef, useState, type FormEvent } from 'react'
import { featureLabels } from '../../shared/site-feedback'
import { ApiError, postJson } from '../api'
import { Alert, refreshHealth, useHealth } from '../components/ui'
import { useLanguage } from '../language'

const scores = Array.from({ length: 10 }, (_, index) => index + 1)
const taipeiDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' })

export default function SiteFeedback() {
  const { t } = useLanguage()
  const { health, error: healthError } = useHealth(true)
  const [feature, setFeature] = useState('')
  const [rating, setRating] = useState(0)
  const [suggestion, setSuggestion] = useState('')
  const [pending, setPending] = useState(false)
  const [received, setReceived] = useState(false)
  const [error, setError] = useState('')
  const [closedByServer, setClosedByServer] = useState(false)
  const request = useRef<{ id: string; answers: string } | null>(null)
  const busy = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const count = Array.from(suggestion).length
  const modes = health?.modes
  const closed = closedByServer || (modes && (!modes.research_collection_enabled || modes.content_retention_until < taipeiDay.format(new Date())))

  useEffect(() => { if (received) heading.current?.focus() }, [received])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current || !modes || closed) return
    const text = suggestion.trim()
    if (!text || count > 500) {
      setError(t('請填寫 1～500 字的想法或建議。'))
      event.currentTarget.querySelector('textarea')?.focus()
      return
    }
    busy.current = true
    setPending(true)
    setError('')
    try {
      const data = {
        features: [feature], rating, suggestion: text,
        consent_version: modes.consent_version, research_mode: modes.research_mode,
        content_retention_until: modes.content_retention_until,
      }
      const answers = JSON.stringify(data)
      // 斷線後再送同一份回答時沿用編號，避免後端已收件卻重複計數。
      if (request.current?.answers !== answers) request.current = { id: crypto.randomUUID(), answers }
      const result = await postJson<{ recorded: boolean }>('/api/site-feedback', { ...data, submission_id: request.current.id })
      if (!result?.recorded) throw new Error()
      setSuggestion('')
      request.current = null
      setReceived(true)
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : 0
      if (status === 403 || status === 410) setClosedByServer(true)
      else if (status === 409) {
        refreshHealth()
        setError(t('收件資料已更新，請重新確認後送出。'))
      } else if (status === 429) setError(t('請求太頻繁，請稍候一分鐘再試。'))
      else setError(t('送出失敗，請確認收件時間、輸入內容及網路連線。'))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  if (received) return <section className="card mx-auto w-full max-w-3xl">
    <h1 ref={heading} tabIndex={-1}>{t('感謝填寫')}</h1>
    <p className="mt-2">{t('我們已收到你的意見回饋。')}</p>
  </section>

  return <section className="mx-auto w-full max-w-3xl space-y-4">
    <h1>{t('意見回饋')}</h1>
    {closed ? <Alert>{t('研究資料蒐集已結束。')}</Alert> :
      <form className="card space-y-6" method="post" onSubmit={submit} aria-busy={pending}>
        <fieldset disabled={pending}>
          <legend className="mb-2 font-semibold">{t('你對網站哪個功能最感興趣？')}</legend>
          <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-3">
            {Object.entries(featureLabels).map(([id, label]) => <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2">
              <input type="radio" name="feature" value={id} required checked={feature === id} onChange={() => setFeature(id)} />
              {t(label)}
            </label>)}
          </div>
        </fieldset>
        <fieldset disabled={pending}>
          <legend className="mb-3 font-semibold">{t('如果滿分十分，你會想給網站打幾分？')}</legend>
          <div className="feedback-scores">
            {scores.map(score => <label key={score}>
              <input type="radio" className="sr-only" name="rating" required value={score} checked={rating === score} onChange={() => setRating(score)} />
              <span>{score}</span>
            </label>)}
          </div>
        </fieldset>
        <div>
          <label htmlFor="feedback-ideas" className="mb-2 block font-semibold">{t('有什麼想法或是我們能為您改善的呢？')}</label>
          <textarea id="feedback-ideas" name="suggestion" className="input" rows={4} required disabled={pending}
            aria-describedby="feedback-count" aria-invalid={count > 500 || undefined}
            value={suggestion} onChange={event => setSuggestion(event.target.value)} />
          <p id="feedback-count" className="mt-1 text-end text-sm">{t('已填 {0}／500 字', count)}</p>
        </div>
        <div className="space-y-2 text-sm text-slate-600">
          <p>{t('送出即表示你同意匿名提供這三項回答，供專題團隊改善網站及校內研究使用。請勿填寫個人資料。')}</p>
          {modes && <p>{t('回饋最晚保存至 {0}。', modes.content_retention_until)}</p>}
          {modes?.research_mode === 'simulation' && <p>{t('目前為模擬研究模式（DEMO），資料不列入正式研究。')}</p>}
        </div>
        {healthError && !health && <Alert kind="error">
          {t('無法連線到伺服器，請確認網路或後端是否已啟動。')}{' '}
          <button type="button" className="underline" onClick={refreshHealth}>{t('重試')}</button>
        </Alert>}
        {error && <Alert kind="error">{error}</Alert>}
        <button className="btn-primary" type="submit" disabled={pending || !modes}>{pending ? t('送出中…') : t('送出意見回饋')}</button>
      </form>}
  </section>
}
