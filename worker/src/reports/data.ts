/**
 * 리포트 실험 공통 — 한 주 기록을 DB에 있는 그대로 꺼내기
 *
 * v0, v1이 똑같은 입력을 쓰게 하려고 따로 뺐어요. 실험에서 바꾸는 건 한 번에 하나뿐이어야 하니까요.
 */
import type { AppEnv } from "../types";

/** "2026-11-23"이 올바른 날짜이고 월요일인지 */
export function isMonday(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && d.getUTCDay() === 1;
}

/** 월요일 → 그 주 일요일 날짜 */
export function sundayOf(monday: string): string {
  return new Date(Date.parse(`${monday}T00:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10);
}

/** 한 주 원본 (중복 수면, 수면 단계 줄 전부 포함, 가공 없음) */
export async function loadWeekRaw(env: AppEnv, weekStart: string) {
  const weekEnd = sundayOf(weekStart);
  const [sleep, stages, exercise, activity, algo] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM sleep_sessions WHERE local_date BETWEEN ? AND ? ORDER BY start_at").bind(weekStart, weekEnd),
    env.DB.prepare(
      `SELECT st.* FROM sleep_stages st JOIN sleep_sessions s ON s.id = st.session_id
       WHERE s.local_date BETWEEN ? AND ? ORDER BY st.start_at`,
    ).bind(weekStart, weekEnd),
    env.DB.prepare("SELECT * FROM exercise_sessions WHERE local_date BETWEEN ? AND ? ORDER BY start_at").bind(weekStart, weekEnd),
    env.DB.prepare("SELECT * FROM daily_activity WHERE local_date BETWEEN ? AND ? ORDER BY local_date").bind(weekStart, weekEnd),
    env.DB.prepare("SELECT * FROM algo_solves WHERE local_date BETWEEN ? AND ? ORDER BY committed_at").bind(weekStart, weekEnd),
  ]);

  return {
    data: {
      week: `${weekStart} ~ ${weekEnd}`,
      sleep_sessions: sleep.results,
      sleep_stages: stages.results,
      exercise_sessions: exercise.results,
      daily_activity: activity.results,
      algo_solves: algo.results,
    },
    rows: {
      sleep_sessions: sleep.results.length,
      sleep_stages: stages.results.length,
      exercise_sessions: exercise.results.length,
      daily_activity: activity.results.length,
      algo_solves: algo.results.length,
    },
  };
}
