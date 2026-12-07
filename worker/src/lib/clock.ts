/**
 * 시계 시각 계산 도우미 — metrics.ts(한 주 지표)와 relations.ts(4주 관계)가 같이 써요.
 * 두 파일이 서로를 import하지 않도록 여기로 뺐어요.
 */
const DAY_MIN = 24 * 60;

export const round2 = (x: number) => Math.round(x * 100) / 100;

/** UTC ISO 시각 → 한국 시간 날짜, "HH:MM", 자정부터 몇 분 */
export function kstClock(iso: string) {
  const d = new Date(Date.parse(iso) + 9 * 3600e3);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  return {
    date: d.toISOString().slice(0, 10),
    hhmm: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
    min: h * 60 + m,
  };
}

/** 두 시계 시각의 차이(분): 그냥 뺀 값과 24시간 − 그 값 중 작은 쪽. 23:00과 01:00 → 120분 */
export function clockDiffMin(a: number, b: number): number {
  const d = Math.abs(a - b) % DAY_MIN;
  return Math.min(d, DAY_MIN - d);
}

export interface ClockPoint {
  date: string;
  hhmm: string;
  min: number;
}

/** 가장 많이 차이 나는 두 날 (기록이 2일 미만이면 null) */
export function widestPair(points: ClockPoint[]) {
  if (points.length < 2) return null;
  let best = { a: points[0], b: points[1], diff: -1 };
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const diff = clockDiffMin(points[i].min, points[j].min);
      if (diff > best.diff) best = { a: points[i], b: points[j], diff };
    }
  }
  return {
    a: { date: best.a.date, time: best.a.hhmm },
    b: { date: best.b.date, time: best.b.hhmm },
    diff_min: best.diff,
    diff_hours: round2(best.diff / 60),
  };
}


const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-05" → "토". LLM이 요일을 스스로 계산하다 틀린 적이 있어서(0단계) 코드가 붙여줘요 */
export function weekdayKo(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

/** 가장 차이 나는 두 날의 a·b에 요일을 붙여요 */
export function withWeekday<T extends { a: { date: string }; b: { date: string } }>(pair: T | null) {
  if (!pair) return null;
  return { ...pair, a: { ...pair.a, weekday: weekdayKo(pair.a.date) }, b: { ...pair.b, weekday: weekdayKo(pair.b.date) } };
}
