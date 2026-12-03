/**
 * Gemini API 호출 — SDK 없이 fetch로 직접 (POST …/models/<모델>:generateContent)
 *
 * 추가: 타임아웃
 * 정상 응답은 2.2~5초 였기 때문에, 타임아웃은 15초로 잡음.
 * 
 * 무슨 일이 있었는지는 전부 돌려줘요(원문, 상태 코드, 토큰 수, 걸린 시간). 호출한 쪽이 그대로 저장해요.
 *
 * model이 "mock"이면 진짜로 부르지 않고 가짜 응답을 돌려줘요. 하루 호출 한도를 아끼면서 코드만 테스트할 때 써요.
 */

export interface GeminiResult {
  ok: boolean; // HTTP 200이고 답변 문장이 있으면 true
  httpStatus: number | null; // 네트워크 자체가 실패하면 null
  raw: string | null; // 응답 원문
  text: string | null; // 답변 문장 (parts의 text를 이어 붙인 것)
  finishReason: string | null;
  modelVersion: string | null;
  responseId: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  error: string | null;
}

/** generateContent 응답 중 우리가 쓰는 부분만 적은 타입 */
interface GenerateContentResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  modelVersion?: string;
  responseId?: string;
  error?: { code?: number; message?: string; status?: string };
}

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

/**
 * generationConfig: 답변 생성 설정. 1b에서는 { responseMimeType, responseJsonSchema }로 JSON 형식을 강제해요.
 * 안 넘기면 요청에 넣지 않아요(0단계, 1a와 똑같은 요청).
 */
export async function callGemini(
  apiKey: string,
  model: string,
  prompt: string,
  generationConfig?: Record<string, unknown>,
  timeoutMs: number = 15_000,
): Promise<GeminiResult> {
  const started = Date.now();
  let httpStatus: number | null = null;
  let raw: string | null = null;

  try {
    if (model === "mock") {
      httpStatus = 200;
      raw = JSON.stringify({
        candidates: [{ content: { parts: [{ text: "(mock) 가짜 주간 리포트예요. 진짜 LLM은 부르지 않았어요." }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0 },
        modelVersion: "mock",
        responseId: "mock",
      });
    } else {
      const res = await fetch(`${BASE}/${model}:generateContent`, {
        method: "POST",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          ...(generationConfig ? { generationConfig } : {}),
        }),
      });
      httpStatus = res.status;
      raw = await res.text();
    }
  } catch (err) {
    // 응답 자체를 못 받은 경우 (네트워크 오류 등)

    if(err instanceof Error && err.name === "TimeoutError"){
      return empty(started, null, null, `${timeoutMs}ms 이상 응답을 받지 못함`);
    }

    return empty(started, null, null, `fetch 실패: ${String(err)}`);
  }

  let body: GenerateContentResponse;
  try {
    body = JSON.parse(raw);
  } catch {
    return empty(started, httpStatus, raw, "응답이 JSON이 아님");
  }

  if (httpStatus !== 200) {
    return empty(started, httpStatus, raw, body.error?.message ?? `HTTP ${httpStatus}`);
  }

  const cand = body.candidates?.[0];
  // 답변이 여러 조각(parts)으로 올 수 있어서 이어 붙여요. 모델의 "생각" 조각(thought)은 빼요
  const text = (cand?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");

  return {
    ok: text.length > 0,
    httpStatus,
    raw,
    text: text || null,
    finishReason: cand?.finishReason ?? null,
    modelVersion: body.modelVersion ?? null,
    responseId: body.responseId ?? null,
    inputTokens: body.usageMetadata?.promptTokenCount ?? null,
    outputTokens: body.usageMetadata?.candidatesTokenCount ?? null,
    latencyMs: Date.now() - started,
    error: text ? null : "답변 문장이 비어 있음",
  };
}

function empty(started: number, httpStatus: number | null, raw: string | null, error: string): GeminiResult {
  return {
    ok: false,
    httpStatus,
    raw,
    text: null,
    finishReason: null,
    modelVersion: null,
    responseId: null,
    inputTokens: null,
    outputTokens: null,
    latencyMs: Date.now() - started,
    error,
  };
}