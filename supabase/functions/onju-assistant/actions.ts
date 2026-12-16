// 온주 AI 비서가 "제안"할 수 있는 변경의 모양과 서버 검사.
// 모델이 낸 도구 입력은 그대로 믿지 않는다. 여기서 사용자의 현재 기록과 대조해 검사하고,
// 통과한 것만 정해진 모양(ChangeAction)으로 바꿔 저장한다. 실제 반영은 사용자가 확인 버튼을 누른 뒤
// 앱이 기존 저장 경로(스토어 → 아웃박스 → save_* RPC)로 한다. 이 함수는 사용자 기록을 직접 쓰지 않는다.

export type PracticeKind = 'habit' | 'faith_routine'
export type PracticeTarget = 'habit' | 'routine'

export interface PracticeFields {
  title?: string
  emoji?: string
  /** 요일 번호(0=일 … 6=토), 정렬·중복 제거됨. 7개면 매일. */
  days?: number[]
  when?: string
  twoMinuteHabit?: string
}

export interface GoalFields {
  /** 목표 문장(앱에서는 "나는 …하는 사람이야" 한 줄이 곧 목표 이름이다). */
  title?: string
  description?: string
}

export type ChangeAction =
  | { type: 'create_practice'; kind: PracticeKind; title: string; emoji: string; days: number[]; when: string; twoMinuteHabit?: string; goalId?: string; /** 카드에 보여 줄 연결 목표 이름 */ goalTitle?: string }
  | { type: 'update_practice'; target: PracticeTarget; id: string; title: string; before: PracticeFields; after: PracticeFields }
  | { type: 'archive_practice'; target: PracticeTarget; id: string; title: string }
  | { type: 'create_goal'; title: string; category: 'personal' | 'faith'; startDate: string; endDate: string; description?: string }
  | { type: 'update_goal'; id: string; title: string; before: GoalFields; after: GoalFields }

/** 검사에 쓰는 사용자의 현재 기록(로그인한 사용자 권한으로 읽은 것). */
export interface PracticeSnapshot {
  id: string
  target: PracticeTarget
  /** 신앙 루틴이면 'faith', 그 밖은 'personal' */
  category: 'personal' | 'faith'
  title: string
  emoji: string
  days: number[]
  when: string
  twoMinuteHabit: string
  archived: boolean
}

export interface GoalSnapshot {
  id: string
  title: string
  category: 'personal' | 'faith'
  startDate: string
  endDate: string
  description: string
}

export interface RecordSnapshot {
  today: string
  practices: PracticeSnapshot[]
  goals: GoalSnapshot[]
  goalSlots: number
}

export const MAX_CHANGES = 5
const LIMITS = { title: 40, goalTitle: 80, emoji: 8, when: 40, twoMinuteHabit: 60, description: 300 }
const MAX_GOAL_DAYS = 366
const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토']
const ACTIONS = ['create_habit', 'create_faith_routine', 'update_practice', 'archive_practice', 'create_goal', 'update_goal']

export class ChangeError extends Error {}

const fail = (message: string): never => { throw new ChangeError(message) }
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)

/** 한 줄 글자. 줄바꿈·제어 문자는 받지 않는다(카드에 그대로 보이는 글이라서). */
function text(input: Record<string, unknown>, key: string, max: number, required: true): string
function text(input: Record<string, unknown>, key: string, max: number, required?: false): string | undefined
function text(input: Record<string, unknown>, key: string, max: number, required = false): string | undefined {
  const raw = input[key]
  if (raw === undefined || raw === null) return required ? fail(`${key}가 필요합니다`) : undefined
  if (typeof raw !== 'string') return fail(`${key}는 글자여야 합니다`)
  const value = raw.trim()
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(value)) return fail(`${key}에 줄바꿈이나 제어 문자를 넣을 수 없습니다`)
  if (!value) return required ? fail(`${key}가 비었습니다`) : undefined
  if ([...value].length > max) return fail(`${key}는 ${max}자 이하여야 합니다`)
  return value
}

