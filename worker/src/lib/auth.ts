/**
 * 조회 API 인증 — Authorization: Bearer <READ_TOKEN>
 *
 * 웹훅 비밀값(HOOK_SECRET)과 일부러 따로 둬요.
 * 조회 토큰은 브라우저에 들어가서 노출될 가능성이 더 높으니, 새더라도 "읽기"만 가능하게 하려는 거예요.
 */

/** 헤더의 토큰이 맞는지 확인. 글자 비교는 시간이 일정하게 걸리도록 끝까지 비교해요 */
export function isAuthorized(req: Request, token: string | undefined): boolean {
  if (!token) return false; // 토큰 설정이 빠졌으면 아무도 못 봐요
  const header = req.headers.get("Authorization") ?? "";
  if (!header.startsWith("Bearer ")) return false;
  return safeEqual(header.slice(7), token);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}