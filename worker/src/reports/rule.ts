/**
 * 실험 2단계 — 규칙 기반 문장(if문) 기준선
 *
 * "그거 if문으로 되는 거 아니에요?"에 데이터로 답하려고 만든 비교군이에요.
 * v2와 똑같은 지표·관계를 받아서, 미리 써 둔 문장 틀로 v2와 같은 JSON 모양의 리포트를 만들어요.
 * LLM을 부르지 않으니 토큰 0, 결과는 항상 같아요.
 *
 * 기준 (12/2 확정): 이 이상 차이가 나야 관계를 문장으로 써요.
 *   A 늦게 잠듦 → 수면 길이: 1시간 이상
 *   B 짧은 잠 → 다음 날 수면: 1시간 이상
 *   C 낮잠 → 늦게 잠든 비율: 10%p 이상
 *   D(이번 주 vs 직전 3주)는 기준을 아직 정하지 않아서 쓰지 않아요.
 * 판단 보류(insufficient)인 관계는 쓰지 않아요.
 * 문장 틀은 Claude 초안이고, 블라인드 비교가 끝난 뒤 사람이 고칠 예정이에요.
 */
import type { AppEnv } from "../types";
import { computeWeekMetrics } from "./metrics";
import { nowIso } from "../lib/time";

const A_MIN_HOURS = 1;
const B_MIN_HOURS = 1;
const C_MIN_RATE = 0.1;

type Metrics = Awaited<ReturnType<typeof computeWeekMetrics>>;

