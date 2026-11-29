/**
 * habit-tracker Worker — 진입점 (컨트롤러 역할)
 *
 * 주소를 보고 어느 핸들러로 보낼지만 정해요.
 *   POST /hook/<HOOK_SECRET>              → handlers/health.ts (HC Webhook)
 *   GET  /hook/<HOOK_SECRET>              → 살아있는지 확인용
 *   POST /github/<HOOK_SECRET>            → handlers/github.ts (GitHub push)
 *   GET  /github/<HOOK_SECRET>/backfill   → handlers/github.ts (지난 커밋 채우기)
 */
import type { AppEnv } from "./types";
import { handleHealth } from "./handlers/health";
import { handleGithub } from "./handlers/github";

export default {
	// 모든 요청이 오면 이 fetch함수를 불러준다.
	// req: 들어온 요청, env: 설정파일에 연결해둔 것들(env.DB, env.HOOK_SECRET)
	// 
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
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