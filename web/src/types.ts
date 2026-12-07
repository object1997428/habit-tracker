/**
 * GET /reports?week= 응답 모양 (Worker의 handlers/reports.ts)
 * 화면에서 쓰는 칸만 적었어요. 지표 정의는 worker/src/reports/metrics.ts, relations.ts에 있어요.
 */

export type AiStatus = 'pending' | 'ok' | 'warning' | 'failed'

/** 판단 보류(insufficient)면 평균·비율·차이 값이 null */
type Status = 'ok' | 'insufficient'

export interface Metrics {
  week: { start: string; end: string }
  metrics_version: string
  sleep: {
    avg_sleep_hours: number
    days_with_sleep: number
    nights_without_sleep: number
    daily: {
      date: string
      weekday?: string
      total_hours: number
      sessions: number
      main_bed_date?: string
      main_bed: string
      main_wake: string
      /** 그날 잠 전부 (지표 m6부터). from_min/to_min = 깬 날 전날 18:00부터 몇 분째 */
      segments?: { main: boolean; bed: string; wake: string; hours: number; from_min: number; to_min: number }[]
    }[]
  }
  regularity: {
    limit_hours: number
    is_regular: boolean | null
    bed_widest: { diff_hours: number } | null
    wake_widest: { diff_hours: number } | null
  }
  exercise: { exercise_days: number; exercise_total_min: number }
  activity: { avg_active_calories: number; days_with_record: number }
  algo: { solve_records: number; distinct_problems: number; solve_days: number }
  relations: {
    this_week_vs_baseline: {
      status: Status
      baseline_weeks: number
      this_minus_baseline?: { avg_sleep_hours: number | null; late_bed_days: number | null }
    }
  }
}

/** if문 리포트(rule.ts)와 LLM 리포트(v2)는 모양이 같아요 */
export interface ReportText {
  summary: string
  sleep: { reason: string; advice_next_week: string }
  relations: string[]
  suggestions: string[]
}

export interface Validation {
  passed: boolean
  json_ok: boolean
  checked_numbers: number
  unknown_numbers: string[]
  count_errors: string[]
}

export interface WeeklyReport {
  ok: true
  week_start: string
  metrics_version: string
  metrics: Metrics
  rule: ReportText
  ai: {
    status: AiStatus
    report: ReportText | string | null // JSON이 아니면 글자 그대로 올 수 있어요
    error: string | null
    validation: Validation | null
  }
  updated_at: string
}
