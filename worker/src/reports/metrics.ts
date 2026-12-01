/**
 * 실험 2단계 준비 — 한 주 지표를 코드로 계산
 *
 * 1단계에서 LLM에 계산을 맡기자 "평균 수면 시간"이 4.67~7.3시간으로 흔들렸어요(정답 7.64).
 * 그래서 지표의 정의는 사람이 정하고, 계산은 이 코드가 해요. LLM에는 결과 숫자만 넘겨요.
 *
 * 정의 (12/1 확정)
 *   ① 평균 수면: 중복을 거른 수면(sleep_sessions_dedup)의 한 주 합계 ÷ 7.
 *      워치를 항상 차고 자서, 기록이 없는 날 = 밤샌 날 = 0시간.
 *   ② 규칙성: 날마다 가장 긴 잠(주 수면)의 잠든 시각·깬 시각을 비교.
 *      "가장 많이 차이 나는 두 날"의 시각 차이가 잠든 시각·깬 시각 모두 3시간 이내면 규칙적.
 *      두 시각의 차이 = (그냥 뺀 값)과 (24시간 − 그 값) 중 작은 쪽 (자정에서 숫자가 끊기는 문제 때문).
 *      밤샌 날은 계산에서 빼고 따로 세요.
 *   ③ 운동: 5분 이상만(exercise_sessions_dedup). 운동한 날 수, 합계(분).
 *   ④ 활동 칼로리: 한 주 합계 ÷ 7. 기록이 있는 날 수도 같이(7이 아니면 동기화 누락 의심).
 *   ⑤ 알고리즘: 풀이 기록 수, 서로 다른 문제 수, 푼 날 수.
 */
import type { AppEnv } from "../types";
import { sundayOf } from "./data";

export const METRICS_VERSION = "m1-2026-12-01";

const DAY_MIN = 24 * 60;
const REGULAR_LIMIT_MIN = 3 * 60; // 규칙성 기준: 3시간
const MIN_EXERCISE_SEC = 5 * 60; // 운동 최소 시간: 5분

const round2 = (x: number) => Math.round(x * 100) / 100;

/** UTC ISO 시각 → 한국 시간 "HH:MM"과 자정부터 몇 분 */
function kstClock(iso: string) {
  const d = new Date(Date.parse(iso) + 9 * 3600e3);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes();
  return { hhmm: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`, min: h * 60 + m };
}

/** 두 시계 시각의 차이(분): 그냥 뺀 값과 24시간 − 그 값 중 작은 쪽. 23:00과 01:00 → 120분 */
export function clockDiffMin(a: number, b: number): number {
  const d = Math.abs(a - b) % DAY_MIN;
  return Math.min(d, DAY_MIN - d);
}

interface ClockPoint {
  date: string;
  hhmm: string;
  min: number;
}

/** 가장 많이 차이 나는 두 날 (기록이 2일 미만이면 null) */
function widestPair(points: ClockPoint[]) {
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

interface SleepRow { start_at: string; end_at: string; duration_sec: number; local_date: string }
interface ExerciseRow { local_date: string; type: number; duration_sec: number; start_at: string }
interface ActivityRow { local_date: string; active_calories: number | null }
interface AlgoRow { local_date: string; level: string; title: string }

export async function computeWeekMetrics(env: AppEnv, weekStart: string) {
  const weekEnd = sundayOf(weekStart);
  const [sleep, exercise, activity, algo] = await env.DB.batch([
    env.DB.prepare(
      "SELECT start_at, end_at, duration_sec, local_date FROM sleep_sessions_dedup WHERE local_date BETWEEN ? AND ? ORDER BY start_at",
    ).bind(weekStart, weekEnd),
    env.DB.prepare(
      "SELECT local_date, type, duration_sec, start_at FROM exercise_sessions_dedup WHERE local_date BETWEEN ? AND ? AND duration_sec >= ? ORDER BY start_at",
    ).bind(weekStart, weekEnd, MIN_EXERCISE_SEC),
    env.DB.prepare("SELECT local_date, active_calories FROM daily_activity WHERE local_date BETWEEN ? AND ?").bind(weekStart, weekEnd),
    env.DB.prepare("SELECT local_date, level, title FROM algo_solves WHERE local_date BETWEEN ? AND ?").bind(weekStart, weekEnd),
  ]);

  /* ① 수면 */
  const sleeps = sleep.results as unknown as SleepRow[];
  const byDay = new Map<string, SleepRow[]>();
  for (const s of sleeps) byDay.set(s.local_date, [...(byDay.get(s.local_date) ?? []), s]);
  const totalSleepSec = sleeps.reduce((sum, s) => sum + s.duration_sec, 0);

  const days = [...byDay.keys()].sort();
  const daily = days.map((date) => {
    const list = byDay.get(date)!;
    const main = list.reduce((a, b) => (b.duration_sec > a.duration_sec ? b : a)); // 그날 가장 긴 잠
    return {
      date,
      total_hours: round2(list.reduce((sum, s) => sum + s.duration_sec, 0) / 3600),
      sessions: list.length,
      main_bed: kstClock(main.start_at),
      main_wake: kstClock(main.end_at),
    };
  });

  /* ② 규칙성 (밤샌 날은 빼고) */
  const bedPair = widestPair(daily.map((d) => ({ date: d.date, hhmm: d.main_bed.hhmm, min: d.main_bed.min })));
  const wakePair = widestPair(daily.map((d) => ({ date: d.date, hhmm: d.main_wake.hhmm, min: d.main_wake.min })));
  const isRegular =
    bedPair && wakePair ? bedPair.diff_min <= REGULAR_LIMIT_MIN && wakePair.diff_min <= REGULAR_LIMIT_MIN : null;

  /* ③ 운동 (5분 이상) */
  const exercises = exercise.results as unknown as ExerciseRow[];
  const exerciseDays = new Set(exercises.map((e) => e.local_date));

  /* ④ 활동 칼로리 */
  const acts = activity.results as unknown as ActivityRow[];
  const calSum = acts.reduce((sum, a) => sum + (a.active_calories ?? 0), 0);

  /* ⑤ 알고리즘 */
  const solves = algo.results as unknown as AlgoRow[];

  return {
    week: { start: weekStart, end: weekEnd },
    metrics_version: METRICS_VERSION,
    sleep: {
      avg_sleep_hours: round2(totalSleepSec / 3600 / 7),
      days_with_sleep: days.length,
      nights_without_sleep: 7 - days.length,
      sessions: sleeps.length,
      daily: daily.map((d) => ({
        date: d.date,
        total_hours: d.total_hours,
        sessions: d.sessions,
        main_bed: d.main_bed.hhmm,
        main_wake: d.main_wake.hhmm,
      })),
    },
    regularity: {
      limit_hours: REGULAR_LIMIT_MIN / 60,
      is_regular: isRegular,
      bed_widest: bedPair,
      wake_widest: wakePair,
    },
    exercise: {
      min_minutes: MIN_EXERCISE_SEC / 60,
      exercise_days: exerciseDays.size,
      exercise_total_min: round2(exercises.reduce((sum, e) => sum + e.duration_sec, 0) / 60),
      sessions: exercises.map((e) => ({ date: e.local_date, type: e.type, minutes: round2(e.duration_sec / 60) })),
    },
    activity: {
      avg_active_calories: round2(calSum / 7),
      days_with_record: acts.length,
    },
    algo: {
      solve_records: solves.length,
      distinct_problems: new Set(solves.map((s) => `${s.level}|${s.title}`)).size,
      solve_days: new Set(solves.map((s) => s.local_date)).size,
    },
  };
}
