/**
 * CORS — 브라우저(React 화면)에서 이 API를 부를 수 있게 허락하는 헤더
 *
 * 브라우저는 다른 주소(localhost:5173 → habit-tracker.workers.dev)로 보낸 요청의 응답을
 * 서버가 "이 주소는 허락해"라고 헤더로 말해줘야만 화면 코드에 넘겨줘요.
 * curl은 브라우저가 아니라서 CORS와 상관없이 동작해요.
 */

// 허락할 화면 주소. React를 배포하면 그 주소를 여기에 추가해요.
const ALLOWED_ORIGINS = ['http://localhost:5173', 'https://habit-tracker-web.object1997.workers.dev'];

/** 요청한 화면 주소가 허락 목록에 있으면 CORS 헤더를, 없으면 빈 헤더를 돌려줘요 */
export function corsHeaders(req: Request): Record<string, string> {
	const origin = req.headers.get('Origin');
	if (!origin || !ALLOWED_ORIGINS.includes(origin)) return {};
	return {
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Methods': 'GET, OPTIONS',
		'Access-Control-Allow-Headers': 'Authorization, Content-Type',
		'Access-Control-Max-Age': '86400', // 사전 요청(OPTIONS) 결과를 하루 동안 기억
		Vary: 'Origin', // 주소마다 응답이 다르다는 걸 캐시에 알려줘요
	};
}

/**
 * 사전 요청(preflight) 응답
 * 브라우저는 Authorization 헤더를 붙인 요청을 보내기 전에 OPTIONS로 "보내도 돼?"를 먼저 물어봐요.
 * 이 요청에는 토큰이 없어서, 인증 검사 전에 따로 답해줘야 해요.
 */
export function preflight(req: Request): Response {
	return new Response(null, { status: 204, headers: corsHeaders(req) });
}

/** JSON 응답에 CORS 헤더를 붙여서 만들어요 */
export function jsonWithCors(req: Request, data: unknown, status = 200): Response {
	return Response.json(data, {
		status,
		headers: { ...corsHeaders(req), 'Cache-Control': 'no-store' }, // 개인 데이터라 캐시하지 않기
	});
}
