/**
 * 실험 v3 — 사실은 if문, 조언만 LLM (12/7)
 *
 * if문 기준선 블라인드 비교에서 정한 최종 설계예요.
 *   - 관계 문장과 규칙성 근거는 rule.ts(if문)가 써요. 항상 정확하고, 상식과 반대인 결과도 빠뜨리지 않아요.
 *   - LLM은 총평, 다음 주 수면 조언, 제안만 써요. 블라인드 비교에서 LLM이 잘했던 "관계를 엮어 다른 해결책 제시"만 맡겨요.
 * 응답 모양은 v2에서 칸을 뺀 것이라, 검증(validateReport)과 화면(AiSection)을 그대로 써요.
 *
 * 한 번에 하나씩 바꾸려고 두 가지로 나눠 실험해요.
 *   v3a: 칸만 줄이기
 *   v3b: v3a + 제약 5개 (기획서의 p3). 2단계부터 계속 남은 단정 표현·지어낸 원인·데이터와 반대되는 조언을 줄이려고
 *
 * 결과(12/7, 11/23 주 각 3번): 칸을 줄이자 반대 조언·지어낸 원인이 0, 제약을 넣자 단정 표현 3 → 1. 서비스는 v3b.
 * 실험 뒤 고친 것: "주 수면"(그날 가장 긴 잠)을 LLM이 "주(週)"로 읽어 "늦게 잠든 주"라고 써서 문구를 풀어 씀.
 */
import type { AppEnv } from "../types";
import { computeWeekMetrics, METRICS_VERSION } from "./metrics";
import { runAndSave } from "./runner";
import { validateReport } from "./validate";
import { metricsForLlm } from "./v2";

export const PROMPT_V3A = `다음은 코드로 계산한 내 지난주 수면·운동·공부 지표야. 시각은 모두 한국 시간이야.
지표와 관계 문장은 화면에 따로 보여줄 거야. 너는 이걸 바탕으로 세 가지만 써줘.
- summary: 지난주를 한두 문장으로 해석한 총평
- sleep.advice_next_week: 다음 주 수면 조언
- suggestions: 다음 주에 해볼 행동 3개 이하
숫자를 다시 계산하지 말고, 주어진 숫자만 근거로 써줘.

지표 읽는 법
- sleep.avg_sleep_hours: 한 주 수면 합계 ÷ 7일. 기록이 없는 날은 밤을 새운 날(0시간)이야.
- 날짜 옆의 weekday는 코드가 붙인 요일이야. 요일을 말할 때는 직접 계산하지 말고 이 값을 써.
- sleep.daily: date는 깬 날짜 기준이야. main_bed/main_wake는 그날 가장 긴 잠의 잠든·깬 시각이고, 잠든 날짜는 main_bed_date야.
- regularity.is_regular: 이미 정해진 결론이야. 가장 차이 나는 두 날의 잠든 시각, 깬 시각이 모두 limit_hours 이내면 규칙적이야.
- exercise: min_minutes분 이상인 운동만 셌어.
- activity.avg_active_calories: 한 주 활동 칼로리 합계 ÷ 7일.
- algo: 알고리즘 풀이 기록 수, 서로 다른 문제 수, 푼 날 수.
- relations: 이번 주를 포함한 최근 4주(window)로 계산한 관계야. 판단 기준은 rules에 있어.
  - late_bed_vs_length: 늦게 시작한 "그날 가장 긴 잠"과 아닌 것의 평균 길이.
  - ("주 수면"은 일주일이 아니라 그날 가장 긴 잠이라는 뜻이야.)
  - short_sleep_next_day: 5시간 미만 잔 날과 아닌 날의, 다음 날 총 수면 평균.
  - nap_then_late_bed: 낮잠이 있었을 때와 없었을 때, 그다음 "그날 가장 긴 잠"이 늦게 시작한 비율.
  - this_week_vs_baseline: 이번 주와 직전 3주 평균의 비교.
  - 두 값의 차이(…_minus_…, this_minus_baseline)도 계산해서 넣어 뒀어. 차이를 말할 때는 직접 빼지 말고 이 값을 써.
  - n은 각 그룹에 들어간 횟수야. status가 "insufficient"면 표본이 min_n보다 적어서 판단을 보류한 거니, 그 관계로는 결론을 내지 마.
- relations를 수면 조언과 다음 주 제안의 근거로 써줘.`;

/** v3b에서 더하는 제약 (기획서 p3) */
export const CONSTRAINTS_V3B = `
지켜야 할 것
1. "유의미하다", "상관관계" 같은 통계 표현을 쓰지 마. 통계 검정을 하지 않았어.
2. "~때문에", "~로 인해"처럼 원인을 단정하지 마. 데이터는 함께 일어난 것만 보여줘.
3. 데이터에 없는 원인(야간 활동, 스마트폰, 스트레스 등)을 추측하지 마.
4. 관계 데이터와 반대되는 조언을 하지 마. 차이가 없거나 판단 보류인 관계로는 조언하지 마.
5. 진단이나 의학적 처방처럼 들리는 말은 쓰지 마.`;

/** 응답 형식: 총평·조언·제안만 (v2에서 sleep.reason과 relations를 뺀 모양) */
const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    sleep: {
      type: "object",
      properties: { advice_next_week: { type: "string" } },
      required: ["advice_next_week"],
    },
    suggestions: { type: "array", items: { type: "string" }, maxItems: 3 },
  },
  required: ["summary", "sleep", "suggestions"],
};

export async function runV3(env: AppEnv, weekStart: string, model: string, variant: "a" | "b", timeoutMs?: number) {
  const m = await computeWeekMetrics(env, weekStart);
  const metrics = metricsForLlm(m);
  const instructions = variant === "a" ? PROMPT_V3A : PROMPT_V3A + "\n" + CONSTRAINTS_V3B;
  const prompt = `${instructions}\n\n${JSON.stringify(metrics)}`;

  return runAndSave(env, {
    weekStart,
    version: `v3${variant}-${METRICS_VERSION.slice(0, 2)}`, // "v3a-m6", "v3b-m6"
    model,
    prompt,
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: RESPONSE_SCHEMA },
    timeoutMs,
    validate: (text: string) => validateReport(text, metrics),
    rows: {
      sleep_sessions: m.sleep.sessions,
      exercise_sessions: m.exercise.sessions.length,
      algo_records: m.algo.solve_records,
    },
  });
}