function days(input: Record<string, unknown>): number[] | undefined {
  const raw = input.days
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw) || raw.length === 0) return fail('days는 요일 번호 배열(0=일 … 6=토)이며 비울 수 없습니다. 매일이면 [0,1,2,3,4,5,6]')
  if (raw.some(d => !Number.isInteger(d) || d < 0 || d > 6)) return fail('days의 값은 0~6 정수여야 합니다')
  return [...new Set(raw as number[])].sort((a, b) => a - b)
}

export function calendarDayNumber(iso: unknown): number {
  if (typeof iso !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(iso) || iso.startsWith('0000')) return NaN
  const stamp = Date.parse(`${iso}T00:00:00Z`)
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === iso ? stamp / 86400000 : NaN
}

function date(input: Record<string, unknown>, key: string): string | undefined {
  const raw = input[key]
  if (raw === undefined || raw === null) return undefined
  if (!Number.isFinite(calendarDayNumber(raw))) return fail(`${key}는 실제 달력 날짜(YYYY-MM-DD)여야 합니다`)
  return raw as string
}

function checkPeriod(start: string, end: string, today: string) {
  if (start > end) fail('종료일은 시작일과 같거나 뒤여야 합니다')
  if (end < today) fail('종료일이 이미 지났습니다')
  if (calendarDayNumber(end) - calendarDayNumber(start) + 1 > MAX_GOAL_DAYS) fail('목표 기간은 최대 1년입니다')
}

