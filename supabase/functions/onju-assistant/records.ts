// 사용자 기록 읽기. 반드시 "로그인한 그 사용자의 권한"으로 만든 클라이언트(UserDb)만 받는다.
// RLS(own_rows)가 본인 행만 돌려주고, 여기서도 user_id 조건을 한 번 더 건다.
// 소모임처럼 다른 사람이 쓴 글이 섞인 테이블은 읽지 않는다(다른 사람의 글이 지시처럼 작동하는 것을 막기 위해).
import { calendarDayNumber, type GoalSnapshot, type PracticeSnapshot, type RecordSnapshot } from './actions.ts'

interface Query extends PromiseLike<{ data: unknown; error: unknown }> {
  eq(column: string, value: unknown): Query
  gte(column: string, value: unknown): Query
  lte(column: string, value: unknown): Query
  order(column: string, options?: { ascending?: boolean }): Query
  range(from: number, to: number): Query
}
/** supabase-js 클라이언트 중 이 파일이 쓰는 부분만. */
export interface UserDb { from(table: string): { select(columns: string): Query } }

interface Rule { from: string; days: number[]; active: boolean }
export interface Practice extends PracticeSnapshot {
  goalId: string | null
  createdDate: string
  rules: Rule[]
}
export interface WeeklyGoal { id: string; title: string; startDate: string; endDate: string; targetCount: number; linkedId: string | null }
export interface Bundle { title: string; habitIds: string[] }
export interface LogEntry { practiceId: string; date: string; status: 'done' | 'skipped' | 'substitute' | 'none'; memo: string }
export interface DiaryEntry { date: string; mood: string; content: string }
export interface Review { year: number; week: number; personalRate: number; faithRate: number; comment: string; intention: string }

export interface RecordSource {
  practices(): Promise<Practice[]>
  goals(): Promise<{ monthly: GoalSnapshot[]; weekly: WeeklyGoal[]; slots: number }>
  bundles(): Promise<Bundle[]>
  logs(from: string, to: string): Promise<LogEntry[]>
  diary(from: string, to: string): Promise<DiaryEntry[]>
  lastReview(): Promise<Review | null>
}

const PAGE = 1000, MAX_PAGES = 6
type Row = Record<string, unknown>
const str = (v: unknown) => typeof v === 'string' ? v : ''
const int = (v: unknown, fallback = 0) => typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback

export function addDays(iso: string, n: number): string {
  return new Date((calendarDayNumber(iso) + n) * 86400000).toISOString().slice(0, 10)
}
export const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay()

