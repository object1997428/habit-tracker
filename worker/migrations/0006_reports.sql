-- 3단계: 화면에 보여줄 주간 리포트 최종본. 주(월요일)마다 한 줄.
-- report_runs는 LLM을 부를 때마다 한 줄(실험·디버깅용), reports는 사용자가 읽는 결과.
-- 실패 격리: 지표와 if문 문장을 먼저 저장(ai_status='pending')하고, LLM 결과는 나중에 채워요.
-- LLM이 실패해도 지표와 if문 문장은 남아요.
CREATE TABLE reports (
  week_start      TEXT PRIMARY KEY,  -- 그 주 월요일 (KST, YYYY-MM-DD). 같은 주를 다시 만들면 덮어써요
  metrics_version TEXT NOT NULL,     -- 어떤 지표 정의로 계산했는지 (m3-…)
  metrics_json    TEXT NOT NULL,     -- 코드가 계산한 지표 전체
  rule_json       TEXT NOT NULL,     -- if문 문장 (rule.ts)
  ai_status       TEXT NOT NULL,     -- 'pending' | 'ok' | 'warning'(검증 경고) | 'failed'
  ai_json         TEXT,              -- LLM 답 (JSON 문자열). 실패하면 NULL
  ai_error        TEXT,              -- 실패 이유
  validation      TEXT,              -- 검증 결과 (JSON)
  last_run_id     INTEGER,           -- 마지막 LLM 호출의 report_runs.id
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
