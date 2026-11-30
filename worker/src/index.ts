/**
 * habit-tracker Worker — 진입점 (컨트롤러 역할)
 *
 * 주소를 보고 어느 핸들러로 보낼지만 정해요.
 *   POST /hook/<HOOK_SECRET>              → handlers/health.ts (HC Webhook)
 *   GET  /hook/<HOOK_SECRET>              → 살아있는지 확인용
 *   POST /github/<HOOK_SECRET>            → handlers/github.ts (GitHub push)
 *   GET  /github/<HOOK_SECRET>/backfill   → handlers/github.ts (지난 커밋 채우기)
 *   GET  /records?date=YYYY-MM-DD         → handlers/records.ts (조회 API, READ_TOKEN 필요)
 */
import type { AppEnv } from "./types";
import { handleHealth } from "./handlers/health";
import { handleGithub } from "./handlers/github";
import { handleRecords } from "./handlers/records";
import { preflight, jsonWithCors } from "./lib/cors";
import { isAuthorized } from "./lib/auth";

export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);

    // 조회 API: 브라우저 사전 요청(OPTIONS)은 토큰 없이 답하고, 실제 요청은 토큰 확인
    if (url.pathname === "/records") {
      if (req.method === "OPTIONS") return preflight(req);
      if (req.method !== "GET") return jsonWithCors(req, { ok: false, error: "method not allowed" }, 405);
      if (!isAuthorized(req, env.READ_TOKEN)) return jsonWithCors(req, { ok: false, error: "unauthorized" }, 401);
      return handleRecords(req, env, url);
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

    if (url.pathname === githubPath || url.pathname === `${githubPath}/backfill`) {
      return handleGithub(req, env, url);
    }

    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<AppEnv>;