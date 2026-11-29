/** 시간 도우미 — 날짜는 전부 한국 시간 기준으로 묶어요 */

const TZ = "Asia/Seoul";

const dateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** 시각 → 한국 날짜 "YYYY-MM-DD" (en-CA 형식이 마침 YYYY-MM-DD라서 써요) */
export function kDate(t: Date | number): string {
  return dateFmt.format(t);
}

/** 지금 시각 (UTC ISO 문자열) — DB에는 시각을 전부 UTC로 저장해요 */
export function nowIso(): string {
  return new Date().toISOString();
}

/** 문자열이 올바른 날짜인지 확인해서 Date로, 아니면 null */
export function parseDate(s: string | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}