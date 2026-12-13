import { useId, type ReactNode } from 'react'
import { Disclosure } from '../components/Disclosure'
import './home-guide.css'

const drawings = {
  link: (shade: string) => (
    <>
      <g transform="rotate(-8 35 35)">
        <rect x="9" y="15" width="55" height="41" rx="7" stroke="var(--low)" fill="var(--glass-end)" opacity=".7" />
        <rect x="6" y="11" width="55" height="41" rx="7" fill={shade} />
        <path d="M6 23h55" opacity=".65" />
        <path d="M14 17h.1m5 0h.1m5 0h.1" strokeWidth="2.35" />
        <path d="M14 32h14M14 39h19" opacity=".65" />
      </g>
      <g transform="rotate(-7 51 39)">
        <path d="m60 48 11 14" stroke="var(--field)" strokeWidth="7.2" />
        <path d="m60 48 11 14" strokeWidth="4.5" />
        <circle cx="51" cy="38" r="14" fill="var(--field)" strokeWidth="2.3" />
        <circle cx="51" cy="38" r="11.8" fill="var(--warm)" opacity=".14" stroke="none" />
        <g transform="translate(51 38) rotate(-33)" stroke="var(--warm)" strokeWidth="2.3">
          <path d="M-3-4h-2a4 4 0 0 0 0 8h2m6 0h2a4 4 0 0 0 0-8H3M-4 0h8" />
        </g>
      </g>
    </>
  ),
  privacy: (shade: string) => (
    <>
      <g transform="rotate(9 39 30)">
        <rect x="19" y="10" width="48" height="39" rx="6" fill="var(--glass-end)" stroke="var(--low)" />
      </g>
      <g transform="rotate(-8 31 35)">
        <rect x="7" y="15" width="50" height="41" rx="6" fill={shade} />
        <circle cx="21" cy="27" r="4" fill="var(--tint)" fillOpacity=".3" />
        <path d="m8 46 12-10a3 3 0 0 1 4 0l6 5 10-10a3 3 0 0 1 4 0l13 12v6q0 7-7 7H15q-7 0-7-6Z" fill="var(--tint)" fillOpacity=".2" opacity=".88" />
      </g>
      <g stroke="var(--warm)">
        <path d="M50 40v-5a8 8 0 0 1 16 0v5" stroke="var(--field)" strokeWidth="5.6" />
        <path d="M50 40v-5a8 8 0 0 1 16 0v5" strokeWidth="2.6" />
        <rect x="45" y="39" width="26" height="21" rx="5" fill="var(--field)" strokeWidth="2" />
        <rect x="46" y="40" width="24" height="19" rx="4" stroke="none" fill="var(--warm)" opacity=".14" />
        <circle cx="58" cy="48" r="2.5" fill="var(--warm)" stroke="none" />
        <path d="M58 49v4" strokeWidth="2.1" />
      </g>
    </>
  ),
  research: (shade: string) => (
    <>
      <path d="M39 23Q27 14 6 18v37q18-4 33 3 18-7 33-3V18Q54 14 39 23Z" fill="var(--glass-end)" stroke="var(--low)" />
      <path d="M39 19Q29 10 10 12v37q15-1 29 7 13-8 29-7V12Q51 10 39 19Z" fill={shade} strokeWidth="2.1" />
      <path d="M39 19v36M17 23q9 0 15 4M17 31q9 0 15 4M17 39q7 0 11 2M47 27q6-4 14-4" opacity=".75" />
      <path d="M54 39v-7l10-4 10 4v7q0 11-10 16-10-5-10-16Z" fill="var(--field)" stroke="var(--warm)" strokeWidth="2" />
      <path d="m59 41 3 3 7-8" stroke="var(--warm)" strokeWidth="2.5" />
    </>
  ),
  limits: (shade: string) => (
    <>
      <g transform="rotate(-9 33 36)">
        <rect x="13" y="10" width="40" height="49" rx="6" fill="var(--glass-end)" stroke="var(--low)" />
      </g>
      <path d="M31 7h18l13 13v32q0 6-6 6H31q-6 0-6-6V13q0-6 6-6Z" fill={shade} strokeWidth="2.1" />
      <path d="M49 7v8q0 5 5 5h8M34 25h12M34 34h18M34 43h10" strokeWidth="2" />
      <circle cx="60" cy="48" r="13" stroke="var(--warm)" fill="var(--field)" strokeWidth="2.1" />
      <path d="M60 47v8m0-14v.2" stroke="var(--warm)" strokeWidth="3" />
    </>
  ),
}

type Props = {
  kind: keyof typeof drawings
  title: string
  brief: string
  open?: boolean
  children: ReactNode
}

export function HomeGuideCard({ kind, title, brief, open, children }: Props) {
  const gradient = useId()
  return (
    <Disclosure className="card home-disclosure" open={open}>
      <summary>
        <svg className="sketch" viewBox="0 0 80 68" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
          <defs>
            <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="10" y1="12" x2="60" y2="50">
              <stop stopColor="var(--glass-start)" />
              <stop offset="1" stopColor="var(--glass-end)" />
            </linearGradient>
          </defs>
          {drawings[kind](`url(#${gradient})`)}
        </svg>
        <span className="flap" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
        <strong>{title}</strong>
        <span className="brief">{brief}</span>
      </summary>
      <div className="answer">{children}</div>
    </Disclosure>
  )
}
