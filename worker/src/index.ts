/**
 * habit-tracker Worker — 진입점 (컨트롤러 역할)
 *
 * 주소를 보고 어느 핸들러로 보낼지만 정해요.
 *   POST /hook/<HOOK_SECRET>              → handlers/health.ts (HC Webhook)
 *   GET  /hook/<HOOK_SECRET>              → 살아있는지 확인용
 *   POST /github/<HOOK_SECRET>            → handlers/github.ts (GitHub push)
 *   GET  /github/<HOOK_SECRET>/backfill   → handlers/github.ts (지난 커밋 채우기)
 *   GET  /records?date=YYYY-MM-DD         → handlers/records.ts (조회 API, READ_TOKEN 필요)
 *   POST /admin/reports/run?week=YYYY-MM-DD&version=v0|v1a|v1b|v2|rule&model=…&timeout_ms=… → reports/ (리포트 실험 수동 실행, ADMIN_TOKEN 필요)
 *   POST /admin/reprocess                 → handlers/reprocess.ts (원본 다시 처리, ADMIN_TOKEN 필요)
 *   GET  /admin/metrics?week=YYYY-MM-DD   → reports/metrics.ts (한 주 지표 계산만, LLM 없음, ADMIN_TOKEN 필요)
 */
import type { AppEnv } from "./types";
import { handleHealth } from "./handlers/health";
import { handleGithub } from "./handlers/github";
import { handleRecords } from "./handlers/records";
import { preflight, jsonWithCors } from "./lib/cors";
import { isAuthorized } from "./lib/auth";
import { runV0 } from "./reports/v0";
import { runV1 } from "./reports/v1";
import { runV2 } from "./reports/v2";
import { runRule } from "./reports/rule";
import { isMonday } from "./reports/data";
import { reprocessHealth } from "./handlers/reprocess";
import { computeWeekMetrics } from "./reports/metrics";

const DEFAULT_MODEL = "gemini-3.8-flash";

export default {
	// 모든 요청이 오면 이 fetch함수를 불러준다.
	// req: 들어온 요청, env: 설정파일에 연결해둔 것들(env.DB, env.HOOK_SECRET)
	//
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);

    // 조회 API: 브라우저 사전 요청(OPTIONS)은 토큰 없이 답하고, 실제 요청은 토큰 확인
    if (url.pathname === "/records") {
      if (req.method === "OPTIONS") return preflight(req);
      if (req.method !== "GET") return jsonWithCors(req, { ok: false, error: "method not allowed" }, 405);
      if (!isAuthorized(req, env.READ_TOKEN)) return jsonWithCors(req, { ok: false, error: "unauthorized" }, 401);
      return handleRecords(req, env, url);
    }

    // 리포트 실험 수동 실행: ADMIN_TOKEN이 있어야 해요 (조회 토큰과 따로)
    if (url.pathname === "/admin/reports/run") {
      if (req.method !== "POST") return Response.json({ ok: false, error: "method not allowed" }, { status: 405 });
      if (!isAuthorized(req, env.ADMIN_TOKEN)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
      const week = url.searchParams.get("week");
      const version = url.searchParams.get("version") ?? "v0";
      const model = url.searchParams.get("model") ?? DEFAULT_MODEL;
      if (!isMonday(week)) return Response.json({ ok: false, error: "week는 월요일 날짜(YYYY-MM-DD)여야 해요" }, { status: 400 });
      // 3단계: 타임아웃을 일부러 짧게 줘서 실패를 재현하는 테스트용. 안 넘기면 기본값(15초)
      const timeoutParam = url.searchParams.get("timeout_ms");
      const timeoutMs = timeoutParam === null ? undefined : Number(timeoutParam);
      if (timeoutMs !== undefined && !(Number.isInteger(timeoutMs) && timeoutMs > 0))
        return Response.json({ ok: false, error: "timeout_ms는 1 이상의 정수(ms)여야 해요" }, { status: 400 });
      if (version === "v0") return Response.json({ ok: true, ...(await runV0(env, week, model)) });
      if (version === "v1a") return Response.json({ ok: true, ...(await runV1(env, week, model, "a")) });
      if (version === "v1b") return Response.json({ ok: true, ...(await runV1(env, week, model, "b")) });
      if (version === "v2") return Response.json({ ok: true, ...(await runV2(env, week, model, timeoutMs)) });
      if (version === "rule") return Response.json({ ok: true, ...(await runRule(env, week)) });
      return Response.json({ ok: false, error: `아직 없는 버전: ${version}` }, { status: 400 });
    }

    // 한 주 지표 계산 결과만 보기 (LLM 없음): 코드 계산이 SQL 정답과 맞는지 확인용 (ADMIN_TOKEN 필요)
    if (url.pathname === "/admin/metrics") {
      if (req.method !== "GET") return Response.json({ ok: false, error: "method not allowed" }, { status: 405 });
      if (!isAuthorized(req, env.ADMIN_TOKEN)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
      const week = url.searchParams.get("week");
      if (!isMonday(week)) return Response.json({ ok: false, error: "week는 월요일 날짜(YYYY-MM-DD)여야 해요" }, { status: 400 });
      return Response.json({ ok: true, ...(await computeWeekMetrics(env, week)) });
    }

    // 원본 다시 처리: raw_events의 삼성헬스 원본을 지금 코드로 다시 저장 (ADMIN_TOKEN 필요)
    if (url.pathname === "/admin/reprocess") {
      if (req.method !== "POST") return Response.json({ ok: false, error: "method not allowed" }, { status: 405 });
      if (!isAuthorized(req, env.ADMIN_TOKEN)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
      return Response.json({ ok: true, ...(await reprocessHealth(env)) });
    }

    // 웹훅: 주소에 비밀값이 있어야 열려요
    const secret = env.HOOK_SECRET;
    if (!secret) return new Response("not found", { status: 404 }); // 비밀값이 없으면 아무것도 열지 않아요

    const hookPath = `/hook/${secret}`;
    const githubPath = `/github/${secret}`;

    if (url.pathname === hookPath) {
      if (req.method === "GET") return new Response("habit-tracker ok");
      if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
      return handleHealth(req, env);
    }

	// HC 웹훅은 로그인을 못하니까, 비밀 주소를 아는 사람만 보낼 수 있게 한 것.
	// 비밀값으로 요청보내면, github로 보내기
    if (url.pathname === githubPath || url.pathname === `${githubPath}/backfill`) {
      return handleGithub(req, env, url);
    }

	//
    return new Response("not found", { status: 404 });
  },
  // 이 객체가 Worker 형식에 맞는지 TypeScript가 검사 -> env.DB에 자동완성됨
} satisfies ExportedHandler<AppEnv>;
