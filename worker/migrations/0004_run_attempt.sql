-- 3단계 ②: 재시도를 하면 한 리포트에 LLM 호출이 여러 번 생겨요.
-- 시도마다 report_runs에 한 줄씩 남기고, 몇 번째 시도였는지 적어요.
-- 기존 기록(0~2단계)은 전부 첫 시도라서 기본값 1로 채워져요.
ALTER TABLE report_runs ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1;
