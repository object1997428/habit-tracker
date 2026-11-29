-- 원본 보관: 실제 JSON 형태 확인 + 파싱 로직이 바뀌면 다시 처리할 수 있게
CREATE TABLE raw_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  source      TEXT NOT NULL,            -- 'health' | 'github'
  received_at TEXT NOT NULL,
  body        TEXT NOT NULL
);

-- 수면 세션: Health Connect 기록 ID로 upsert
CREATE TABLE sleep_sessions (
  id           TEXT PRIMARY KEY,        -- metadata.id
  start_at     TEXT NOT NULL,           -- UTC ISO
  end_at       TEXT NOT NULL,
  duration_sec INTEGER NOT NULL,
  local_date   TEXT NOT NULL,           -- 깬 날짜 (KST, YYYY-MM-DD)
  updated_at   TEXT NOT NULL
);
CREATE INDEX idx_sleep_date ON sleep_sessions(local_date);

-- 수면 단계: 세션이 다시 오면 지우고 새로 넣기
CREATE TABLE sleep_stages (
  session_id   TEXT NOT NULL REFERENCES sleep_sessions(id) ON DELETE CASCADE,
  stage        INTEGER NOT NULL,        -- 1 깸 / 4 얕은 / 5 깊은 / 6 렘
  start_at     TEXT NOT NULL,
  end_at       TEXT NOT NULL,
  duration_sec INTEGER NOT NULL
);
CREATE INDEX idx_stage_session ON sleep_stages(session_id);

-- 운동 세션: 전부 저장하고, 짧은 걷기 제외는 조회할 때
CREATE TABLE exercise_sessions (
  id           TEXT PRIMARY KEY,        -- metadata.id
  type         INTEGER NOT NULL,        -- HC 운동 번호
  start_at     TEXT NOT NULL,
  end_at       TEXT NOT NULL,
  duration_sec INTEGER NOT NULL,
  local_date   TEXT NOT NULL,           -- 시작 날짜 (KST)
  updated_at   TEXT NOT NULL
);
CREATE INDEX idx_exercise_date ON exercise_sessions(local_date);

-- 하루 합계: 활동 칼로리
CREATE TABLE daily_activity (
  local_date      TEXT PRIMARY KEY,
  active_calories INTEGER,
  updated_at      TEXT NOT NULL
);

-- 알고리즘 풀이: 같은 날 같은 문제는 한 번만
CREATE TABLE algo_solves (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  local_date   TEXT NOT NULL,           -- 커밋한 날짜 (KST)
  level        TEXT NOT NULL,           -- 'level 0'
  title        TEXT NOT NULL,
  commit_sha   TEXT,
  committed_at TEXT NOT NULL,
  UNIQUE (local_date, level, title)
);