/** 숫자 요약 — 전부 코드가 계산한 값(LLM 아님) */
import type { Metrics } from '../types'

const signed = (x: number, unit: string) => `${x > 0 ? '+' : ''}${x}${unit}`

export function SummaryCards({ m }: { m: Metrics }) {
  const base = m.relations.this_week_vs_baseline
  const sleepDiff = base.status === 'ok' ? base.this_minus_baseline?.avg_sleep_hours ?? null : null
  const reg = m.regularity

  return (
    <div className="cards">
      <Card label="평균 수면" value={`${m.sleep.avg_sleep_hours}시간`}
        sub={sleepDiff === null ? '직전 3주 비교: 기록 부족' : `직전 3주 대비 ${signed(sleepDiff, '시간')}`}
        tone={sleepDiff !== null && sleepDiff < 0 ? 'down' : undefined} />
      <Card label="수면 규칙성"
        value={reg.is_regular === null ? '판단 보류' : reg.is_regular ? '규칙적' : '불규칙'}
        sub={reg.bed_widest && reg.wake_widest
          ? `잠든 시각 최대 ${reg.bed_widest.diff_hours}h · 깬 시각 최대 ${reg.wake_widest.diff_hours}h 차이 (기준 ${reg.limit_hours}h)`
          : '수면 기록이 2일 미만'}
        tone={reg.is_regular === false ? 'down' : undefined} />
      <Card label="운동" value={`${m.exercise.exercise_days}일`} sub={`총 ${m.exercise.exercise_total_min}분 (5분 이상만)`} />
      <Card label="활동 칼로리" value={`${m.activity.avg_active_calories}kcal`} sub={`하루 평균 · 기록 ${m.activity.days_with_record}/7일`} />
      <Card label="알고리즘" value={`${m.algo.distinct_problems}문제`} sub={`${m.algo.solve_days}일 동안`} />
    </div>
  )
}

function Card({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'down' }) {
  return (
    <div className="card">
      <div className="card-label">{label}</div>
      <div className={`card-value ${tone ?? ''}`}>{value}</div>
      <div className="card-sub">{sub}</div>
    </div>
  )
}