export function describeDays(d: number[]): string {
  const key = d.join()
  if (d.length === 7) return '매일'
  if (key === '1,2,3,4,5') return '평일'
  if (key === '0,6') return '주말'
  return d.map(n => DAY_LABELS[n]).join('·')
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function validateOne(raw: unknown, snap: RecordSnapshot, usedIds: Set<string>, pendingTitles: Set<string>): ChangeAction {
  if (!isRecord(raw)) return fail('각 변경은 객체여야 합니다')
  const action = raw.action
  if (typeof action !== 'string' || !ACTIONS.includes(action)) {
    return fail(`지원하지 않는 action입니다: ${String(action).slice(0, 40)}. 가능한 값: ${ACTIONS.join(', ')}. 삭제·체크·할 일·소모임은 앱에서 사용자가 직접 합니다`)
  }

  const claim = (id: unknown): string => {
    if (!isUuid(id)) return fail('id는 get_overview가 돌려준 id여야 합니다')
    if (usedIds.has(id)) return fail('한 제안 안에서 같은 항목을 두 번 바꿀 수 없습니다')
    usedIds.add(id)
    return id
  }

  if (action === 'create_habit' || action === 'create_faith_routine') {
    const kind: PracticeKind = action === 'create_habit' ? 'habit' : 'faith_routine'
    const title = text(raw, 'title', LIMITS.title, true)
    const category = kind === 'habit' ? 'personal' : 'faith'
    const clash = snap.practices.some(p => !p.archived && p.title === title && (kind === 'habit' ? p.target === 'habit' : p.category === 'faith'))
    if (clash || pendingTitles.has(`${kind}:${title}`)) return fail(`같은 이름의 ${kind === 'habit' ? '습관' : '신앙 루틴'}이 이미 있습니다: ${title}`)
    pendingTitles.add(`${kind}:${title}`)
    let goalId: string | undefined, goalTitle: string | undefined
    if (raw.goal_id !== undefined && raw.goal_id !== null) {
      if (kind !== 'habit') return fail('goal_id는 습관에만 연결할 수 있습니다')
      const goal = snap.goals.find(g => g.id === raw.goal_id)
      if (!goal) return fail('goal_id에 해당하는 목표가 없습니다')
      if (goal.category !== category || goal.endDate < snap.today) return fail('끝났거나 분류가 다른 목표에는 연결할 수 없습니다')
      goalId = goal.id; goalTitle = goal.title
    }
    const twoMinuteHabit = kind === 'habit' ? text(raw, 'two_minute_habit', LIMITS.twoMinuteHabit) : undefined
    return {
      type: 'create_practice', kind, title,
      emoji: text(raw, 'emoji', LIMITS.emoji) ?? (kind === 'habit' ? '✨' : '🙏'),
      days: days(raw) ?? [0, 1, 2, 3, 4, 5, 6],
      when: text(raw, 'when', LIMITS.when) ?? '',
      ...(twoMinuteHabit ? { twoMinuteHabit } : {}),
      ...(goalId ? { goalId, goalTitle } : {}),
    }
  }

  if (action === 'update_practice' || action === 'archive_practice') {
    const id = claim(raw.id)
    const current = snap.practices.find(p => p.id === id)
    if (!current) return fail('id에 해당하는 습관·루틴이 없습니다. get_overview로 id를 다시 확인하세요')
    if (current.archived) return fail(`이미 보관한 항목입니다: ${current.title}`)
    if (action === 'archive_practice') return { type: 'archive_practice', target: current.target, id, title: current.title }
    const wanted: PracticeFields = {
      title: text(raw, 'title', LIMITS.title), emoji: text(raw, 'emoji', LIMITS.emoji), days: days(raw),
      when: text(raw, 'when', LIMITS.when), twoMinuteHabit: text(raw, 'two_minute_habit', LIMITS.twoMinuteHabit),
    }
    const before: PracticeFields = {}, after: PracticeFields = {}
    for (const key of ['title', 'emoji', 'days', 'when', 'twoMinuteHabit'] as const) {
      const next = wanted[key]
      if (next === undefined || same(next, current[key])) continue
      Object.assign(before, { [key]: current[key] })
      Object.assign(after, { [key]: next })
    }
    if (!Object.keys(after).length) return fail('지금 값과 달라지는 항목이 없습니다')
    if (after.title && snap.practices.some(p => p.id !== id && !p.archived && p.target === current.target && p.title === after.title)) {
      return fail(`같은 이름의 항목이 이미 있습니다: ${after.title}`)
    }
    return { type: 'update_practice', target: current.target, id, title: current.title, before, after }
  }

  if (action === 'create_goal') {
    const category = raw.category
    if (category !== 'personal' && category !== 'faith') return fail('category는 personal 또는 faith')
    const startDate = date(raw, 'start_date') ?? snap.today
    const endDate = date(raw, 'end_date') ?? fail('end_date가 필요합니다')
    checkPeriod(startDate, endDate, snap.today)
    const description = text(raw, 'description', LIMITS.description)
    return { type: 'create_goal', title: text(raw, 'title', LIMITS.goalTitle, true), category, startDate, endDate, ...(description ? { description } : {}) }
  }

  const id = claim(raw.id)
  const current = snap.goals.find(g => g.id === id)
  if (!current) return fail('id에 해당하는 목표가 없습니다. get_overview로 id를 다시 확인하세요')
  // 기간을 바꾸면 진척 수치가 달라져서, 앱의 목표 수정 화면에서 변경 전/후를 확인하고 바꾸게 한다.
  if ((raw.start_date !== undefined && raw.start_date !== null) || (raw.end_date !== undefined && raw.end_date !== null)) {
    return fail('목표 기간(start_date, end_date)은 여기서 바꿀 수 없습니다. 앱의 목표 수정 화면에서 사용자가 직접 바꾼다고 안내하세요')
  }
  const wanted: GoalFields = { title: text(raw, 'title', LIMITS.goalTitle), description: text(raw, 'description', LIMITS.description) }
  const before: GoalFields = {}, after: GoalFields = {}
  for (const key of ['title', 'description'] as const) {
    const next = wanted[key]
    if (next === undefined || next === current[key]) continue
    before[key] = current[key]
    after[key] = next
  }
  if (!Object.keys(after).length) return fail('지금 값과 달라지는 항목이 없습니다')
  return { type: 'update_goal', id, title: current.title, before, after }
}

/** 모델이 낸 propose_changes 입력을 검사한다. 하나라도 틀리면 전체를 거절한다(부분 반영 없음). */
export function validateChanges(input: unknown, snap: RecordSnapshot): ChangeAction[] {
  if (!isRecord(input) || !Array.isArray(input.changes)) return fail('changes 배열이 필요합니다')
  if (input.changes.length === 0) return fail('changes가 비었습니다')
  if (input.changes.length > MAX_CHANGES) return fail(`한 번에 최대 ${MAX_CHANGES}개까지 제안할 수 있습니다`)
  const usedIds = new Set<string>(), pendingTitles = new Set<string>()
  const actions = input.changes.map((raw, index) => {
    try { return validateOne(raw, snap, usedIds, pendingTitles) }
    catch (error) {
      if (error instanceof ChangeError) throw new ChangeError(`changes[${index}]: ${error.message}`)
      throw error
    }
  })
  const active = snap.goals.filter(g => g.endDate >= snap.today).length
  const creating = actions.filter(a => a.type === 'create_goal').length
  if (creating && active + creating > snap.goalSlots) {
    fail(`진행 중인 목표는 최대 ${snap.goalSlots}개입니다(지금 ${active}개). 목표를 더 만들 수 없다고 사용자에게 알려 주세요`)
  }
  return actions
}

const quote = (v: string | undefined) => v ? `"${v}"` : '없음'

/** 확인 카드에 보여 줄 문장. 모델의 글이 아니라 검사를 통과한 값으로 서버가 만든다. */
export function describeChange(a: ChangeAction): string {
  switch (a.type) {
    case 'create_practice': {
      const parts = [describeDays(a.days), a.when, a.twoMinuteHabit ? `2분 습관: ${a.twoMinuteHabit}` : '', a.goalId ? `목표 "${a.goalTitle ?? ''}"에 연결` : ''].filter(Boolean)
      return `${a.kind === 'habit' ? '습관' : '신앙 루틴'} 추가: ${a.emoji} ${a.title} (${parts.join(', ')})`
    }
    case 'update_practice': {
      const parts: string[] = []
      if (a.after.title !== undefined) parts.push(`이름 ${quote(a.before.title)} → ${quote(a.after.title)}`)
      if (a.after.emoji !== undefined) parts.push(`아이콘 ${a.before.emoji || '없음'} → ${a.after.emoji}`)
      if (a.after.days !== undefined) parts.push(`요일 ${describeDays(a.before.days ?? [])} → ${describeDays(a.after.days)}`)
      if (a.after.when !== undefined) parts.push(`시간 ${quote(a.before.when)} → ${quote(a.after.when)}`)
      if (a.after.twoMinuteHabit !== undefined) parts.push(`2분 습관 ${quote(a.before.twoMinuteHabit)} → ${quote(a.after.twoMinuteHabit)}`)
      return `"${a.title}" 수정: ${parts.join(', ')} (오늘부터 적용, 지난 기록은 그대로)`
    }
    case 'archive_practice':
      return `"${a.title}" 보관: 목록에서 내리고 지난 기록은 남겨요 (언제든 복원 가능)`
    case 'create_goal':
      return `${a.category === 'faith' ? '신앙' : '개인'} 목표 추가: ${a.title} (${a.startDate} ~ ${a.endDate}${a.description ? `, 설명: ${a.description}` : ''})`
    case 'update_goal': {
      const parts: string[] = []
      if (a.after.title !== undefined) parts.push(`이름 ${quote(a.before.title)} → ${quote(a.after.title)}`)
      if (a.after.description !== undefined) parts.push(`설명 ${quote(a.before.description)} → ${quote(a.after.description)}`)
      return `목표 "${a.title}" 수정: ${parts.join(', ')}`
    }
  }
}
