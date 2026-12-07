/** 날짜별 수면 — 막대 길이 = 그날 총 수면, 옆에 그날 가장 긴 잠의 잠든·깬 시각 */
import type { Metrics } from '../types'
import { addDays, short } from '../dates'

const MAX_HOURS = 12

export function DailySleep({ m }: { m: Metrics }) {
  const byDate = new Map(m.sleep.daily.map((d) => [d.date, d]))
  const dates = Array.from({ length: 7 }, (_, i) => addDays(m.week.start, i))

  return (
    <table className="daily">
      <tbody>
        {dates.map((date) => {
          const d = byDate.get(date)
          return (
            <tr key={date}>
              <th>{short(date)}</th>
              <td className="bar-cell">
                {d ? (
                  <div className="bar" style={{ width: `${Math.min(d.total_hours / MAX_HOURS, 1) * 100}%` }} />
                ) : (
                  <span className="muted">기록 없음 (밤샘)</span>
                )}
              </td>
              <td className="num">{d ? `${d.total_hours}h` : '0h'}</td>
              <td className="muted times">{d ? `${d.main_bed} → ${d.main_wake}${d.sessions > 1 ? ` 외 ${d.sessions - 1}번` : ''}` : ''}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
