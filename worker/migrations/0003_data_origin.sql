-- 출처 앱 저장 + 중복을 거른 뷰
--
-- 같은 수면·운동이 삼성헬스(직접)와 Health Sync(복사) 두 경로로 들어와요.
-- 원본 테이블에는 전부 저장하고, 고르는 건 읽을 때(뷰) 해요.
--   - 규칙: 시작 시각이 같으면 같은 활동. 그중 삼성헬스 → Health Sync → 그 외 순으로 하나
--   - 한쪽에만 있는 기록은 그대로 남아요
--   - 근거: 11/28 저녁 수면 끝 시각이 삼성헬스 21:54, Health Sync 22:17로 달랐고,
--     실제는 21:54였음(본인 기록). 버피는 삼성헬스 13(맨몸 운동)이 Health Sync 70(근력)보다 실제에 가까움

ALTER TABLE sleep_sessions ADD COLUMN data_origin TEXT;
ALTER TABLE exercise_sessions ADD COLUMN data_origin TEXT;

CREATE VIEW sleep_sessions_dedup AS
SELECT id, start_at, end_at, duration_sec, local_date, updated_at, data_origin
FROM (
  SELECT s.*,
         ROW_NUMBER() OVER (
           PARTITION BY start_at
           ORDER BY CASE data_origin
                      WHEN 'com.sec.android.app.shealth' THEN 0
                      WHEN 'nl.appyhapps.healthsync' THEN 1
                      ELSE 2
                    END, id
         ) AS rn
  FROM sleep_sessions s
)
WHERE rn = 1;

CREATE VIEW exercise_sessions_dedup AS
SELECT id, type, start_at, end_at, duration_sec, local_date, updated_at, data_origin
FROM (
  SELECT e.*,
         ROW_NUMBER() OVER (
           PARTITION BY start_at
           ORDER BY CASE data_origin
                      WHEN 'com.sec.android.app.shealth' THEN 0
                      WHEN 'nl.appyhapps.healthsync' THEN 1
                      ELSE 2
                    END, id
         ) AS rn
  FROM exercise_sessions e
)
WHERE rn = 1;
