/** 날짜 도우미 — 주는 한국 시간 월요일~일요일 */

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10)

export const weekdayKo = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]

/** "2026-11-23" → "11/23(월)" */
export const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}(${weekdayKo(date)})`

/** 오늘(한국 시간) 기준 지난주 월요일. Worker의 lastWeekMonday와 같은 규칙 */
export function lastWeekMonday(now = new Date()): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(now)
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay()
  return addDays(addDays(today, -((dow + 6) % 7)), -7)
}
