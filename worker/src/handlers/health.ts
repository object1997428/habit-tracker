/**
 * HC Webhook 처리 — 삼성헬스 기록을 D1에 저장
 *
 * 흐름: 원본을 raw_events에 먼저 저장 → 기록을 하나씩 검사 → 정상인 것만 모아서 한 번에(batch) upsert
 *   - 원본을 먼저 따로 저장하는 이유: 아래 파싱·저장이 실패해도 원본은 남아서 나중에 다시 처리할 수 있어요.
 *   - 기록 하나가 이상하면(필수 값이 없거나 형식이 다르면) 그 기록만 건너뛰고 skipped에 이유를 남겨요.
 *     이상한 기록 하나 때문에 같이 온 정상 기록까지 버려지지 않게 하려는 거예요.
 *   - batch는 한 트랜잭션으로 실행돼요. DB 저장 자체가 실패하면 전부 취소되고 500을 돌려줘요.
 *     그러면 HC Webhook이 기록을 폰에 들고 있다가 다음 동기화 때 다시 보내요.
 *   - 출처 앱(data_origin)도 같이 저장해요. 같은 기록이 삼성헬스·Health Sync 두 경로로 오는데,
 *     어느 쪽을 쓸지는 읽을 때(뷰 *_dedup) 골라요.
 *
 * 파싱·저장 부분(buildHealthStatements)은 따로 빼서, 원본 다시 처리(/admin/reprocess)에서도 똑같이 써요.
 */
import type { AppEnv, HcPayload } from "../types";
import { kDate, nowIso, parseDate } from "../lib/time";

/** 정수로 바꿀 수 있으면 정수, 아니면 null (70 → 70, "70" → 70, "running" → null) */
function toInt(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "string" && /^\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}

/* 웹훅이 부르는 곳 */
export async function handleHealth(req: Request, env: AppEnv): Promise<Response> {
  const raw = await req.text();
  let body: HcPayload;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }

  const now = nowIso();
  let log: string[] = [];
  let skipped: string[] = []; // 건너뛴 기록과 이유

  try {
    // 1) 파싱하기전 그대로의 원본을 DB에 저장
    // 파싱 버그가 나도 저장 원본을 불러와서 다시 처리할 수 있도록
    await env.DB.prepare("INSERT INTO raw_events (source, received_at, body) VALUES ('health', ?, ?)")
      .bind(now, raw)
      .run();

    // 2) 저장할 SQL을 모아서 한 번에 실행
    const built = buildHealthStatements(env, body, now);
    log = built.log;
    skipped = built.skipped;

    // 여러 SQL을 하나의 트랜잭션(batch)로 실행
    if (built.stmts.length) await env.DB.batch(built.stmts);
  } catch (err) {
    console.error(String(err));
    return Response.json({ ok: false, error: String(err), log, skipped }, { status: 500 });
  }

  if (skipped.length) console.warn(JSON.stringify({ skipped }));
  console.log(JSON.stringify(log));
  return Response.json({ ok: true, log, skipped });
}

