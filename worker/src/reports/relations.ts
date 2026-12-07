/**
 * 실험 2단계 — 관계(F5)를 코드로 계산
 *
 * v2 1차에서 관계 재료를 주지 않았더니 LLM이 관계를 지어내거나("운동한 날 활동량 집중") 얼버무렸어요.
 * 그래서 궁금한 관계는 사람이 정의하고, 계산은 이 코드가 해요. LLM은 눈에 띄는 걸 골라 해석만 해요.
 *
 * 정의 (12/2 확정)
 *   - 기간: 리포트 주를 포함한 최근 4주(28일). 7일로는 "2일 vs 5일" 비교라 우연과 구분이 안 돼서요.
 *     기록을 모으기 시작한 날보다 앞은 빼요(밤샌 날로 잘못 세지 않게).
 *   - 표본 규칙: 비교하는 그룹 중 하나라도 3번 미만이면 "판단 보류"(insufficient). 값은 null로 넘겨요.
 *   - 주 수면: 깬 날짜별로 가장 긴 잠. (12/7) LLM에 넘기는 rules 문구는 "주된 잠"으로 써요. "주 수면"을 "주(週)"로 읽은 적이 있어서요.
 *   - 낮잠(12/3 변경): 주 수면이 아니면서 10:00~20:00(한국 시간)에 시작한 잠, 길이 상관없음.
 *     처음엔 "3시간 미만"이었는데, 낮잠이 길어져 애매하게 잔 경우(예: 11/26 16:50~20:21, 3.52시간)가
 *     빠져서 본인이 느끼는 낮잠과 맞지 않았어요(if문 비교에서 발견).
 *   - 늦게 잠듦: 주 수면을 03:00~17:00(한국 시간) 사이에 시작.
 *   A. 늦게 잠든 주 수면 vs 아닌 주 수면 → 평균 길이
 *   B. 그날 총 수면 5시간 미만(밤샌 날 포함)인 날 vs 아닌 날 → 다음 날 총 수면 평균
 *   C. 직전 주 수면이 끝나고 다음 주 수면이 시작하기 전에 낮잠이 있었나 → 다음 주 수면이 늦게 시작한 비율
 *   D. 이번 주 vs 직전 3주 평균 → 평균 수면, 늦게 잠든 날 수, 규칙성(가장 차이 나는 두 날의 시각 차이)
 *   차이(m4, 12/7): A·B·C·D마다 두 값의 차이를 코드가 계산해서 같이 넘겨요.
 *     11/30 주 리포트에서 LLM이 "직전 3주 대비 1.34시간 감소"(7.18 − 5.84)처럼 직접 뺐고,
 *     숫자 검증(받은 숫자만 허용)에 걸렸어요. 검증을 느슨하게 하지 않고 계산을 코드로 옮겼어요.
 */
import type { AppEnv } from "../types";
import { sundayOf } from "./data";
import type { SleepRow } from "./metrics";
import { kstClock, round2, widestPair } from "../lib/clock";

export const MIN_N = 3;
const LATE_FROM_MIN = 3 * 60; // 03:00
const LATE_TO_MIN = 17 * 60; // 17:00 (이 시각 전까지)
const SHORT_SLEEP_SEC = 5 * 3600;
const NAP_FROM_MIN = 10 * 60; // 10:00
const NAP_TO_MIN = 20 * 60; // 20:00 (이 시각 전까지)
const WINDOW_WEEKS = 4;

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** 늦게 잠들었는지: 시작 시각이 03:00 이상 17:00 미만 */
export function isLateBed(startIso: string) {
  const { min } = kstClock(startIso);
  return min >= LATE_FROM_MIN && min < LATE_TO_MIN;
}

/** 낮잠인지: 주 수면이 아닌 잠 중 시작 시각이 10:00 이상 20:00 미만 */
function isNapStart(startIso: string) {
  const { min } = kstClock(startIso);
  return min >= NAP_FROM_MIN && min < NAP_TO_MIN;
}

/** 차이도 코드가 계산 (m4): 둘 중 하나라도 없으면(판단 보류) null */
const diff = (a: number | null, b: number | null) => (a === null || b === null ? null : round2(a - b));

/** 두 그룹 중 하나라도 3번 미만이면 판단 보류 */
const status = (...ns: number[]) => (ns.every((n) => n >= MIN_N) ? "ok" : "insufficient");

