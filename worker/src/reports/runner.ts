/**
 * 리포트 실험 공통 — LLM 호출 + report_runs에 기록
 *
 * 어느 단계든 "부르고, 무슨 일이 있었든 전부 저장"하는 부분은 같아서 한곳에 모았어요.
 * 추가: 재시도 로직, 검증 결과 저장
 */
import type { AppEnv } from '../types';
import { callGemini, type GeminiResult } from '../lib/gemini'; // GeminiResult는 실행할때 사용하지 않기때문에 타입으로 지정.
import { nowIso } from '../lib/time';
import type { ValidationResult } from './validate';

const MAX_ATTEMPTS = 2; //최대 시도 횟수
const RETRY_DELAY_MS = 2000; //재시도 대기 시간(ms)

export async function runAndSave(
	env: AppEnv,
	opts: {
		weekStart: string;
		version: string; // 'v0', 'v1a', 'v1b' …
		model: string;
		prompt: string;
		generationConfig?: Record<string, unknown>; // 1b처럼 API 옵션을 붙일 때
		timeoutMs?: number; // 3단계: 안 넘기면 callGemini의 기본값(15초)
		rows: Record<string, number>;
		validate?: (text: string) => ValidationResult;
	},
) {
	let r: GeminiResult | undefined;
	let saved: D1Result<Record<string, unknown>> | undefined;
	let attemptCount: number = 0;
	let validation: ValidationResult | null = null;

	for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
		r = await callGemini(env.GEMINI_API_KEY ?? '', opts.model, opts.prompt, opts.generationConfig, opts.timeoutMs);

		validation = r.ok && r.text && opts.validate ? opts.validate(r.text) : null;

		saved = await env.DB.prepare(
			`INSERT INTO report_runs (week_start, version, model, model_version, prompt, response_raw, output_text,
        finish_reason, response_id, input_tokens, output_tokens, latency_ms, http_status, status, error, created_at, attempt, validation)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
			.bind(
				opts.weekStart,
				opts.version,
				opts.model,
				r.modelVersion,
				opts.prompt,
				r.raw,
				r.text,
				r.finishReason,
				r.responseId,
				r.inputTokens,
				r.outputTokens,
				r.latencyMs,
				r.httpStatus,
				r.ok ? 'ok' : 'error',
				r.error,
				nowIso(),
				attempt,
				validation ? JSON.stringify(validation) : null,
			)
			.run();

		attemptCount++;

		if (attempt < MAX_ATTEMPTS) {
			if (isRetryable(r)) {
				await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
			} else break;
		}
	}

	if (!r || !saved) throw new Error('시도가 한 번도 실행되지 않음');

	// 관찰용: 답이 그대로 JSON으로 읽히는지만 확인해요 (고치지는 않아요)
	let jsonOk = false;
	if (r.text) {
		try {
			JSON.parse(r.text);
			jsonOk = true;
		} catch {
			jsonOk = false;
		}
	}

	return {
		run_id: saved.meta.last_row_id,
		version: opts.version,
		status: r.ok ? 'ok' : 'error',
		model: r.modelVersion ?? opts.model,
		http_status: r.httpStatus,
		finish_reason: r.finishReason,
		input_tokens: r.inputTokens,
		output_tokens: r.outputTokens,
		latency_ms: r.latencyMs,
		rows: opts.rows,
		json_ok: jsonOk,
		error: r.error,
		report: r.text,
		attempt: attemptCount,
		validation: validation,
	};
}

function isRetryable(r: GeminiResult): boolean {
	if (r.ok) return false;
	else if (r.httpStatus === null) return true;
	else if (r.httpStatus >= 500) return true;
	return false;
}