/** 웹훅 JSON 하나 → 저장할 SQL 목록 (실행은 부른 쪽에서 batch로) */
export function buildHealthStatements(env: AppEnv, body: HcPayload, now: string) {
  const stmts: D1PreparedStatement[] = [];
  const log: string[] = [];
  const skipped: string[] = [];

  /* ----- 수면: 깬 날짜(한국 시간) 기준 ----- */
  for (const s of body.sleep ?? []) {
    const end = parseDate(s.session_end_time);
    const sec = toInt(s.duration_seconds);
    if (!end || !sec || sec <= 0) {
      skipped.push(`sleep end=${s.session_end_time} duration=${s.duration_seconds}: 끝 시각이나 길이가 올바르지 않음`);
      continue;
    }
    const start = new Date(end.getTime() - sec * 1000);
    // HC 기록 ID가 없으면 끝난 시각으로 대신 구분하기
    const id = s.metadata?.id ?? `sleep-${end.toISOString()}`;
    const day = kDate(end);
    const origin = s.metadata?.data_origin ?? null;

    // 수면 저장 쿼리
    // 없으면 insert, 같은 id있으면 update
    stmts.push(
      env.DB.prepare(
        `INSERT INTO sleep_sessions (id, start_at, end_at, duration_sec, local_date, updated_at, data_origin)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           start_at = excluded.start_at, end_at = excluded.end_at, duration_sec = excluded.duration_sec,
           local_date = excluded.local_date, updated_at = excluded.updated_at, data_origin = excluded.data_origin`,
      ).bind(id, start.toISOString(), end.toISOString(), sec, day, now, origin),
    );

    // 수정된 기록이 다시 오면 단계는 지우고 새로 넣어요 (upsert는 UPDATE라서 CASCADE가 안 걸려요)
    stmts.push(env.DB.prepare("DELETE FROM sleep_stages WHERE session_id = ?").bind(id));
    let stageCount = 0;
    for (const st of s.stages ?? []) {
      const stStart = parseDate(st.start_time);
      const stEnd = parseDate(st.end_time);
      const stage = toInt(st.stage);
      if (!stStart || !stEnd || stage === null) {
        skipped.push(`sleep stage ${id} stage=${JSON.stringify(st.stage)}: 시각이나 단계 값이 올바르지 않음`);
        continue;
      }
      const stSec = toInt(st.duration_seconds) ?? Math.round((stEnd.getTime() - stStart.getTime()) / 1000);
      stmts.push(
        env.DB.prepare(
          "INSERT INTO sleep_stages (session_id, stage, start_at, end_at, duration_sec) VALUES (?, ?, ?, ?, ?)",
        ).bind(id, stage, stStart.toISOString(), stEnd.toISOString(), stSec),
      );
      stageCount++;
    }
    log.push(`sleep ${day} ${Math.round(sec / 60)}min, stages ${stageCount}`);
  }

  /* ----- 운동: 시작 날짜 기준, 짧은 운동도 전부 저장 (거르는 건 조회할 때) ----- */
  for (const e of body.exercise ?? []) {
    const start = parseDate(e.start_time);
    const end = parseDate(e.end_time);
    const type = toInt(e.type);
    if (!start || !end || type === null) {
      skipped.push(`exercise start=${e.start_time} type=${JSON.stringify(e.type)}: 시각이나 운동 번호가 올바르지 않음`);
      continue;
    }
    const sec = toInt(e.duration_seconds) ?? Math.round((end.getTime() - start.getTime()) / 1000);
    const id = e.metadata?.id ?? `exercise-${start.toISOString()}`;
    const day = kDate(start);
    const origin = e.metadata?.data_origin ?? null;

    stmts.push(
      env.DB.prepare(
        `INSERT INTO exercise_sessions (id, type, start_at, end_at, duration_sec, local_date, updated_at, data_origin)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           type = excluded.type, start_at = excluded.start_at, end_at = excluded.end_at,
           duration_sec = excluded.duration_sec, local_date = excluded.local_date, updated_at = excluded.updated_at,
           data_origin = excluded.data_origin`,
      ).bind(id, type, start.toISOString(), end.toISOString(), sec, day, now, origin),
    );
    log.push(`exercise ${day} type ${type} ${Math.round(sec / 60)}min`);
  }

  /* ----- 활동 칼로리: HC Webhook 해상도를 「하루(Daily)」로 두면 그날 합계가 와요 ----- */
  // 20시간 이상짜리 구간 = 하루 합계로 보고 그 값을 써요. 아니면 이번에 온 조각들을 더해요.
  const cal: Record<string, { daily: number | null; sum: number }> = {};
  for (const c of body.active_calories ?? []) {
    const start = parseDate(c.start_time);
    const end = parseDate(c.end_time);
    const v = Number(c.calories);
    if (!start || !Number.isFinite(v)) {
      skipped.push(`active_calories start=${c.start_time} calories=${JSON.stringify(c.calories)}: 시각이나 값이 올바르지 않음`);
      continue;
    }
    const day = kDate(start);
    const isDaily = !!end && end.getTime() - start.getTime() >= 20 * 3600e3;
    const o = (cal[day] ??= { daily: null, sum: 0 });
    if (isDaily) o.daily = Math.max(o.daily ?? 0, v);
    else o.sum += v;
  }
  for (const [day, o] of Object.entries(cal)) {
    const v = Math.round(o.daily ?? o.sum);
    stmts.push(
      env.DB.prepare(
        `INSERT INTO daily_activity (local_date, active_calories, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(local_date) DO UPDATE SET
           active_calories = excluded.active_calories, updated_at = excluded.updated_at`,
      ).bind(day, v, now),
    );
    log.push(`active ${day} ${v}kcal${o.daily == null ? " (buckets)" : ""}`);
  }

  return { stmts, log, skipped };
}
