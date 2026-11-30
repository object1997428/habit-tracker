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
import { loadWeekRaw } from "./data";
import { runAndSave } from "./runner";

export const PROMPT_V0 = "다음은 내 지난주 수면·운동·공부 기록이야. 주간 리포트를 써줘.";

export async function runV0(env: AppEnv, weekStart: string, model: string) {
  const { data, rows } = await loadWeekRaw(env, weekStart);
  const prompt = `${PROMPT_V0}\n\n${JSON.stringify(data)}`;
  return runAndSave(env, { weekStart, version: "v0", model, prompt, rows });
}