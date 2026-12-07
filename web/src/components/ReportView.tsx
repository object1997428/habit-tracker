/** 한 주 리포트 — 숫자 요약(코드) → 날짜별 수면(코드) → 관계(코드, if문 문장) → AI 코멘트(LLM) */
import type { WeeklyReport } from '../types'
import { short } from '../dates'
import { SummaryCards } from './SummaryCards'
import { DailySleep } from './DailySleep'
import { AiSection } from './AiSection'

export function ReportView({ r }: { r: WeeklyReport }) {
  const m = r.metrics
  return (
    <article>
      <p className="range">
        {short(m.week.start)} – {short(m.week.end)}
      </p>

      <SummaryCards m={m} />

      <section>
        <h2>날짜별 수면</h2>
        <DailySleep m={m} />
      </section>

      <section>
        <h2>
          최근 4주에서 보인 관계 <span className="badge code">코드 계산</span>
        </h2>
        <p className="muted small">{r.rule.sleep.reason}</p>
        <ul>
          {r.rule.relations.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </section>

      <AiSection r={r} />

      <footer className="muted small">
        지표 {r.metrics_version} · 갱신 {new Date(r.updated_at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
      </footer>
    </article>
  )
}
