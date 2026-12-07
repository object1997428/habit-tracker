/**
 * habit-tracker Worker — 진입점 (컨트롤러 역할)
 *
 * 주소를 보고 어느 핸들러로 보낼지만 정해요.
 *   POST /hook/<HOOK_SECRET>              → handlers/health.ts (HC Webhook)
 *   GET  /hook/<HOOK_SECRET>              → 살아있는지 확인용
 *   POST /github/<HOOK_SECRET>            → handlers/github.ts (GitHub push)
 *   GET  /github/<HOOK_SECRET>/backfill   → handlers/github.ts (지난 커밋 채우기)
 *   GET  /records?date=YYYY-MM-DD         → handlers/records.ts (조회 API, READ_TOKEN 필요)
 *   POST /admin/reports/run?week=YYYY-MM-DD&version=v0|v1a|v1b|v2|v3a|v3b|rule&model=…&timeout_ms=… → reports/ (리포트 실험 수동 실행, ADMIN_TOKEN 필요)
 *   POST /admin/reprocess                 → handlers/reprocess.ts (원본 다시 처리, ADMIN_TOKEN 필요)
 *   GET  /admin/metrics?week=YYYY-MM-DD   → reports/metrics.ts (한 주 지표 계산만, LLM 없음, ADMIN_TOKEN 필요)
 *   GET  /reports?week=YYYY-MM-DD         → handlers/reports.ts (저장된 주간 리포트 조회, READ_TOKEN 필요)
 *   POST /admin/reports/generate?week=…   → reports/generate.ts (주간 리포트 수동 생성·재생성, ADMIN_TOKEN 필요, 테스트용 model·timeout_ms)
 *   Cron (wrangler.jsonc triggers)        → scheduled() → 지난주 리포트 자동 생성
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
import { runV3 } from "./reports/v3";
import { isMonday } from "./reports/data";
import { reprocessHealth } from "./handlers/reprocess";
import { computeWeekMetrics } from "./reports/metrics";
import { handleReports } from "./handlers/reports";
import { generateWeeklyReport, lastWeekMonday } from "./reports/generate";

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

    // 주간 리포트 조회: /records와 같은 방식 (CORS + READ_TOKEN)
    if (url.pathname === "/reports") {
      if (req.method === "OPTIONS") return preflight(req);
      if (req.method !== "GET") return jsonWithCors(req, { ok: false, error: "method not allowed" }, 405);
      if (!isAuthorized(req, env.READ_TOKEN)) return jsonWithCors(req, { ok: false, error: "unauthorized" }, 401);
      return handleReports(req, env, url);
    }

    // 주간 리포트 수동 생성·재생성: Cron과 같은 함수를 불러요. 같은 주는 덮어써요 (ADMIN_TOKEN 필요)
    if (url.pathname === "/admin/reports/generate") {
      if (req.method !== "POST") return Response.json({ ok: false, error: "method not allowed" }, { status: 405 });
      if (!isAuthorized(req, env.ADMIN_TOKEN)) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
      const week = url.searchParams.get("week");
      if (!isMonday(week)) return Response.json({ ok: false, error: "week는 월요일 날짜(YYYY-MM-DD)여야 해요" }, { status: 400 });
      // 테스트용: model(예: mock), timeout_ms(예: 1)로 일부러 실패를 만들 수 있어요. 안 주면 Cron과 똑같이 동작
      const genModel = url.searchParams.get("model") ?? undefined;
      const genTimeout = url.searchParams.get("timeout_ms");
      const genTimeoutMs = genTimeout === null ? undefined : Number(genTimeout);
      if (genTimeoutMs !== undefined && !(Number.isInteger(genTimeoutMs) && genTimeoutMs > 0))
        return Response.json({ ok: false, error: "timeout_ms는 1 이상의 정수(ms)여야 해요" }, { status: 400 });
      return Response.json({ ok: true, ...(await generateWeeklyReport(env, week, genModel, genTimeoutMs)) });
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
      if (version === "v3a" || version === "v3b")
        return Response.json({ ok: true, ...(await runV3(env, week, model, version === "v3a" ? "a" : "b", timeoutMs)) });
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

  // Cron이 정해진 시각에 이 함수를 불러줘요 (요청이 아니라 시간이 계기)
  // waitUntil: 리포트 생성(LLM 호출 포함)이 끝날 때까지 Worker를 살려 두라는 뜻이에요
  async scheduled(controller, env, ctx) {
    const week = lastWeekMonday(new Date(controller.scheduledTime));
    ctx.waitUntil(
      generateWeeklyReport(env, week).then((r) => console.log("weekly report", JSON.stringify(r))),
    );
  },
  // 이 객체가 Worker 형식에 맞는지 TypeScript가 검사 -> env.DB에 자동완성됨
} satisfies ExportedHandler<AppEnv>;
