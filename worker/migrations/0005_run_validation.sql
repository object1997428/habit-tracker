-- 3단계 ③: LLM 답을 코드로 검증한 결과(JSON)를 시도마다 남겨요.
-- 숫자가 지표에 있는지, 관계·제안 개수 규칙을 지켰는지.
-- NULL = 검증하지 않음 (0~2단계 기록, 응답을 못 받은 시도, 검증이 없는 버전)
ALTER TABLE report_runs ADD COLUMN validation TEXT;
