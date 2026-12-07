/**
 * 날짜별 수면 타임라인 — 깬 날 전날 18:00부터 30시간
 *   진한 막대 = 그날 가장 긴 잠(주 수면, 동그라미가 잠든 시각) · 연한 막대 = 그 밖의 잠
 *   옅은 띠 = 03:00~17:00. 주 수면이 이 안에서 시작하면 "늦게 잠든 날"로 세요 (관계 A의 기준)
 * 지표 m6 이전 데이터(segments 없음)는 총 수면 막대로만 보여줘요.
 */
import type { Metrics } from '../types'
import { addDays, short } from '../dates'

const SPAN_MIN = 30 * 60
const pct = (min: number) => `${(min / SPAN_MIN) * 100}%`
const TICKS = [18, 20, 22, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22] // 2시간마다
const LATE_FROM = 9 * 60 // 전날 18:00 + 9시간 = 03:00
const LATE_TO = 23 * 60 // 전날 18:00 + 23시간 = 17:00

export function DailySleep({ m }: { m: Metrics }) {
  const byDate = new Map(m.sleep.daily.map((d) => [d.date, d]))
  const dates = Array.from({ length: 7 }, (_, i) => addDays(m.week.start, i))
  const hasTimeline = m.sleep.daily.some((d) => d.segments)

  return (
    <div className="timeline">
      <div className="tl-row tl-axis">
        <span />
        <div className="tl-track">
          {hasTimeline && TICKS.map((h, i) => <span key={i} className="tl-tick" style={{ left: pct(i * 120) }}>{h}</span>)}
        </div>
        <span />
      </div>
      {dates.map((date) => {
        const d = byDate.get(date)
        return (
          <div className="tl-row" key={date}>
            <span className="tl-date">{short(date)}</span>
            <div className="tl-track">
              {hasTimeline && <div className="tl-late" style={{ left: pct(LATE_FROM), width: pct(LATE_TO - LATE_FROM) }} />}
              {!d && <span className="muted small tl-empty">기록 없음 (밤샘)</span>}
              {d?.segments?.map((s, i) => (
                <div
                  key={i}
                  className={`tl-seg ${s.main ? 'main' : ''}`}
                  style={{ left: pct(s.from_min), width: pct(Math.max(s.to_min - s.from_min, 6)) }}
                  title={`${s.bed} → ${s.wake} (${s.hours}시간)`}
                />
              ))}
              {d && !d.segments && <div className="tl-seg main" style={{ left: 0, width: `${Math.min(d.total_hours / 12, 1) * 100}%` }} />}
            </div>
            <span className="tl-total">{d ? `${d.total_hours}h` : '0h'}</span>
          </div>
        )
      })}
      {hasTimeline && (
        <p className="muted small tl-legend">
          진한 막대: 그날 가장 긴 잠(동그라미 = 잠든 시각) · 연한 막대: 그 밖의 잠 · 옅은 띠: 03~17시, 여기서 잠들면 "늦게 잠든 날"
        </p>
      )}
    </div>
  )
}