const fmt = (x: number) => String(Math.round(x * 100) / 100);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const mmdd = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** 숫자 → 문장. LLM 없이 if문만으로 */
export function buildRuleReport(m: Metrics) {
  const { sleep, regularity: reg, exercise, algo, relations: rel } = m;

  /* 총평 */
  const regText =
    reg.is_regular === null
      ? "수면 기록이 2일 미만이라 규칙성은 판단하지 않았습니다"
      : `잠든 시각은 최대 ${fmt(reg.bed_widest!.diff_hours)}시간, 깬 시각은 최대 ${fmt(reg.wake_widest!.diff_hours)}시간 차이 나서 ${reg.is_regular ? "규칙적" : "불규칙"}이었습니다`;
  const summary =
    `지난주 평균 수면은 ${fmt(sleep.avg_sleep_hours)}시간이었고, ${regText}. ` +
    `운동은 ${exercise.exercise_days}일(${fmt(exercise.exercise_total_min)}분), 알고리즘은 ${algo.solve_days}일 동안 ${algo.distinct_problems}문제를 풀었습니다.`;

  /* 수면 근거와 조언 */
  let reason = "수면 기록이 2일 미만이라 규칙성은 판단하지 않았습니다.";
  if (reg.is_regular !== null) {
    const b = reg.bed_widest!;
    const w = reg.wake_widest!;
    reason =
      `가장 차이 나는 두 날을 비교하면 잠든 시각은 ${mmdd(b.a.date)} ${b.a.time}과 ${mmdd(b.b.date)} ${b.b.time}(${fmt(b.diff_hours)}시간 차이), ` +
      `깬 시각은 ${mmdd(w.a.date)} ${w.a.time}과 ${mmdd(w.b.date)} ${w.b.time}(${fmt(w.diff_hours)}시간 차이)입니다. ` +
      `기준(${reg.limit_hours}시간)${reg.is_regular ? " 이내라 규칙적으로" : "을 넘어서 불규칙으로"} 봤습니다.`;
  }
  const advice =
    reg.is_regular === false
      ? "다음 주에는 매일 비슷한 시각에 일어나는 것을 먼저 목표로 해 보세요."
      : reg.is_regular === true
        ? `지금처럼 잠든 시각과 깬 시각을 ${reg.limit_hours}시간 안에서 유지해 보세요.`
        : "다음 주에는 워치를 차고 자서 수면 기록을 남겨 보세요.";

  /* 관계(최근 4주)와 제안 */
  const relations: string[] = [];
  const suggestions: string[] = [];

  const A = rel.late_bed_vs_length;
  if (A.status === "ok") {
    const diff = A.other.avg_hours! - A.late.avg_hours!;
    if (Math.abs(diff) >= A_MIN_HOURS) {
      relations.push(
        `최근 4주 동안 03~17시 사이에 잠든 날(${A.late.n}번)은 평균 ${fmt(A.late.avg_hours!)}시간을 자서, ` +
          `그 외 시간에 잠든 날(${A.other.n}번, ${fmt(A.other.avg_hours!)}시간)보다 ${fmt(Math.abs(diff))}시간 ${diff > 0 ? "짧았습니다" : "길었습니다"}.`,
      );
      if (diff > 0)
        suggestions.push(`03시 전에 잠드는 날을 늘려 보세요. 03~17시에 잠든 날은 평균 ${fmt(A.late.avg_hours!)}시간밖에 못 잤습니다.`);
    }
  }

  const B = rel.short_sleep_next_day;
  if (B.status === "ok") {
    const diff = B.short.avg_next_day_hours! - B.other.avg_next_day_hours!;
    if (Math.abs(diff) >= B_MIN_HOURS) {
      relations.push(
        `최근 4주 동안 5시간 미만 잔 날(${B.short.n}번)의 다음 날은 평균 ${fmt(B.short.avg_next_day_hours!)}시간을 자서, ` +
          `그 외 날의 다음 날(${B.other.n}번, ${fmt(B.other.avg_next_day_hours!)}시간)보다 ${fmt(Math.abs(diff))}시간 ${diff > 0 ? "길었습니다" : "짧았습니다"}.`,
      );
      if (diff > 0)
        suggestions.push(`5시간 미만 잔 다음 날 몰아 자는 일이 ${B.short.n}번 있었습니다. 짧게 자는 날을 줄이는 것부터 시작해 보세요.`);
    }
  }

  const C = rel.nap_then_late_bed;
  if (C.status === "ok") {
    const diff = C.after_nap.late_rate! - C.no_nap.late_rate!;
    if (Math.abs(diff) >= C_MIN_RATE) {
      relations.push(
        `최근 4주 동안 낮잠 뒤 늦게(03~17시) 잠든 비율은 ${pct(C.after_nap.late_rate!)}(${C.after_nap.n}번 중 ${C.after_nap.late_count}번)로, ` +
          `낮잠이 없을 때(${pct(C.no_nap.late_rate!)}, ${C.no_nap.n}번 중 ${C.no_nap.late_count}번)보다 ${Math.round(Math.abs(diff) * 100)}%p ${diff > 0 ? "높았습니다" : "낮았습니다"}.`,
      );
      suggestions.push(
        diff > 0
          ? "낮잠 뒤에 늦게 잠드는 일이 많았습니다. 낮잠을 줄여 보세요."
          : "이 기간에는 낮잠이 밤잠을 미루지 않았습니다. 낮잠을 억지로 줄일 필요는 없어 보입니다.",
      );
    }
  }

  if (relations.length === 0) relations.push("최근 4주에서 기준 이상 차이 나는 관계는 없었습니다.");
  if (suggestions.length < 3 && exercise.exercise_days < 3)
    suggestions.push(`운동은 ${exercise.exercise_days}일이었습니다. 다음 주는 ${exercise.exercise_days + 1}일을 목표로 해 보세요.`);

  return { summary, sleep: { reason, advice_next_week: advice }, relations, suggestions: suggestions.slice(0, 3) };
}

export async function runRule(env: AppEnv, weekStart: string) {
  const started = Date.now();
  const m = await computeWeekMetrics(env, weekStart);
  const text = JSON.stringify(buildRuleReport(m), null, 2);
  const latencyMs = Date.now() - started;

  // LLM 실험과 같은 표에 남겨서 나란히 비교해요. prompt 칸에는 입력으로 쓴 지표를 넣어요.
  const saved = await env.DB.prepare(
    `INSERT INTO report_runs (week_start, version, model, prompt, output_text, input_tokens, output_tokens,
       latency_ms, status, created_at)
     VALUES (?, 'rule', 'rule', ?, ?, 0, 0, ?, 'ok', ?)`,
  )
    .bind(weekStart, JSON.stringify(m), text, latencyMs, nowIso())
    .run();

  return {
    run_id: saved.meta.last_row_id,
    version: "rule",
    status: "ok",
    model: "rule",
    input_tokens: 0,
    output_tokens: 0,
    latency_ms: latencyMs,
    json_ok: true,
    report: text,
  };
}
