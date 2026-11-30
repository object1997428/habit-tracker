-- 리포트 실험 실행 기록: LLM을 한 번 부를 때마다 한 줄
-- 실패해도 무슨 일이 있었는지 남겨서, 단계(v0, v1 …)끼리 비교할 수 있게 해요
CREATE TABLE report_runs (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  week_start     TEXT NOT NULL,     -- 그 주 월요일 (KST, YYYY-MM-DD)
  version        TEXT NOT NULL,     -- 실험 단계: 'v0', 'v1' …
  model          TEXT NOT NULL,     -- 요청한 모델 이름
  model_version  TEXT,              -- 응답에 담겨 온 실제 모델 (별칭이면 바뀔 수 있어서)
  prompt         TEXT NOT NULL,     -- LLM에 보낸 프롬프트 전체
  response_raw   TEXT,              -- 응답 원문 (네트워크 실패면 NULL)
  output_text    TEXT,              -- 응답에서 꺼낸 리포트 문장
  finish_reason  TEXT,              -- STOP(정상) / MAX_TOKENS(잘림) / SAFETY(필터) …
  response_id    TEXT,
  input_tokens   INTEGER,
  output_tokens  INTEGER,
  latency_ms     INTEGER NOT NULL,  -- 요청부터 응답까지 걸린 시간
  http_status    INTEGER,           -- 200, 503, 429 … (네트워크 실패면 NULL)
  status         TEXT NOT NULL,     -- 'ok' | 'error'
  error          TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_runs_week ON report_runs(week_start, version);
