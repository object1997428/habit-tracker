/**
 * 단계별 비교 — 같은 주(11/23)를 0단계 → 지금까지 어떻게 만들었는지
 * 데이터: public/compare.json (실험 기록 report_runs에서 뽑아 저장한 것)
 * 평균 수면 정답 7.64시간은 SQL로 따로 구한 값이에요.
 */
import { useEffect, useState } from 'react'

interface Run {
  id: number
  input_tokens: number | null
  output_tokens: number | null
  latency_ms: number
  avg_sleep_hours: number | null
  text: string | null
}
interface Stage {
  key: string
  title: string
  change: string
  avg_note?: string
  issues: string[]
  runs: Run[]
}
interface CompareData {
  week: string
  truth: { avg_sleep_hours: number; source: string }
  stages: Stage[]
  failures: { id: number; when: string; what: string; latency_ms: number; fix: string }[]
}

const SCALE_MIN = 4
const SCALE_MAX = 8
const pos = (h: number) => `${((h - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100}%`
const avg = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length)
const seconds = (ms: number) => (ms >= 10000 ? `${Math.round(ms / 1000)}초` : `${(ms / 1000).toFixed(1)}초`)

/** 2단계부터 평균 수면은 코드가 계산해요 (LLM은 받아서 쓸 뿐) */
const CODE_STAGES = new Set(['v2', 'v2m2', 'now'])

export function Compare() {
  const [data, setData] = useState<CompareData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/compare.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e: Error) => setError(`비교 데이터를 불러오지 못했어요 (${e.message})`))
  }, [])

  if (error) return <p className="notice">{error}</p>
  if (!data) return <p className="muted">불러오는 중…</p>

  const truth = data.truth.avg_sleep_hours

  return (
    <article>
      <p className="range">같은 주(11/23)를 단계마다 다시 만든 결과</p>
      <p className="muted small">
        처음엔 LLM에 원본을 통째로 맡기고, 틀린 곳을 하나씩 코드로 옮겼어요. 같은 입력으로 여러 번 돌려서 결과가 얼마나 흔들리는지도 봤어요.
      </p>

      <section>
        <h2>평균 수면, 정답 {truth}시간을 맞혔나</h2>
        <p className="muted small">점 하나가 실행 한 번이에요. 초록 세로선이 정답이에요: {data.truth.source}.</p>
        <div className="scale-chart">
          {data.stages.map((s) => (
            <div className="scale-row" key={s.key}>
              <div className="scale-label">{s.title}</div>
              <div className="scale-track">
                <div className="truth-line" style={{ left: pos(truth) }} />
                {s.runs.some((r) => r.avg_sleep_hours !== null) ? (
                  s.runs.map((r) =>
                    r.avg_sleep_hours === null ? null : (
                      <span
                        key={r.id}
                        className={`dot ${CODE_STAGES.has(s.key) ? 'code' : Math.abs(r.avg_sleep_hours - truth) <= 0.01 ? 'hit' : 'miss'}`}
                        style={{ left: pos(r.avg_sleep_hours) }}
                        title={`${r.avg_sleep_hours}시간`}
                      />
                    ),
                  )
                ) : (
                  <span className="muted small scale-note">{s.avg_note}</span>
                )}
              </div>
              <div className="scale-values muted small">
                {CODE_STAGES.has(s.key)
                  ? '코드 계산'
                  : s.runs.map((r) => r.avg_sleep_hours).filter((x) => x !== null).join(' / ')}
              </div>
            </div>
          ))}
          <div className="scale-row axis">
            <div className="scale-label" />
            <div className="scale-track">
              {[4, 5, 6, 7, 8].map((h) => (
                <span key={h} className="tick" style={{ left: pos(h) }}>{h}h</span>
              ))}
            </div>
            <div className="scale-values" />
          </div>
        </div>
      </section>

      <section>
        <h2>단계마다 바꾼 것과 본 것</h2>
        {data.stages.map((s) => {
          const tokens = s.runs.map((r) => r.input_tokens).filter((x): x is number => x !== null)
          return (
            <div className="stage" key={s.key}>
              <div className="stage-head">
                <strong>{s.title}</strong>
                <span className="muted small">
                  입력 {tokens.length ? avg(tokens).toLocaleString() : '-'}토큰 · 응답 {seconds(avg(s.runs.map((r) => r.latency_ms)))} · {s.runs.length}번 실행
                </span>
              </div>
              <p className="small">{s.change}</p>
              <ul className="small">
                {s.issues.map((x, i) => <li key={i}>{x}</li>)}
              </ul>
              {s.runs[0]?.text && (
                <details>
                  <summary className="small">LLM 답 원문 보기 (첫 번째 실행)</summary>
                  <pre>{pretty(s.runs[0].text)}</pre>
                </details>
              )}
            </div>
          )
        })}
      </section>

      <section>
        <h2>실제로 겪은 실패와 대처</h2>
        <table className="daily">
          <tbody>
            {data.failures.map((f) => (
              <tr key={f.id}>
                <td className="small">
                  <strong>{f.what}</strong>
                  <div className="muted">{f.when} · {seconds(f.latency_ms)}</div>
                </td>
                <td className="small wrap">→ {f.fix}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </article>
  )
}

/** JSON이면 들여쓰기해서, 아니면 그대로 */
function pretty(text: string) {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}
