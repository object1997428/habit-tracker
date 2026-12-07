/**
 * 조회 API — GET /reports?week=YYYY-MM-DD (월요일)
 *
 * 저장된 주간 리포트 최종본을 돌려줘요. React 화면이 읽어요.
 * DB에는 JSON을 글자로 저장해 두었으니, 여기서 객체로 풀어서 보내요(화면에서 다시 풀 필요 없게).
 */
import type { AppEnv } from "../types";
import { jsonWithCors } from "../lib/cors";
import { isMonday } from "../reports/data";

interface ReportRow {
  week_start: string;
  metrics_version: string;
  metrics_json: string;
  rule_json: string;
  ai_status: string;
  ai_json: string | null;
  ai_error: string | null;
  validation: string | null;
  updated_at: string;
}

/** 글자로 저장된 JSON을 객체로. LLM 답이 JSON이 아닐 수도 있어서 실패하면 글자 그대로 */
function parseOrRaw(s: string | null): unknown {
  if (s === null) return null;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

export async function handleReports(req: Request, env: AppEnv, url: URL): Promise<Response> {
  const week = url.searchParams.get("week");
  if (!isMonday(week)) return jsonWithCors(req, { ok: false, error: "week는 월요일 날짜(YYYY-MM-DD)여야 해요" }, 400);

  const row = await env.DB.prepare(
    `SELECT week_start, metrics_version, metrics_json, rule_json, ai_status, ai_json, ai_error, validation, updated_at
     FROM reports WHERE week_start = ?`,
  )
    .bind(week)
    .first<ReportRow>();

  if (!row) return jsonWithCors(req, { ok: false, error: "아직 만들어지지 않은 주예요" }, 404);

  return jsonWithCors(req, {
    ok: true,
    week_start: row.week_start,
    metrics_version: row.metrics_version,
    metrics: JSON.parse(row.metrics_json),
    rule: JSON.parse(row.rule_json),
    ai: { status: row.ai_status, report: parseOrRaw(row.ai_json), error: row.ai_error, validation: parseOrRaw(row.validation) },
    updated_at: row.updated_at,
  });
}