/** 깬 날짜별 주 수면(가장 긴 잠)과 그날 총 수면 */
function byWakeDay(rows: SleepRow[]) {
  const map = new Map<string, SleepRow[]>();
  for (const s of rows) map.set(s.local_date, [...(map.get(s.local_date) ?? []), s]);
  const days = new Map<string, { main: SleepRow; totalSec: number; naps: SleepRow[] }>();
  for (const [date, list] of map) {
    const main = list.reduce((a, b) => (b.duration_sec > a.duration_sec ? b : a));
    days.set(date, {
      main,
      totalSec: list.reduce((sum, s) => sum + s.duration_sec, 0),
      naps: list.filter((s) => s !== main && isNapStart(s.start_at)),
    });
  }
  return days;
}

/** 한 주(월~일) 수면 요약: D에서 이번 주와 직전 주들을 같은 방법으로 재려고 */
function weekSleepSummary(days: ReturnType<typeof byWakeDay>, weekStart: string) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const present = dates.filter((d) => days.has(d)).map((d) => days.get(d)!);
  const bed = widestPair(present.map((d) => kstClock(d.main.start_at)));
  const wake = widestPair(present.map((d) => kstClock(d.main.end_at)));
  return {
    week_start: weekStart,
    avg_sleep_hours: round2(present.reduce((sum, d) => sum + d.totalSec, 0) / 3600 / 7),
    late_bed_days: present.filter((d) => isLateBed(d.main.start_at)).length,
    bed_widest_hours: bed?.diff_hours ?? null,
    wake_widest_hours: wake?.diff_hours ?? null,
  };
}

