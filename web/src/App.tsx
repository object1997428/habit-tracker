/**
 * 습관 트래커 주간 리포트 화면
 * 위: 모드(데모/실제)와 주 선택 · 아래: 그 주 리포트
 */
import { useEffect, useState } from 'react'
import { DEMO_WEEKS, loadReport, readSavedToken, saveToken, type Mode } from './api'
import { addDays, lastWeekMonday, short } from './dates'
import type { WeeklyReport } from './types'
import { ReportView } from './components/ReportView'
import { Compare } from './components/Compare'

/** 불러온 결과. key가 지금 고른 모드·주·토큰과 다르면 아직 불러오는 중이에요 */
type Result = { key: string } & ({ kind: 'error'; message: string } | { kind: 'done'; report: WeeklyReport })

export default function App() {
  const [token, setToken] = useState(readSavedToken)
  const [mode, setMode] = useState<Mode>(() => (readSavedToken() ? 'live' : 'demo'))
  const [week, setWeek] = useState(() => (readSavedToken() ? lastWeekMonday() : DEMO_WEEKS[DEMO_WEEKS.length - 1]))
  const [result, setResult] = useState<Result | null>(null)
  const [simulateFail, setSimulateFail] = useState(false) // 데모 전용: LLM이 실패했을 때 화면 보기
  const [view, setView] = useState<'report' | 'compare'>('report')
  const key = `${mode}|${week}|${token}`

  // 모드·주·토큰이 바뀔 때마다 다시 불러와요. ignore: 늦게 도착한 이전 응답이 화면을 덮지 않게
  // 불러오는 중 표시는 따로 상태를 두지 않고, 결과의 key가 지금 key와 같은지로 판단해요
  useEffect(() => {
    if (mode === 'live' && !token) return // 토큰이 없으면 부르지 않아요 (안내는 아래 화면에서)
    let ignore = false
    loadReport(mode, week, token)
      .then((report) => !ignore && setResult({ key, kind: 'done', report }))
      .catch((e: Error) => !ignore && setResult({ key, kind: 'error', message: e.message }))
    return () => {
      ignore = true
    }
  }, [mode, week, token, key])

  const needToken = mode === 'live' && !token

  const switchMode = (next: Mode) => {
    setMode(next)
    setWeek(next === 'demo' ? DEMO_WEEKS[DEMO_WEEKS.length - 1] : lastWeekMonday())
  }

  return (
    <div className="page">
      <header>
        <h1>습관 트래커</h1>
        <div className="mode">
          <button className={view === 'report' ? 'on' : ''} onClick={() => setView('report')}>주간 리포트</button>
          <button className={view === 'compare' ? 'on' : ''} onClick={() => setView('compare')}>단계별 비교</button>
        </div>
      </header>

      {view === 'compare' ? <Compare /> : (
      <>
      <div className="mode modes-row">
          <button className={mode === 'demo' ? 'on' : ''} onClick={() => switchMode('demo')}>데모</button>
          <button className={mode === 'live' ? 'on' : ''} onClick={() => switchMode('live')}>실제</button>
      </div>

      {mode === 'live' && <TokenInput token={token} onChange={(t) => { saveToken(t); setToken(t) }} />}

      <nav className="weeks">
        {mode === 'demo' ? (
          DEMO_WEEKS.map((w) => (
            <button key={w} className={w === week ? 'on' : ''} onClick={() => setWeek(w)}>{short(w)} 주</button>
          ))
        ) : (
          <>
            <button onClick={() => setWeek(addDays(week, -7))}>← 이전 주</button>
            <span>{short(week)} 주</span>
            <button onClick={() => setWeek(addDays(week, 7))} disabled={week >= lastWeekMonday()}>다음 주 →</button>
          </>
        )}
      </nav>

      {mode === 'demo' && (
        <>
          <p className="muted small">저장해 둔 실제 리포트예요. 개인 기록이라 실시간 데이터는 토큰이 있어야 볼 수 있어요.</p>
          <label className="simulate">
            <input type="checkbox" checked={simulateFail} onChange={(e) => setSimulateFail(e.target.checked)} />
            AI가 실패한 경우 보기 <span className="muted">(같은 주, AI 결과만 지운 상태)</span>
          </label>
        </>
      )}

      {needToken ? (
        <p className="notice">실제 모드는 조회 토큰이 필요해요.</p>
      ) : (
        <>
          {result?.key !== key && <p className="muted">불러오는 중…</p>}
          {result?.key === key && result.kind === 'error' && <p className="notice">{result.message}</p>}
          {result?.key === key && result.kind === 'done' && (
            <ReportView r={mode === 'demo' && simulateFail ? withFailedAi(result.report) : result.report} />
          )}
        </>
      )}
      </>
      )}
    </div>
  )
}

/**
 * 실패 격리를 데모에서 보여주려고, 저장된 리포트의 AI 칸만 "실패"로 바꿔요.
 * 서버에서도 LLM이 실패하면 똑같이 지표와 if문 문장은 남고 AI 칸만 이렇게 돼요 (worker/src/reports/generate.ts).
 * 오류 문구는 타임아웃 기본값(15초)일 때 실제로 저장되는 문구와 같아요.
 */
function withFailedAi(r: WeeklyReport): WeeklyReport {
  return { ...r, ai: { status: 'failed', report: null, error: '15000ms 이상 응답을 받지 못함', validation: null } }
}

function TokenInput({ token, onChange }: { token: string; onChange: (t: string) => void }) {
  const [draft, setDraft] = useState(token)
  return (
    <form className="token" onSubmit={(e) => { e.preventDefault(); onChange(draft.trim()) }}>
      <input type="password" placeholder="조회 토큰 (이 브라우저에만 저장)" value={draft} onChange={(e) => setDraft(e.target.value)} />
      <button type="submit">저장</button>
      {token && <button type="button" onClick={() => { setDraft(''); onChange('') }}>지우기</button>}
    </form>
  )
}
