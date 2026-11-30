/**
 * 실험 1단계 — 출력 형식(JSON) 지정
 *
 * 0단계에서 바꾸는 건 "출력 형식" 하나뿐이에요. 입력은 0단계와 똑같은 한 주 원본이에요.
 *   - v1a: 프롬프트로만 "이 JSON 형식으로 답해"라고 부탁
 *   - v1b: 프롬프트는 v1a와 글자까지 똑같고, API 기능(구조화된 출력)으로 형식을 강제
 * 이렇게 해야 v1a와 v1b의 차이가 "API 강제" 하나에서만 나와요.
 * 형식이 깨져도 고치지 않아요(대처는 3단계). json_ok와 SQL의 json_valid로 관찰만 해요.
 */
import type { AppEnv } from "../types";
import { loadWeekRaw } from "./data";
import { runAndSave } from "./runner";
import { PROMPT_V0 } from "./v0";

/** 프롬프트에 보여줄 형식 예시 (v1a, v1b 공통) */
const FORMAT_EXAMPLE = `{
  "summary": "한 줄 총평",
  "metrics": {
    "avg_sleep_hours": 0,
    "exercise_days": 0,
    "exercise_total_min": 0,
    "avg_active_calories": 0,
    "algo_count": 0
  },
  "sleep": {
    "is_regular": true,
    "reason": "규칙적/불규칙하다고 본 근거",
    "advice_next_week": "다음 주 수면 패턴 조언"
  },
  "relations": ["항목 간 관계"],
  "suggestions": ["다음 주 제안"]
}`;

export const PROMPT_V1 = `${PROMPT_V0}\n\n아래 JSON 형식으로만 답해줘.\n${FORMAT_EXAMPLE}`;

/** v1b에서 API에 넘기는 JSON 스키마 (위 예시와 같은 모양) */
const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    metrics: {
      type: "object",
      properties: {
        avg_sleep_hours: { type: "number" },
        exercise_days: { type: "integer" },
        exercise_total_min: { type: "number" },
        avg_active_calories: { type: "number" },
        algo_count: { type: "integer" },
      },
      required: ["avg_sleep_hours", "exercise_days", "exercise_total_min", "avg_active_calories", "algo_count"],
    },
    sleep: {
      type: "object",
      properties: {
        is_regular: { type: "boolean" },
        reason: { type: "string" },
        advice_next_week: { type: "string" },
      },
      required: ["is_regular", "reason", "advice_next_week"],
    },
    relations: { type: "array", items: { type: "string" } },
    suggestions: { type: "array", items: { type: "string" } },
  },
  required: ["summary", "metrics", "sleep", "relations", "suggestions"],
};

export async function runV1(env: AppEnv, weekStart: string, model: string, mode: "a" | "b") {
  const { data, rows } = await loadWeekRaw(env, weekStart);
  const prompt = `${PROMPT_V1}\n\n${JSON.stringify(data)}`;
  const generationConfig =
    mode === "b" ? { responseMimeType: "application/json", responseJsonSchema: RESPONSE_SCHEMA } : undefined;
  return runAndSave(env, { weekStart, version: `v1${mode}`, model, prompt, generationConfig, rows });
}
