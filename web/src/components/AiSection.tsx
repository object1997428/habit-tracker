/**
 * AI 코멘트 — ai.status에 따라 다르게 보여줘요 (실패 격리의 화면 쪽)
 *   ok      : AI 총평·조언·제안
 *   warning : 같은 내용 + 검증 경고(어떤 숫자·규칙에 걸렸는지)
 *   failed / pending : "AI 코멘트 생성 실패" + 규칙 기반(if문) 문장으로 대신 보여줌
 */
import type { ReportText, WeeklyReport } from '../types'

export function AiSection({ r }: { r: WeeklyReport }) {
  const { ai, rule } = r
  const report = typeof ai.report === 'object' && ai.report !== null ? (ai.report as ReportText) : null

  if (ai.status === 'failed' || ai.status === 'pending' || !report) {
    return (
      <section className="ai">
        <h2>
          AI 코멘트 <span className="badge failed">{ai.status === 'pending' ? '생성 중' : '생성 실패'}</span>
        </h2>
        <p className="notice">
          {ai.status === 'pending'
            ? '아직 AI 코멘트를 만드는 중이거나, 생성 도중 멈췄어요.'
            : `AI 코멘트를 만들지 못했어요${ai.error ? ` (${ai.error})` : ''}.`}{' '}
          아래는 규칙으로 만든 요약이에요.
        </p>
        <Body text={rule} />
      </section>
    )
  }

  return (
    <section className="ai">
      <h2>
        AI 코멘트 <span className={`badge ${ai.status}`}>{ai.status === 'ok' ? '검증 통과' : '검증 경고'}</span>
      </h2>
      {ai.status === 'warning' && ai.validation && (
        <p className="notice warn">
          자동 검증에서 걸린 부분이 있어요.
          {ai.validation.unknown_numbers.length > 0 && ` 지표에 없는 숫자: ${ai.validation.unknown_numbers.join(', ')}.`}
          {ai.validation.count_errors.length > 0 && ` ${ai.validation.count_errors.join(', ')}.`}
          {!ai.validation.json_ok && ' 응답 형식이 JSON이 아니에요.'}
        </p>
      )}
      <Body text={report} />
    </section>
  )
}

function Body({ text }: { text: ReportText }) {
  return (
    <>
      <p className="summary">{text.summary}</p>
      <h3>다음 주 수면</h3>
      <p>{text.sleep.advice_next_week}</p>
      <h3>제안</h3>
      <ul>
        {text.suggestions.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ul>
    </>
  )
}
