/**
 * GitHub 알고리즘 풀이 처리 — BaekjoonHub 자동 커밋을 algo_solves에 저장
 *
 *   POST /github/<HOOK_SECRET>                         ← GitHub 저장소 웹훅(push 이벤트)
 *   GET  /github/<HOOK_SECRET>/backfill?since=YYYY-MM-DD ← 지난 커밋 한 번에 채우기
 *
 * 커밋 메시지 첫 줄이 "[level 0] Title: 문제명, Time: …" 인 것만 골라요.
 * 같은 날 같은 문제는 UNIQUE 제약 + ON CONFLICT DO NOTHING으로 한 번만 남아요.
 */
import type { AppEnv, GithubApiCommit, GithubPushPayload } from "../types";
import { kDate, nowIso, parseDate } from "../lib/time";

const GH_REPO = "object1997428/Problem-Solving";
const ALGO_RE = /^\[([^\]]+)\]\s*Title:\s*(.+?),\s*Time:/;

interface Solve {
  day: string;
  level: string;
  title: string;
  sha: string | null;
  at: string;
}

export async function handleGithub(req: Request, env: AppEnv, url: URL): Promise<Response> {
  try {
    if (url.pathname.endsWith("/backfill")) {
      if (req.method !== "GET") return new Response("method not allowed", { status: 405 });
      return await backfill(env, url);
    }
    if (req.method !== "POST") return new Response("habit-tracker github ok");

    const raw = await req.text();
    if (env.GITHUB_WEBHOOK_SECRET) {
      const ok = await verifySig(env.GITHUB_WEBHOOK_SECRET, raw, req.headers.get("X-Hub-Signature-256"));
      if (!ok) return new Response("bad signature", { status: 401 });
    }

    const ev = req.headers.get("X-GitHub-Event");
    if (ev === "ping") return Response.json({ ok: true, ping: true });
    if (ev !== "push") return Response.json({ ok: true, skipped: ev });

    await env.DB.prepare("INSERT INTO raw_events (source, received_at, body) VALUES ('github', ?, ?)")
      .bind(nowIso(), raw)
      .run();

    const body = JSON.parse(raw) as GithubPushPayload;
    const solves = (body.commits ?? []).map((c) => toSolve(c.message, c.timestamp, c.id ?? null));
    return Response.json({ ok: true, log: await saveSolves(env, solves) });
  } catch (err) {
    console.error(String(err));
    return Response.json({ ok: false, error: String(err) }, { status: 500 });
  }
}

/** 지난 커밋 채우기: GitHub API에서 since 이후 커밋을 100개씩 최대 10페이지 */
async function backfill(env: AppEnv, url: URL): Promise<Response> {
  const since =
    url.searchParams.get("since") ?? new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  const solves: (Solve | null)[] = [];
  for (let page = 1; page <= 10; page++) {
    const r = await fetch(
      `https://api.github.com/repos/${GH_REPO}/commits?since=${since}T00:00:00%2B09:00&per_page=100&page=${page}`,
      {
        headers: {
          "User-Agent": "habit-tracker",
          Accept: "application/vnd.github+json",
          ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}),
        },
      },
    );
    if (!r.ok) throw new Error(`github ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const arr = (await r.json()) as GithubApiCommit[];
    for (const c of arr) solves.push(toSolve(c.commit.message, c.commit.author.date, c.sha));
    if (arr.length < 100) break;
  }
  return Response.json({ ok: true, since, log: await saveSolves(env, solves) });
}

/** 커밋 하나 → 풀이 기록 (알고리즘 커밋이 아니면 null) */
function toSolve(message: string, timestamp: string, sha: string | null): Solve | null {
  const m = ALGO_RE.exec(String(message ?? "").split("\n")[0]);
  const t = parseDate(timestamp);
  if (!m || !t) return null;
  return { day: kDate(t), level: m[1].trim(), title: m[2].trim(), sha, at: t.toISOString() };
}

async function saveSolves(env: AppEnv, list: (Solve | null)[]): Promise<string[]> {
  const solves = list.filter((s): s is Solve => s !== null);
  if (!solves.length) return ["no algo commits"];

  const results = await env.DB.batch(
    solves.map((s) =>
      env.DB.prepare(
        `INSERT INTO algo_solves (local_date, level, title, commit_sha, committed_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(local_date, level, title) DO NOTHING`,
      ).bind(s.day, s.level, s.title, s.sha, s.at),
    ),
  );
  // meta.changes가 1이면 새로 들어간 것, 0이면 이미 있던 것
  return solves.map((s, i) => `algo ${s.day} [${s.level}] ${s.title} ${results[i].meta.changes ? "added" : "exists"}`);
}

/** GitHub 웹훅 서명 확인 (HMAC-SHA256). 글자 비교는 시간이 일정하게 걸리도록 끝까지 비교해요 */
async function verifySig(secret: string, raw: string, header: string | null): Promise<boolean> {
  if (!header || !header.startsWith("sha256=")) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(raw)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const got = header.slice(7);
  if (got.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}
