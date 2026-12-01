/**
 * 원본 다시 처리 — POST /admin/reprocess (ADMIN_TOKEN 필요)
 *
 * raw_events에 보관한 삼성헬스 원본을, 지금 코드(buildHealthStatements)로 처음부터 다시 처리해요.
 *   - 파싱 규칙이 바뀌었거나(예: 출처 앱 저장 추가), 버그를 고친 뒤 기존 기록을 맞출 때 써요.
 *   - 받은 순서(오래된 것부터)대로 다시 처리해서, 나중에 온 기록이 이기는 것도 원래와 같아요.
 *   - upsert라서 몇 번을 다시 돌려도 결과가 같아요(멱등).
 *   - 원본(raw_events)은 건드리지 않고, 새 원본도 만들지 않아요.
 */
import type { AppEnv, HcPayload } from "../types";
import { buildHealthStatements } from "./health";
import { nowIso } from "../lib/time";

export async function reprocessHealth(env: AppEnv) {
  const { results } = await env.DB.prepare(
    "SELECT id, body FROM raw_events WHERE source = 'health' ORDER BY id",
  ).all<{ id: number; body: string }>();

  const done: { raw_id: number; statements: number; skipped: number; error?: string }[] = [];
  for (const row of results) {
    let body: HcPayload;
    try {
      body = JSON.parse(row.body);
    } catch {
      done.push({ raw_id: row.id, statements: 0, skipped: 0, error: "JSON이 아님" });
      continue;
    }
    const built = buildHealthStatements(env, body, nowIso());
    try {
      if (built.stmts.length) await env.DB.batch(built.stmts);
      done.push({ raw_id: row.id, statements: built.stmts.length, skipped: built.skipped.length });
    } catch (err) {
      // 원본 하나가 실패해도 나머지는 계속 처리하고, 실패한 원본 번호를 알려줘요
      done.push({ raw_id: row.id, statements: built.stmts.length, skipped: built.skipped.length, error: String(err) });
    }
  }
  return { raw_events: results.length, done };
}
