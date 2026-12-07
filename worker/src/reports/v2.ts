/**
 * 실험 2단계 — 계산은 코드, LLM은 해석만
 *
 * 1단계까지는 한 주 원본을 통째로 넘기고 숫자까지 LLM이 계산했어요.
 * 2단계에서는 metrics.ts가 계산한 지표(정의는 사람이 정함)만 넘기고,
 * LLM은 그 숫자를 근거로 총평·수면 해석·관계·다음 주 제안만 써요.
 *   - 응답 형식은 v1b처럼 API 구조화 출력으로 강제해요.
 *   - metrics와 is_regular는 응답 형식에서 뺐어요. 코드가 이미 정한 값이라서요.
 *   - 문장 안에 숫자를 쓰는 건 허용해요(12/1 결정 A). 숫자를 옮겨 적다 틀리는지 관찰하려고요.
 *   - 운동 type 코드(70 등)는 빼고 넘겨요(결정 가). LLM이 코드 뜻을 몰라서 오해만 생겨요.
 * 틀려도 고치지 않아요(대처는 3단계). 관찰만 해요.
 *
 * 2차(12/2): 지표 m2(잠든 시각에 잠든 날짜) + 관계 재료(relations, 최근 4주)를 함께 넘겨요.
 *   1차에서 관계를 지어내거나 얼버무린 원인이 "재료가 없어서"인지 확인하려고요.
 *   report_runs의 version은 "v2-m2"로 남겨서 1차("v2")와 구분해요.
 */
import type { AppEnv } from "../types";
import { computeWeekMetrics, METRICS_VERSION } from "./metrics";
import { runAndSave } from "./runner";
import { validateReport } from "./validate";

export const PROMPT_V2 = `다음은 코드로 계산한 내 지난주 수면·운동·공부 지표야. 시각은 모두 한국 시간이야.
숫자를 다시 계산하지 말고, 주어진 숫자만 근거로 주간 리포트를 써줘.

지표 읽는 법
- sleep.avg_sleep_hours: 한 주 수면 합계 ÷ 7일. 기록이 없는 날은 밤을 새운 날(0시간)이야.
- 날짜 옆의 weekday는 코드가 붙인 요일이야. 요일을 말할 때는 직접 계산하지 말고 이 값을 써.
- sleep.daily: date는 깬 날짜 기준이야. main_bed/main_wake는 그날 가장 긴 잠의 잠든·깬 시각이고, 잠든 날짜는 main_bed_date야.
- regularity.is_regular: 이미 정해진 결론이야. 가장 차이 나는 두 날의 잠든 시각, 깬 시각이 모두 limit_hours 이내면 규칙적이야. 이 결론을 바꾸지 말고 근거만 설명해줘.
- exercise: min_minutes분 이상인 운동만 셌어.
- activity.avg_active_calories: 한 주 활동 칼로리 합계 ÷ 7일.
- algo: 알고리즘 풀이 기록 수, 서로 다른 문제 수, 푼 날 수.
- relations: 이번 주를 포함한 최근 4주(window)로 계산한 관계야. 판단 기준은 rules에 있어.
  - late_bed_vs_length: 늦게 잠든 주 수면과 아닌 주 수면의 평균 길이.
  - short_sleep_next_day: 5시간 미만 잔 날과 아닌 날의, 다음 날 총 수면 평균.
  - nap_then_late_bed: 낮잠이 있었을 때와 없었을 때, 그다음 주 수면이 늦게 시작한 비율.
  - this_week_vs_baseline: 이번 주와 직전 3주 평균의 비교.
  - 두 값의 차이(…_minus_…, this_minus_baseline)도 계산해서 넣어 뒀어. 차이를 말할 때는 직접 빼지 말고 이 값을 써.
  - n은 각 그룹에 들어간 횟수야. status가 "insufficient"면 표본이 min_n보다 적어서 판단을 보류한 거니, 그 관계로는 결론을 내지 마.
- relations에서 눈에 띄는 것을 골라 relations 항목에 쓰고, 수면 조언과 다음 주 제안의 근거로 써줘.`;

/** API에 넘기는 응답 형식: 해석과 제안만 */
const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    sleep: {
      type: "object",
      properties: {
        reason: { type: "string" }, // 규칙적/불규칙하다는 결론의 근거
        advice_next_week: { type: "string" },
      },
      required: ["reason", "advice_next_week"],
    },
    relations: { type: "array", items: { type: "string" }, maxItems: 3 }, // 개수 규칙을 생성할 때부터 강제 (검증은 안전망)
    suggestions: { type: "array", items: { type: "string" }, maxItems: 3 },
  },
  required: ["summary", "sleep", "relations", "suggestions"],
};

/** LLM에 넘길 지표: 화면용·코드용 칸을 빼요 (v3도 같이 써요) */
export function metricsForLlm(m: Awaited<ReturnType<typeof computeWeekMetrics>>) {
  return {
    ...m,
    // 운동 type 코드는 빼고 날짜·요일·시간만 넘겨요
    exercise: { ...m.exercise, sessions: m.exercise.sessions.map(({ date, weekday, minutes }) => ({ date, weekday, minutes })) },
    // 화면 타임라인용 조각(segments)은 그림 위치라 LLM에는 넘기지 않아요 (m6)
    sleep: { ...m.sleep, daily: m.sleep.daily.map(({ segments: _segments, ...d }) => d) },
  };
}

export async function runV2(env: AppEnv, weekStart: string, model: string, timeoutMs?: number) {
  const m = await computeWeekMetrics(env, weekStart);
  const metrics = metricsForLlm(m);

  const prompt = `${PROMPT_V2}\n\n${JSON.stringify(metrics)}`;
  return runAndSave(env, {
    weekStart,
    version: `v2-${METRICS_VERSION.slice(0, 2)}`, // "v2-m2"
    model,
    prompt,
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: RESPONSE_SCHEMA },
    timeoutMs,
    // 3단계 ③: 답 안의 숫자가 넘겨준 지표에 있는지, 관계·제안 개수를 지켰는지 검사 (기록만, 고치지 않음)
    validate: (text: string) => validateReport(text, metrics),
    rows: {
      sleep_sessions: m.sleep.sessions,
      exercise_sessions: m.exercise.sessions.length,
      algo_records: m.algo.solve_records,
    },
  });
}