/** 서버의 UTC 시각을 사용자의 현지 날짜로 바꾼다. */
export function localDate(stamp: unknown, timeZone: string): string {
  if (typeof stamp !== 'string') return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(stamp)) return stamp
  const value = new Date(stamp)
  if (Number.isNaN(value.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(value)
}

export function toDays(frequency: unknown, customDays?: unknown): number[] {
  const clean = (list: unknown) => Array.isArray(list)
    ? [...new Set(list.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b) : []
  if (Array.isArray(frequency)) return clean(frequency)
  if (frequency === 'weekdays') return [1, 2, 3, 4, 5]
  if (frequency === 'weekends') return [0, 6]
  if (frequency === 'custom') return clean(customDays)
  return [0, 1, 2, 3, 4, 5, 6]
}

function rules(history: unknown): Rule[] {
  if (!Array.isArray(history)) return []
  return history.filter((r): r is Row => typeof r === 'object' && r !== null && typeof (r as Row).from === 'string')
    .map(r => ({ from: r.from as string, days: toDays(r.frequency, r.customDays), active: r.active !== false }))
}

/** 그 날짜에 하기로 되어 있었는지. 앱의 scheduleHistory 규칙(변경일부터 새 규칙, 이전 날짜는 보존)과 같다. */
export function isDue(p: Practice, date: string): boolean {
  if (p.createdDate && p.createdDate > date) return false
  if (!p.rules.length) return !p.archived && p.days.includes(weekday(date))
  const rule = p.rules.filter(r => r.from <= date).sort((a, b) => b.from.localeCompare(a.from))[0]
  return !!rule && rule.active && rule.days.includes(weekday(date))
}

export function snapshotOf(practices: Practice[], goals: { monthly: GoalSnapshot[]; slots: number }, today: string): RecordSnapshot {
  return {
    today, goals: goals.monthly, goalSlots: goals.slots,
    practices: practices.map(({ id, target, category, title, emoji, days, when, twoMinuteHabit, archived }) =>
      ({ id, target, category, title, emoji, days, when, twoMinuteHabit, archived })),
  }
}

export function createRecordSource(db: UserDb, userId: string, timeZone: string): RecordSource {
  async function all(table: string, columns: string, owner: string, order: string[], filter: (q: Query) => Query = q => q): Promise<Row[]> {
    const rows: Row[] = []
    for (let page = 0; page < MAX_PAGES; page++) {
      let query = filter(db.from(table).select(columns).eq(owner, userId))
      for (const column of order) query = query.order(column)
      const { data, error } = await query.range(page * PAGE, page * PAGE + PAGE - 1)
      if (error) throw new Error(`records_read_failed:${table}`)
      const batch = Array.isArray(data) ? data as Row[] : []
      rows.push(...batch)
      if (batch.length < PAGE) return rows
    }
    throw new Error(`records_too_many:${table}`)
  }
  const between = (from: string, to: string) => (q: Query) => q.gte('date', from).lte('date', to)

  return {
    async practices() {
      const [habits, routines] = await Promise.all([
        all('habits', 'id,title,emoji,frequency,custom_days,when_text,goal_id,two_minute_habit,archived_at,schedule_history,created_at', 'user_id', ['created_at', 'id']),
        all('daily_routines', 'id,title,emoji,type,frequency,is_active,when_text,two_minute_habit,goal_id,archived_at,schedule_history,created_at', 'user_id', ['created_at', 'id']),
      ])
      return [
        ...habits.map((r): Practice => ({
          id: str(r.id), target: 'habit', category: 'personal', title: str(r.title), emoji: str(r.emoji),
          days: toDays(r.frequency, r.custom_days), when: str(r.when_text), twoMinuteHabit: str(r.two_minute_habit),
          archived: !!r.archived_at, goalId: str(r.goal_id) || null, createdDate: localDate(r.created_at, timeZone), rules: rules(r.schedule_history),
        })),
        ...routines.map((r): Practice => ({
          id: str(r.id), target: 'routine', category: r.type === 'faith' ? 'faith' : 'personal', title: str(r.title), emoji: str(r.emoji),
          days: toDays(r.frequency), when: str(r.when_text), twoMinuteHabit: str(r.two_minute_habit),
          archived: !!r.archived_at || r.is_active === false, goalId: str(r.goal_id) || null, createdDate: localDate(r.created_at, timeZone), rules: rules(r.schedule_history),
        })),
      ]
    },
    async goals() {
      const [monthly, weekly, profile] = await Promise.all([
        all('monthly_goals', 'id,title,category,start_date,end_date,description', 'user_id', ['start_date', 'id']),
        all('weekly_goals', 'id,title,start_date,end_date,target_count,linked_id', 'user_id', ['start_date', 'id']),
        all('profiles', 'goal_slots', 'id', []),
      ])
      return {
        monthly: monthly.map(r => ({
          id: str(r.id), title: str(r.title), category: r.category === 'faith' ? 'faith' as const : 'personal' as const,
          startDate: str(r.start_date), endDate: str(r.end_date), description: str(r.description),
        })),
        weekly: weekly.map(r => ({
          id: str(r.id), title: str(r.title), startDate: str(r.start_date), endDate: str(r.end_date),
          targetCount: int(r.target_count, 3), linkedId: str(r.linked_id) || null,
        })),
        slots: Math.min(5, Math.max(3, int(profile[0]?.goal_slots, 3))),
      }
    },
    async bundles() {
      const rows = await all('personal_routines', 'title,habit_ids,created_at,id', 'user_id', ['created_at', 'id'])
      return rows.map(r => ({ title: str(r.title), habitIds: Array.isArray(r.habit_ids) ? r.habit_ids.map(str) : [] }))
    },
    async logs(from, to) {
      const [habit, routine] = await Promise.all([
        all('habit_logs', 'habit_id,date,completed,skipped,substitute', 'user_id', ['date', 'habit_id'], between(from, to)),
        all('routine_logs', 'routine_id,date,completed,skipped,memo', 'user_id', ['date', 'routine_id'], between(from, to)),
      ])
      const status = (r: Row): LogEntry['status'] => r.completed ? (r.substitute ? 'substitute' : 'done') : r.skipped ? 'skipped' : 'none'
      return [
        ...habit.map(r => ({ practiceId: str(r.habit_id), date: str(r.date), status: status(r), memo: '' })),
        ...routine.map(r => ({ practiceId: str(r.routine_id), date: str(r.date), status: status(r), memo: str(r.memo) })),
      ]
    },
    async diary(from, to) {
      const rows = await all('diary_entries', 'date,mood,content', 'user_id', ['date'], between(from, to))
      return rows.map(r => ({ date: str(r.date), mood: str(r.mood), content: str(r.content) }))
    },
    async lastReview() {
      const { data, error } = await db.from('weekly_reviews').select('year,week_number,personal_rate,faith_rate,comment,intention,completed_at')
        .eq('user_id', userId).order('year', { ascending: false }).order('week_number', { ascending: false }).range(0, 4)
      if (error) throw new Error('records_read_failed:weekly_reviews')
      const row = (Array.isArray(data) ? data as Row[] : []).find(r => r.completed_at)
      return row ? { year: int(row.year), week: int(row.week_number), personalRate: int(row.personal_rate), faithRate: int(row.faith_rate),
        comment: str(row.comment), intention: str(row.intention) } : null
    },
  }
}
