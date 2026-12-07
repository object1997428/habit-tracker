/**
 * 리포트 불러오기 — 두 가지 모드
 *   live : Worker API를 조회 토큰과 함께 불러요. 토큰은 이 브라우저(localStorage)에만 저장해요.
 *   demo : public/demo/<주>.json (실제 리포트를 저장해 둔 것)을 읽어요. 토큰 없이 누구나 볼 수 있어요.
 * 개인 수면 기록이라 토큰을 화면 코드에 넣지 않아요. 브라우저 코드는 누구나 볼 수 있으니까요.
 */
import type { WeeklyReport } from './types'

const API_BASE = import.meta.env.VITE_API_BASE ?? 'https://habit-tracker.object1997.workers.dev'

/** 데모로 넣어 둔 주 (public/demo에 같은 이름의 파일이 있어야 해요) */
export const DEMO_WEEKS = ['2026-11-23', '2026-11-30']

export type Mode = 'demo' | 'live'

export class ApiError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

export async function loadReport(mode: Mode, week: string, token: string): Promise<WeeklyReport> {
  const res =
    mode === 'demo'
      ? await fetch(`/demo/${week}.json`)
      : await fetch(`${API_BASE}/reports?week=${week}`, { headers: { Authorization: `Bearer ${token}` } })

  // 서버는 실패해도 { ok: false, error } JSON을 돌려줘요
  const body = await res.json().catch(() => null)
  if (!res.ok || !body?.ok) {
    if (res.status === 401) throw new ApiError('조회 토큰이 맞지 않아요', 401)
    if (res.status === 404) throw new ApiError(mode === 'demo' ? '데모 데이터가 없는 주예요' : '아직 만들어지지 않은 주예요', 404)
    throw new ApiError(body?.error ?? `불러오지 못했어요 (HTTP ${res.status})`, res.status)
  }
  return body as WeeklyReport
}

/* 토큰 저장: 브라우저 설정에 따라 localStorage가 막혀 있을 수 있어서 try로 감싸요 */
const TOKEN_KEY = 'habit-tracker.read-token'
export function readSavedToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}
export function saveToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* 저장 못 해도 이번 화면에서는 쓸 수 있어요 */
  }
}
