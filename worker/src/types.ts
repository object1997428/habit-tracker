/**
 * 타입 정의 — Spring의 DTO(record) 역할
 *
 * Env는 `npx wrangler types`가 wrangler.jsonc를 보고 자동으로 만든 타입이에요(DB: D1Database).
 * 비밀값(Secret)은 설정 파일에 없어서 여기서 직접 붙여요.
 */
export type AppEnv = Env & {
  HOOK_SECRET: string;
  READ_TOKEN?: string; // 조회 API용 토큰. 없으면 조회 API는 아무도 못 써요
  ADMIN_TOKEN?: string; // 리포트 수동 실행용 토큰. 없으면 아무도 못 써요
  GEMINI_API_KEY?: string; // Google AI Studio에서 발급한 Gemini API 키
  GITHUB_WEBHOOK_SECRET?: string; // 넣으면 GitHub 서명을 확인해요
  GITHUB_TOKEN?: string; // 저장소가 비공개일 때 backfill에만 필요해요
};

/* ---------- HC Webhook이 보내는 JSON ---------- */
// 아직 안 쓰는 키(steps, heart_rate …)는 타입에 안 적어요. JSON에 있어도 무시돼요.

export interface HcMetadata {
  id?: string; // Health Connect 기록 ID — 실제로 매번 오는지 raw_events로 확인 예정
  data_origin?: string;
  last_modified_time?: string;
}

export interface HcSleepStage {
  stage: string | number; // "1" 깸, "4" 얕은, "5" 깊은, "6" 렘 (문자열로 와요)
  start_time: string;
  end_time: string;
  duration_seconds?: number;
}

export interface HcSleep {
  session_end_time: string;
  duration_seconds: number;
  stages?: HcSleepStage[];
  metadata?: HcMetadata;
}

export interface HcExercise {
  type: number | string; // Health Connect 운동 번호 (79 걷기, 70 근력 …). 테스트 샘플은 "running"처럼 글자로 와요
  start_time: string;
  end_time: string;
  duration_seconds: number;
  metadata?: HcMetadata;
}

export interface HcActiveCalories {
  calories: number | string;
  start_time: string;
  end_time: string;
}

export interface HcPayload {
  timestamp?: string;
  sleep?: HcSleep[];
  exercise?: HcExercise[];
  active_calories?: HcActiveCalories[];
}

/* ---------- GitHub ---------- */

/** push 웹훅의 commits[] 한 개 */
export interface GithubPushCommit {
  id?: string; // 커밋 SHA
  message: string;
  timestamp: string;
}

export interface GithubPushPayload {
  commits?: GithubPushCommit[];
}

/** GitHub API(GET /repos/:repo/commits) 응답 한 개 — backfill에서 써요 */
export interface GithubApiCommit {
  sha: string;
  commit: { message: string; author: { date: string } };
}