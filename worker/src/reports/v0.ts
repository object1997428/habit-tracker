/**
 * 실험 0단계 — LLM에 한 주 기록을 "통째로" 맡기기
 *
 * 일부러 아무 대처도 하지 않아요.
 *   - 기록을 가공하지 않고 DB에 있는 그대로 넘겨요 (중복 수면, 수면 단계 줄 전부 포함)
 *   - 프롬프트는 p0 한 줄뿐: 역할·출력 형식·제약 없음
 *   - 응답 검사, 재시도, 타임아웃 없음
 * 대신 실행할 때마다 report_runs에 전부 기록해서, 나중에 1~3단계와 비교해요.
 */
import type { AppEnv } from "../types";
import { callGemini } from "../lib/gemini";
import { nowIso } from "../lib/time";

export const PROMPT_V0 = "다음은 내 지난주 수면·운동·공부 기록이야. 주간 리포트를 써줘.";

/** "2026-11-23"이 올바른 날짜이고 월요일인지 */
export function isMonday(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && d.getUTCDay() === 1;
}

/** 월요일 → 그 주 일요일 날짜 */
function sundayOf(monday: string): string {
  return new Date(Date.parse(`${monday}T00:00:00Z`) + 6 * 864e5).toISOString().slice(0, 10);
}

export async function runV0(env: AppEnv, weekStart: string, model: string) {
  const weekEnd = sundayOf(weekStart);

  // 1) 한 주 기록을 DB에 있는 그대로 꺼내기 (SELECT *)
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

  const data = {
    week: `${weekStart} ~ ${weekEnd}`,
    sleep_sessions: sleep.results,
    sleep_stages: stages.results,
    exercise_sessions: exercise.results,
    daily_activity: activity.results,
    algo_solves: algo.results,
  };

  // 2) p0 프롬프트 + 기록 JSON
  const prompt = `${PROMPT_V0}\n\n${JSON.stringify(data)}`;

  // 3) LLM 호출 (대처 없음)
  const r = await callGemini(env.GEMINI_API_KEY ?? "", model, prompt);

  // 4) 무슨 일이 있었든 전부 기록
  const saved = await env.DB.prepare(
    `INSERT INTO report_runs (week_start, version, model, model_version, prompt, response_raw, output_text,
       finish_reason, response_id, input_tokens, output_tokens, latency_ms, http_status, status, error, created_at)
     VALUES (?, 'v0', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      weekStart, model, r.modelVersion, prompt, r.raw, r.text, r.finishReason, r.responseId,
      r.inputTokens, r.outputTokens, r.latencyMs, r.httpStatus, r.ok ? "ok" : "error", r.error, nowIso(),
    )
    .run();

  return {
    run_id: saved.meta.last_row_id,
    status: r.ok ? "ok" : "error",
    model: r.modelVersion ?? model,
    http_status: r.httpStatus,
    finish_reason: r.finishReason,
    input_tokens: r.inputTokens,
    output_tokens: r.outputTokens,
    latency_ms: r.latencyMs,
    rows: {
      sleep_sessions: sleep.results.length,
      sleep_stages: stages.results.length,
      exercise_sessions: exercise.results.length,
      daily_activity: activity.results.length,
      algo_solves: algo.results.length,
    },
    error: r.error,
    report: r.text,
  };
}
