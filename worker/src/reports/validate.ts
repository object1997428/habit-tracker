import { extractNumbers, allowedNumbers } from './numbers';

export interface ValidationResult {
	passed: boolean; // 아래가 전부 문제없으면 true
	json_ok: boolean; // 답이 JSON으로 읽혔는지
	checked_numbers: number; // 검사한 숫자 개수
	unknown_numbers: string[]; // 지표에 없는 숫자들 (예: ["4.8", "15%"])
	count_errors: string[]; // 예: ["suggestions 4개 (최대 3개)"]
}

const MAX_RELATIONS = 3;
const MAX_SUGGESTIONS = 3;
const TOLERANCE = 0.01 + 1e-9;

export function validateReport(text: string, metrics: unknown): ValidationResult {
	let report: {
		summary?: string;
		sleep?: { reason?: string; advice_next_week?: string };
		relations?: string[];
		suggestions?: string[];
	};

	// ① text를 JSON으로 읽기 (실패하면 바로 돌려주기)
	try {
		report = JSON.parse(text);
	} catch {
		return { passed: false, json_ok: false, checked_numbers: 0, unknown_numbers: [], count_errors: [] };
	}

	// ② 개수 검사 → count_errors에 모으기
	const count_errors: string[] = [];

	const relCount = report.relations?.length ?? 0;
	if (relCount > MAX_RELATIONS) {
		count_errors.push(`relations ${relCount}개 (최대 ${MAX_RELATIONS}개)`);
	}

	const sugCount = report.suggestions?.length ?? 0;
	if (sugCount > MAX_SUGGESTIONS) {
		count_errors.push(`suggestions ${sugCount}개 (최대 ${MAX_SUGGESTIONS}개)`);
	}

	// 숫자 대조
	const texts: string[] = [];
	if (report.summary) texts.push(report.summary);
	if (report.sleep?.reason) texts.push(report.sleep.reason);
	if (report.sleep?.advice_next_week) texts.push(report.sleep.advice_next_week);
	for (const s of report.relations ?? []) texts.push(s);
	for (const s of report.suggestions ?? []) texts.push(s);

	const allowed = allowedNumbers(metrics);
	const unknown_numbers: string[] = [];

	let checked_numbers: number = 0;

	for (const t of texts) {
		const numbers = extractNumbers(t);
		for (const n of numbers) {
			checked_numbers++;
			if (!allowed.some((a) => Math.abs(a - n.value) <= TOLERANCE)) {
				unknown_numbers.push(n.raw);
			}
		}
	}
	const passed = count_errors.length === 0 && unknown_numbers.length === 0;

	// ③ 결과 돌려주기
	return { passed, json_ok: true, checked_numbers, unknown_numbers, count_errors };
}
