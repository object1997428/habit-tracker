/**
 * 조회 API — GET /records?date=YYYY-MM-DD
 *
 * 그날(한국 날짜)의 수면·운동·활동 칼로리·알고리즘 풀이를 한 번에 JSON으로 돌려줘요.
 *   - SELECT 5개를 batch 한 번으로 보내서 DB 왕복을 줄여요.
 *   - 수면 단계는 줄마다 보내지 않고 단계별 합계(초)로 묶어서 보내요. 화면에서 바로 쓰기 좋게.
 *   - 운동은 짧은 걷기도 전부 보내요. 거르는 기준은 리포트 단계에서 정해요.
 *   - 수면·운동은 중복을 거른 뷰(*_dedup)에서 읽어요. 같은 기록이 삼성헬스·Health Sync로 두 번 와서요.
 */
import type { AppEnv } from "../types";
import { jsonWithCors } from "../lib/cors";

/** Health Connect 수면 단계 번호 → 화면에서 쓸 이름 */
const STAGE_NAME: Record<number, StageKey> = {
  1: "awake", // 깸
  3: "awake", // 침대 밖
  7: "awake", // 침대에서 깸
  4: "light", // 얕은 수면
  5: "deep", // 깊은 수면
  6: "rem", // 렘 수면
};
type StageKey = "awake" | "light" | "deep" | "rem" | "other";

interface SleepRow { id: string; start_at: string; end_at: string; duration_sec: number }
interface StageSumRow { session_id: string; stage: number; total: number }
interface ExerciseRow { id: string; type: number; start_at: string; end_at: string; duration_sec: number }
interface ActivityRow { active_calories: number | null }
interface AlgoRow { level: string; title: string; committed_at: string }

/** "2026-11-30"처럼 형식이 맞고 실제로 있는 날짜인지 */
function isValidDate(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; // 2026-02-30 같은 날짜 거르기
}

export async function handleRecords(req: Request, env: AppEnv, url: URL): Promise<Response> {
  const date = url.searchParams.get("date");
  if (!isValidDate(date)) {
    return jsonWithCors(req, { ok: false, error: "date는 YYYY-MM-DD 형식이어야 해요" }, 400);
  }

  try {
    const [sleep, stageSums, exercise, activity, algo] = await env.DB.batch([
      env.DB.prepare(
        "SELECT id, start_at, end_at, duration_sec FROM sleep_sessions_dedup WHERE local_date = ? ORDER BY start_at",
      ).bind(date),
      env.DB.prepare(
        `SELECT session_id, stage, SUM(duration_sec) AS total FROM sleep_stages
         WHERE session_id IN (SELECT id FROM sleep_sessions_dedup WHERE local_date = ?)
         GROUP BY session_id, stage`,
      ).bind(date),
      env.DB.prepare(
        "SELECT id, type, start_at, end_at, duration_sec FROM exercise_sessions_dedup WHERE local_date = ? ORDER BY start_at",
      ).bind(date),
      env.DB.prepare("SELECT active_calories FROM daily_activity WHERE local_date = ?").bind(date),
      env.DB.prepare(
        "SELECT level, title, committed_at FROM algo_solves WHERE local_date = ? ORDER BY committed_at",
      ).bind(date),
    ]);

    // 세션별 단계 합계 만들기: { 세션id: { deep: 3600, rem: 5400, ... } }
    const stagesBySession: Record<string, Record<StageKey, number>> = {};
    for (const r of stageSums.results as unknown as StageSumRow[]) {
      const sums = (stagesBySession[r.session_id] ??= { awake: 0, light: 0, deep: 0, rem: 0, other: 0 });
      sums[STAGE_NAME[r.stage] ?? "other"] += r.total;
    }

    return jsonWithCors(req, {
      ok: true,
      date,
      sleep: (sleep.results as unknown as SleepRow[]).map((s) => ({
        start_at: s.start_at,
        end_at: s.end_at,
        duration_sec: s.duration_sec,
        stages: stagesBySession[s.id] ?? null, // 단계 기록이 없는 수면은 null
      })),
      exercise: (exercise.results as unknown as ExerciseRow[]).map((e) => ({
        type: e.type,
        start_at: e.start_at,
        end_at: e.end_at,
        duration_sec: e.duration_sec,
      })),
      active_calories: (activity.results as unknown as ActivityRow[])[0]?.active_calories ?? null,
      algo: algo.results as unknown as AlgoRow[],
    });
  } catch (err) {
    console.error(String(err));
    return jsonWithCors(req, { ok: false, error: "조회 중 오류가 났어요" }, 500);
  }
}