/** DB 없이 계산하는 부분 (테스트하기 쉽게 분리) */
export function relationsFromRows(rows: SleepRow[], weekStart: string, firstRecord: string | null) {
  const weekEnd = sundayOf(weekStart);
  const windowStart = addDays(weekStart, -7 * (WINDOW_WEEKS - 1));
  const from = firstRecord && firstRecord > windowStart ? firstRecord : windowStart;
  const days = byWakeDay(rows.filter((r) => r.local_date >= from && r.local_date <= weekEnd));

  const dates: string[] = [];
  for (let d = from; d <= weekEnd; d = addDays(d, 1)) dates.push(d);

  /* A. 늦게 잠든 주 수면 vs 아닌 주 수면 → 길이 */
  const mains = [...days.values()].map((d) => d.main);
  const lateMains = mains.filter((m) => isLateBed(m.start_at));
  const otherMains = mains.filter((m) => !isLateBed(m.start_at));
  const aStatus = status(lateMains.length, otherMains.length);
  const hours = (xs: SleepRow[]) => (aStatus === "ok" ? round2(avg(xs.map((m) => m.duration_sec)) / 3600) : null);

  /* B. 5시간 미만 잔 날 vs 아닌 날 → 다음 날 총 수면 (기록 없는 날 = 0시간) */
  const total = (d: string) => days.get(d)?.totalSec ?? 0;
  const pairs = dates.slice(0, -1).map((d) => ({ today: total(d), next: total(addDays(d, 1)) }));
  const shortDays = pairs.filter((p) => p.today < SHORT_SLEEP_SEC);
  const okDays = pairs.filter((p) => p.today >= SHORT_SLEEP_SEC);
  const bStatus = status(shortDays.length, okDays.length);
  const nextHours = (xs: typeof pairs) => (bStatus === "ok" ? round2(avg(xs.map((p) => p.next)) / 3600) : null);

  /* C. 깨어 있는 동안 낮잠이 있었나 → 그다음 주 수면이 늦게 시작했나 */
  const sortedMains = [...mains].sort((a, b) => a.start_at.localeCompare(b.start_at));
  const naps = [...days.values()].flatMap((d) => d.naps);
  const gaps = sortedMains.slice(1).map((m, i) => {
    const prevEnd = sortedMains[i].end_at;
    const hadNap = naps.some((n) => n.start_at >= prevEnd && n.end_at <= m.start_at);
    return { hadNap, late: isLateBed(m.start_at) };
  });
  const afterNap = gaps.filter((g) => g.hadNap);
  const noNap = gaps.filter((g) => !g.hadNap);
  const cStatus = status(afterNap.length, noNap.length);
  const lateGroup = (xs: typeof gaps) => {
    const late = xs.filter((g) => g.late).length;
    return { n: xs.length, late_count: late, late_rate: cStatus === "ok" ? round2(late / xs.length) : null };
  };

  /* D. 이번 주 vs 직전 3주 평균 (기록을 모으기 전 주는 빼요) */
  const prevWeeks = [1, 2, 3].map((k) => addDays(weekStart, -7 * k)).filter((w) => !firstRecord || w >= firstRecord);
  const dStatus = status(prevWeeks.length);
  const thisWeek = weekSleepSummary(days, weekStart);
  const prev = prevWeeks.map((w) => weekSleepSummary(days, w));
  const mean = (f: (x: (typeof prev)[number]) => number | null) => {
    const xs = prev.map(f).filter((x): x is number => x !== null);
    return dStatus === "ok" && xs.length ? round2(avg(xs)) : null;
  };

  const napGroup = lateGroup(afterNap);
  const noNapGroup = lateGroup(noNap);
  const baselineAvg = {
    avg_sleep_hours: mean((x) => x.avg_sleep_hours),
    late_bed_days: mean((x) => x.late_bed_days),
    bed_widest_hours: mean((x) => x.bed_widest_hours),
    wake_widest_hours: mean((x) => x.wake_widest_hours),
  };

  return {
    window: { start: from, end: weekEnd, days: dates.length, first_record: firstRecord },
    min_n: MIN_N,
    rules: {
      main_sleep: "깬 날짜별 가장 긴 잠 (이하 \"주된 잠\")",
      late_bed: "주된 잠을 03:00~17:00 사이에 시작",
      short_sleep: "그날 총 수면 5시간 미만(기록 없는 날 = 0시간)",
      nap: "주된 잠이 아니면서 10:00~20:00에 시작한 잠(길이 상관없음)",
    },
    late_bed_vs_length: {
      status: aStatus,
      late: { n: lateMains.length, avg_hours: hours(lateMains) },
      other: { n: otherMains.length, avg_hours: hours(otherMains) },
      late_minus_other_hours: diff(hours(lateMains), hours(otherMains)),
    },
    short_sleep_next_day: {
      status: bStatus,
      short: { n: shortDays.length, avg_next_day_hours: nextHours(shortDays) },
      other: { n: okDays.length, avg_next_day_hours: nextHours(okDays) },
      short_minus_other_hours: diff(nextHours(shortDays), nextHours(okDays)),
    },
    nap_then_late_bed: {
      status: cStatus,
      after_nap: napGroup,
      no_nap: noNapGroup,
      after_minus_no_nap_rate: diff(napGroup.late_rate, noNapGroup.late_rate),
    },
    this_week_vs_baseline: {
      status: dStatus,
      baseline_weeks: prevWeeks.length,
      this_week: thisWeek,
      baseline_avg: baselineAvg,
      // 이번 주 − 직전 3주 평균 (음수면 이번 주가 더 작음)
      this_minus_baseline: {
        avg_sleep_hours: diff(thisWeek.avg_sleep_hours, baselineAvg.avg_sleep_hours),
        late_bed_days: diff(thisWeek.late_bed_days, baselineAvg.late_bed_days),
        bed_widest_hours: diff(thisWeek.bed_widest_hours, baselineAvg.bed_widest_hours),
        wake_widest_hours: diff(thisWeek.wake_widest_hours, baselineAvg.wake_widest_hours),
      },
    },
  };
}

export async function computeRelations(env: AppEnv, weekStart: string) {
  const weekEnd = sundayOf(weekStart);
  const windowStart = addDays(weekStart, -7 * (WINDOW_WEEKS - 1));
  const [rows, first] = await env.DB.batch([
    env.DB.prepare(
      "SELECT start_at, end_at, duration_sec, local_date FROM sleep_sessions_dedup WHERE local_date BETWEEN ? AND ? ORDER BY start_at",
    ).bind(windowStart, weekEnd),
    env.DB.prepare("SELECT MIN(local_date) AS first FROM sleep_sessions_dedup"),
  ]);
  const firstRecord = (first.results[0] as { first: string | null } | undefined)?.first ?? null;
  return relationsFromRows(rows.results as unknown as SleepRow[], weekStart, firstRecord);
}
