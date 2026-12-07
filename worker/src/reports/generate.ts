/**
 * 3단계 — 주간 리포트 생성 (Cron과 수동 재생성이 같이 써요)
 *
 * 실패 격리 (기획서 N1)
 *   ① 지표 계산 + if문 문장 → reports에 먼저 저장 (ai_status = 'pending')
 *   ② LLM 호출 (재시도·타임아웃·검증은 runAndSave 안에서)
 *   ③ 결과로 ai_* 칸만 업데이트
 * ②에서 무슨 일이 생겨도(실패 응답, 예외) ①은 남아요. 화면은 숫자와 if문 문장을 항상 보여줄 수 있어요.
 *
 * ai_status
 *   ok      : LLM 응답 성공 + 검증 통과
 *   warning : LLM 응답은 왔지만 검증에 걸림 → 화면에 보여주되 경고 표시 (12/6 결정)
 *   failed  : 재시도까지 응답을 못 받았거나 예외가 남 → 화면에 "AI 코멘트 생성 실패"
 *
 * LLM 부분은 v3b예요(12/7). 사실·관계 문장은 if문(rule_json), LLM은 총평·조언·제안만. v2에서 바꿨어요.
 */
import type { AppEnv } from "../types";
import { nowIso, kDate } from "../lib/time";
import { computeWeekMetrics } from "./metrics";
import { buildRuleReport } from "./rule";
import { runV3 } from "./v3";

/** 서비스용 모델. 실험에서 3.8 Flash는 503·타임아웃이 잦아서 Flash-Lite로 */
export const REPORT_MODEL = "gemini-3.1-flash-lite";

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** 지금(한국 시간) 기준 "지난주 월요일". 월요일 아침 Cron에서 써요 */
export function lastWeekMonday(now: Date): string {
  const today = kDate(now); // 한국 날짜
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0=일 … 6=토
  const thisMonday = addDays(today, -((dow + 6) % 7));
  return addDays(thisMonday, -7);
}

/**
 * model, timeoutMs는 테스트용이에요. Cron은 기본값(Flash-Lite, 15초)으로 불러요.
 * 수동 생성에서 timeout_ms=1을 주면 LLM이 반드시 실패해서, 실패 격리가 되는지 확인할 수 있어요.
 */
export async function generateWeeklyReport(env: AppEnv, weekStart: string, model = REPORT_MODEL, timeoutMs?: number) {
  /* ① 지표 + if문 문장 먼저 저장 */
  const m = await computeWeekMetrics(env, weekStart);
  const rule = buildRuleReport(m);
  const now = nowIso();
  await env.DB.prepare(
    `INSERT INTO reports (week_start, metrics_version, metrics_json, rule_json, ai_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?, ?)
     ON CONFLICT(week_start) DO UPDATE SET
       metrics_version = excluded.metrics_version, metrics_json = excluded.metrics_json, rule_json = excluded.rule_json,
       ai_status = 'pending', ai_json = NULL, ai_error = NULL, validation = NULL, last_run_id = NULL,
       updated_at = excluded.updated_at`,
  )
    .bind(weekStart, m.metrics_version, JSON.stringify(m), JSON.stringify(rule), now, now)
    .run();

  /* ② LLM: 어떤 오류가 나도 여기서 잡아서 ①을 지켜요 */
  let status: "ok" | "warning" | "failed";
  let aiJson: string | null = null;
  let aiError: string | null = null;
  let validation: string | null = null;
  let runId: number | null = null;
  try {
    const res = await runV3(env, weekStart, model, "b", timeoutMs); // 12/7: v2 → v3b (사실은 if문, 조언만 LLM + 제약)
    runId = res.run_id;
    if (res.status === "ok" && res.report) {
      aiJson = res.report;
      validation = res.validation ? JSON.stringify(res.validation) : null;
      status = res.validation?.passed ? "ok" : "warning";
    } else {
      status = "failed";
      aiError = res.error ?? "알 수 없는 실패";
    }
  } catch (err) {
    status = "failed";
    aiError = `예외: ${String(err)}`;
  }

  /* ③ AI 칸만 업데이트 */
  await env.DB.prepare(
    `UPDATE reports SET ai_status = ?, ai_json = ?, ai_error = ?, validation = ?, last_run_id = ?, updated_at = ?
     WHERE week_start = ?`,
  )
    .bind(status, aiJson, aiError, validation, runId, nowIso(), weekStart)
    .run();

  return { week_start: weekStart, metrics_version: m.metrics_version, ai_status: status, ai_error: aiError, last_run_id: runId };
}
