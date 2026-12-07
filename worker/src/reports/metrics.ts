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
 *      (m2, 12/2) 잠든 시각에는 "실제로 잠든 날짜"를, 깬 시각에는 "깬 날짜"를 붙여요.
 *      m1은 둘 다 깬 날짜를 붙여서, LLM이 "11/26 19:19 취침"(실제 11/25 저녁)이라고 옮겼어요.
 *   ③ 운동: 5분 이상만(exercise_sessions_dedup). 운동한 날 수, 합계(분).
 *   ④ 활동 칼로리: 한 주 합계 ÷ 7. 기록이 있는 날 수도 같이(7이 아니면 동기화 누락 의심).
 *   ⑤ 알고리즘: 풀이 기록 수, 서로 다른 문제 수, 푼 날 수.
 *   ⑥ 관계(F5): 최근 4주로 계산 → relations.ts
 *   ⑦ 요일(m5, 12/7): 날짜마다 요일(월~일)을 붙여요. LLM이 "주말에 운동"처럼 요일을 말할 때 직접 계산하지 않게.
 */
import type { AppEnv } from "../types";
import { sundayOf } from "./data";
import { computeRelations } from "./relations";
import { kstClock, round2, widestPair, weekdayKo, withWeekday } from "../lib/clock";

export const METRICS_VERSION = "m6-2026-12-07"; // m3: 낮잠 정의 변경, m4: 관계마다 차이 값 추가(relations.ts), m5: 날짜마다 요일, m6: 그날 잠 전부(화면 타임라인용)

const REGULAR_LIMIT_MIN = 3 * 60; // 규칙성 기준: 3시간
const MIN_EXERCISE_SEC = 5 * 60; // 운동 최소 시간: 5분

export interface SleepRow { start_at: string; end_at: string; duration_sec: number; local_date: string }
interface ExerciseRow { local_date: string; type: number; duration_sec: number; start_at: string }
interface ActivityRow { local_date: string; active_calories: number | null }
interface AlgoRow { local_date: string; level: string; title: string }

/** 화면 타임라인 기준: 깬 날 전날 18:00(한국 시간)부터 30시간 */
const TIMELINE_START_HOUR = 18;
const TIMELINE_MIN = 30 * 60;

/**
 * 잠 하나를 화면 타임라인용 조각으로 (m6, 12/7)
 * from_min/to_min = 깬 날 전날 18:00부터 몇 분째인지. 타임라인 밖은 잘라요.
 * 숫자 계산이 아니라 그림 위치라서 LLM에는 넘기지 않아요 (v2.ts에서 빼요).
 */
function segment(s: SleepRow, wakeDate: string, main: boolean) {
  const origin = Date.parse(`${wakeDate}T00:00:00+09:00`) - (24 - TIMELINE_START_HOUR) * 3600e3;
  const clamp = (x: number) => Math.min(Math.max(x, 0), TIMELINE_MIN);
  return {
    main,
    bed: kstClock(s.start_at).hhmm,
    wake: kstClock(s.end_at).hhmm,
    hours: round2(s.duration_sec / 3600),
    from_min: clamp(Math.round((Date.parse(s.start_at) - origin) / 60000)),
    to_min: clamp(Math.round((Date.parse(s.end_at) - origin) / 60000)),
  };
}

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
      segments: list.map((x) => segment(x, date, x === main)),
    };
  });

  /* ② 규칙성 (밤샌 날은 빼고) */
  const bedPair = widestPair(daily.map((d) => ({ date: d.main_bed.date, hhmm: d.main_bed.hhmm, min: d.main_bed.min })));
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
        weekday: weekdayKo(d.date),
        total_hours: d.total_hours,
        sessions: d.sessions,
        main_bed_date: d.main_bed.date,
        main_bed_weekday: weekdayKo(d.main_bed.date),
        main_bed: d.main_bed.hhmm,
        main_wake: d.main_wake.hhmm,
        segments: d.segments,
      })),
    },
    regularity: {
      limit_hours: REGULAR_LIMIT_MIN / 60,
      is_regular: isRegular,
      bed_widest: withWeekday(bedPair),
      wake_widest: withWeekday(wakePair),
    },
    exercise: {
      min_minutes: MIN_EXERCISE_SEC / 60,
      exercise_days: exerciseDays.size,
      exercise_total_min: round2(exercises.reduce((sum, e) => sum + e.duration_sec, 0) / 60),
      sessions: exercises.map((e) => ({ date: e.local_date, weekday: weekdayKo(e.local_date), type: e.type, minutes: round2(e.duration_sec / 60) })),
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
    relations: await computeRelations(env, weekStart),
  };
}
