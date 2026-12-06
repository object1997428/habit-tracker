/**
 * 3단계 ③ 숫자 검증 도우미 — 글에서 숫자 뽑기, 지표로 허용 목록 만들기
 *
 * 검증의 판단(무엇을 통과로 볼지)은 validate.ts에 있고, 여기는 숫자를 꺼내는 일만 해요.
 *
 * 규칙
 *   - 숫자 = 정수 또는 소수 (7, 7.64). 정규식 /\d+(?:\.\d+)?/g
 *   - 숫자 바로 뒤에 %가 있으면 100으로 나눠요 (43% → 0.43). 지표의 비율이 0.43처럼 저장돼 있어서요.
 *   - "18:36"은 18과 36, "2026-11-26"은 2026, 11, 26으로 쪼개져요.
 *     지표와 답을 같은 규칙으로 쪼개니까, 시각과 날짜도 저절로 대조돼요.
 *   - 허용 목록 = 지표에 나오는 숫자 전부 + 그중 두 숫자의 차이(절댓값). 12/3 결정 (나)
 *     LLM이 받은 숫자끼리 빼서 "1.19시간 짧았다"처럼 쓰는 건 맞는 계산이라 통과시켜요.
 */

const NUMBER = /\d+(?:\.\d+)?/g;

/** 글에서 숫자를 순서대로 뽑아요. 원래 글자(raw)도 같이 돌려줘서, 실패한 숫자를 그대로 보여줄 수 있게 해요 */
export function extractNumbers(s: string): { raw: string; value: number }[] {
  const out: { raw: string; value: number }[] = [];
  for (const m of s.matchAll(NUMBER)) {
    const end = (m.index ?? 0) + m[0].length; // 숫자가 끝난 바로 다음 위치
    const isPercent = s[end] === "%";
    out.push({
      raw: isPercent ? `${m[0]}%` : m[0],
      value: isPercent ? Number(m[0]) / 100 : Number(m[0]),
    });
  }
  return out;
}

/** 지표 객체에 나오는 숫자 전부 + 두 숫자의 차이 */
export function allowedNumbers(metrics: unknown): number[] {
  // 지표를 문자열로 바꾼 뒤 같은 규칙으로 뽑아요. 객체 구조를 하나하나 따라갈 필요가 없어요.
  const base = [...new Set(extractNumbers(JSON.stringify(metrics)).map((n) => n.value))];
  const all = new Set(base);
  for (let i = 0; i < base.length; i++) {
    for (let j = i + 1; j < base.length; j++) {
      all.add(Math.round(Math.abs(base[i] - base[j]) * 100) / 100); // 1.1900000001 같은 소수 오차 정리
    }
  }
  return [...all];
}
