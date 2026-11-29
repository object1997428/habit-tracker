/**
 * HC Webhook 처리 — 삼성헬스 기록을 D1에 저장
 *
 * 흐름: 원본을 raw_events에 먼저 저장 → 수면·단계·운동·칼로리를 한 번에(batch) upsert
 *   - 원본을 먼저 따로 저장하는 이유: 아래 파싱·저장이 실패해도 원본은 남아서 나중에 다시 처리할 수 있어요.
 *   - batch는 한 트랜잭션으로 실행돼요. 중간에 하나라도 실패하면 전부 취소돼요.
 *   - 실패하면 500을 돌려줘요. 그러면 HC Webhook이 기록을 폰에 들고 있다가 다음 동기화 때 다시 보내요.
 */
import type { AppEnv, HcPayload } from "../types";
import { kDate, nowIso, parseDate } from "../lib/time";

export async function handleHealth(req: Request, env: AppEnv): Promise<Response> {
  const raw = await req.text();
  let body: HcPayload;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }

  const now = nowIso();
  const log: string[] = [];

  try {
    // 1) 파싱하기전 그대로의 원본을 DB에 저장
    // 파싱 버그가 나도 저장 원본을 불러와서 다시 처리할 수 있도록
    await env.DB.prepare("INSERT INTO raw_events (source, received_at, body) VALUES ('health', ?, ?)")
      .bind(now, raw)
      .run();

    // 2) 저장할 SQL을 모아서 한 번에 실행
    const stmts: D1PreparedStatement[] = [];

    /* ----- 수면: 깬 날짜(한국 시간) 기준 ----- */
    for (const s of body.sleep ?? []) {
      const end = parseDate(s.session_end_time);
      const sec = Number(s.duration_seconds) || 0;
      if (!end || sec <= 0) continue;
      const start = new Date(end.getTime() - sec * 1000);
      // HC 기록 ID가 없으면 끝난 시각으로 대신 구분하기
      const id = s.metadata?.id ?? `sleep-${end.toISOString()}`;
      const day = kDate(end);

      // 수면 저장 쿼리
      // 없으면 insert, 같은 id있으면 update
      stmts.push(
        env.DB.prepare(
          `INSERT INTO sleep_sessions (id, start_at, end_at, duration_sec, local_date, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             start_at = excluded.start_at, end_at = excluded.end_at, duration_sec = excluded.duration_sec,
             local_date = excluded.local_date, updated_at = excluded.updated_at`,
        ).bind(id, start.toISOString(), end.toISOString(), sec, day, now),
      );

      // 수정된 기록이 다시 오면 단계는 지우고 새로 넣어요 (upsert는 UPDATE라서 CASCADE가 안 걸려요)
      stmts.push(env.DB.prepare("DELETE FROM sleep_stages WHERE session_id = ?").bind(id));
      for (const st of s.stages ?? []) {
        const stStart = parseDate(st.start_time);
        const stEnd = parseDate(st.end_time);
        const stage = Number(st.stage);
        if (!stStart || !stEnd || !Number.isFinite(stage)) continue;
        const stSec = Number(st.duration_seconds) || Math.round((stEnd.getTime() - stStart.getTime()) / 1000);
        stmts.push(
          env.DB.prepare(
            "INSERT INTO sleep_stages (session_id, stage, start_at, end_at, duration_sec) VALUES (?, ?, ?, ?, ?)",
          ).bind(id, stage, stStart.toISOString(), stEnd.toISOString(), stSec),
        );
      }
      log.push(`sleep ${day} ${Math.round(sec / 60)}min, stages ${s.stages?.length ?? 0}`);
    }

    /* ----- 운동: 시작 날짜 기준, 짧은 운동도 전부 저장 (거르는 건 조회할 때) ----- */
    for (const e of body.exercise ?? []) {
      const start = parseDate(e.start_time);
      const end = parseDate(e.end_time);
      if (!start || !end) continue;
      const sec = Number(e.duration_seconds) || Math.round((end.getTime() - start.getTime()) / 1000);
      const id = e.metadata?.id ?? `exercise-${start.toISOString()}`;
      const day = kDate(start);

      stmts.push(
        env.DB.prepare(
          `INSERT INTO exercise_sessions (id, type, start_at, end_at, duration_sec, local_date, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             type = excluded.type, start_at = excluded.start_at, end_at = excluded.end_at,
             duration_sec = excluded.duration_sec, local_date = excluded.local_date, updated_at = excluded.updated_at`,
        ).bind(id, Number(e.type), start.toISOString(), end.toISOString(), sec, day, now),
      );
      log.push(`exercise ${day} type ${e.type} ${Math.round(sec / 60)}min`);
    }

    /* ----- 활동 칼로리: HC Webhook 해상도를 「하루(Daily)」로 두면 그날 합계가 와요 ----- */
    // 20시간 이상짜리 구간 = 하루 합계로 보고 그 값을 써요. 아니면 이번에 온 조각들을 더해요.
    const cal: Record<string, { daily: number | null; sum: number }> = {};
    for (const c of body.active_calories ?? []) {
      const start = parseDate(c.start_time);
      const end = parseDate(c.end_time);
      const v = Number(c.calories);
      if (!start || !Number.isFinite(v)) continue;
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

    // 여러 SQL을 하나의 트랜잭션(batch)로 실행
    if (stmts.length) await env.DB.batch(stmts);
  } catch (err) {
    console.error(String(err));
    return Response.json({ ok: false, error: String(err), log }, { status: 500 });
  }

  console.log(JSON.stringify(log));
  return Response.json({ ok: true, log });
}
