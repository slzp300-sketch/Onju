// AI가 쓰는 도구. 기록은 미리 넣지 않고 필요할 때 읽기 도구로 찾아본다.
// 쓰기 도구는 propose_changes 하나뿐이고, 그것도 "제안"만 만든다(반영은 사용자가 버튼으로 확인한 뒤 앱이 한다).
// 도구 목록과 설명은 대화 도중 바꾸지 않는다(캐시와 대화 연결이 깨진다). 바꾸면 prompt.ts의 PROMPT_VERSION을 올린다.
import { calendarDayNumber, describeDays } from './actions.ts'
import { addDays, isDue, weekday, type LogEntry, type Practice, type RecordSource } from './records.ts'
import type { ToolDefinition } from './provider.ts'

const range = {
  type: 'object',
  properties: { from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD (포함)' } },
  required: ['from', 'to'],
  additionalProperties: false,
}

export const TOOLS: ToolDefinition[] = [
  {
    name: 'get_overview',
    description: '오늘 날짜와 사용자의 현재 습관·신앙 루틴·루틴 묶음·월간 목표·이번 주 목표 목록(각 id 포함), 오늘 체크 현황을 돌려준다. 사용자의 상황을 알아야 하거나 id가 필요할 때 먼저 쓴다.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_logs',
    description: '기간 동안 습관·루틴의 날짜별 수행 기록(✓ 완료, △ 대체 습관으로 완료, ~ 쉬어가기, ✗ 못 함, · 아직)을 돌려준다. 기간은 최대 31일. ids를 비우면 보관하지 않은 전체.',
    inputSchema: {
      type: 'object',
      properties: { ...range.properties, ids: { type: 'array', items: { type: 'string' }, description: '습관·루틴 id' } },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_stats',
    description: '기간 동안 습관·루틴별 달성률과 요일별 달성률을 돌려준다(오늘은 진행 중이라 뺀다). 기간은 최대 62일.',
    inputSchema: range,
  },
  {
    name: 'get_notes',
    description: '기간 동안 사용자가 쓴 일기(기분, 내용)와 말씀·기도 메모, 가장 최근 주간 리뷰의 소감을 돌려준다. 기간은 최대 31일.',
    inputSchema: range,
  },
  {
    name: 'propose_changes',
    description: [
      '사용자 기록을 바꾸는 일을 제안한다. 바로 반영되지 않는다. 앱이 사용자에게 확인 카드(무엇이 바뀌는지 + 승인/거절 버튼)를 보여 주고, 사용자가 버튼을 눌러야 반영된다.',
      '한 번에 최대 5개. 여러 개를 바꾸려면 한 호출의 changes에 모두 담는다. 같은 차례에 다시 부르면 앞의 제안은 취소되고 새 제안으로 바뀐다.',
      'action:',
      '- create_habit: title 필요. emoji, days, when, two_minute_habit, goal_id(연결할 개인 월간 목표) 선택',
      '- create_faith_routine: title 필요. emoji, days, when 선택',
      '- update_practice: id와 바꿀 항목(title, emoji, days, when, two_minute_habit)',
      '- archive_practice: id. 기록은 남기고 목록에서 내린다',
      '- create_goal: title("나는 …하는 사람이야" 같은 한 문장이 목표 이름이 된다), category(personal|faith), end_date 필요. start_date(기본 오늘), description 선택',
      '- update_goal: id와 바꿀 항목(title, description). 기간은 여기서 바꿀 수 없다(앱의 목표 수정 화면에서 사용자가 직접)',
      'days는 요일 번호 배열(0=일, 1=월 … 6=토). 생략하면 매일.',
      '삭제, 체크, 할 일, 일기, 주간 목표, 소모임은 여기서 할 수 없다. 앱 화면에서 사용자가 직접 한다.',
    ].join('\n'),
    inputSchema: {
      type: 'object',
      properties: {
        changes: {
          type: 'array', minItems: 1, maxItems: 5,
          items: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['create_habit', 'create_faith_routine', 'update_practice', 'archive_practice', 'create_goal', 'update_goal'] },
              id: { type: 'string' },
              title: { type: 'string' },
              emoji: { type: 'string' },
              days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
              when: { type: 'string' },
              two_minute_habit: { type: 'string' },
              goal_id: { type: 'string' },
              category: { type: 'string', enum: ['personal', 'faith'] },
              start_date: { type: 'string' },
              end_date: { type: 'string' },
              description: { type: 'string' },
            },
            required: ['action'],
            additionalProperties: false,
          },
        },
      },
      required: ['changes'],
      additionalProperties: false,
    },
  },
]

export const READ_TOOLS = ['get_overview', 'get_logs', 'get_stats', 'get_notes']

export class ToolInputError extends Error {}

const DAYS = '일월화수목금토'
const MARK: Record<LogEntry['status'], string> = { done: '✓', substitute: '△', skipped: '~', none: '✗' }
const MAX_TEXT = 300, MAX_RESULT = 12000

/** 사용자가 쓴 글을 도구 결과에 넣기 전에 다듬는다. 꺾쇠를 바꿔 결과를 감싼 태그를 흉내 내지 못하게 한다. */
export function clean(value: string, max = MAX_TEXT): string {
  const flat = value.replace(/\s+/g, ' ').replace(/</g, '‹').replace(/>/g, '›').trim()
  return [...flat].length > max ? `${[...flat].slice(0, max).join('')}…` : flat
}

function period(input: unknown, maxDays: number, today: string): { from: string; to: string } {
  const { from, to } = (input ?? {}) as { from?: unknown; to?: unknown }
  const a = calendarDayNumber(from), b = calendarDayNumber(to)
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new ToolInputError('from과 to는 실제 달력 날짜(YYYY-MM-DD)여야 합니다')
  if (a > b) throw new ToolInputError('from이 to보다 늦습니다')
  if (b - a + 1 > maxDays) throw new ToolInputError(`기간은 최대 ${maxDays}일입니다`)
  if ((from as string) > addDays(today, 1)) throw new ToolInputError(`아직 오지 않은 기간입니다. 오늘은 ${today}`)
  return { from: from as string, to: to as string }
}

function faithMemo(memo: string): string {
  if (!memo) return ''
  try {
    const m = JSON.parse(memo) as Record<string, unknown>
    if (m?.type === 'bible') return clean(`${m.book ?? ''} ${m.chapter ?? ''}:${m.verse ?? ''} ${m.reflection ?? ''}`)
    if (m?.type === 'prayer') return clean(`[${m.category ?? ''}] ${m.content ?? ''}${m.answered ? ' (응답됨)' : ''}`)
  } catch { /* 예전 형식의 일반 메모 */ }
  return clean(memo)
}

const label = (p: Practice) => p.target === 'habit' ? '습관' : p.category === 'faith' ? '신앙 루틴' : '루틴'
const logKey = (id: string, date: string) => `${id}|${date}`
const index = (logs: LogEntry[]) => new Map(logs.map(l => [logKey(l.practiceId, l.date), l]))
const counts = (status: LogEntry['status'] | undefined) => status === 'done' || status === 'substitute'

async function overview(source: RecordSource, today: string): Promise<string> {
  const [practices, goals, bundles, logs] = await Promise.all([source.practices(), source.goals(), source.bundles(), source.logs(addDays(today, -6), today)])
  const byKey = index(logs)
  const goalTitle = new Map(goals.monthly.map(g => [g.id, g.title]))
  const titleOf = new Map(practices.map(p => [p.id, p.title]))
  const line = (p: Practice) => {
    const log = byKey.get(logKey(p.id, today))
    const state = !isDue(p, today) ? '오늘 예정 아님' : log && log.status !== 'none' ? `오늘 ${MARK[log.status]}` : '오늘 아직'
    return `- ${p.id} | ${clean(`${p.emoji} ${p.title}`, 60)} | ${describeDays(p.days)}${p.when ? ` | ${clean(p.when, 40)}` : ''}`
      + `${p.goalId && goalTitle.has(p.goalId) ? ` | 목표: ${clean(goalTitle.get(p.goalId)!, 40)}` : ''}`
      + `${p.twoMinuteHabit ? ` | 2분 습관: ${clean(p.twoMinuteHabit, 60)}` : ''} | ${state}`
  }
  const active = practices.filter(p => !p.archived), archived = practices.filter(p => p.archived)
  const section = (title: string, items: Practice[]) => [`[${title}]`, ...(items.length ? items.map(line) : ['- 없음'])]
  const week = goals.weekly.filter(w => w.startDate <= today && w.endDate >= today).map(w => {
    const done = logs.filter(l => l.practiceId === w.linkedId && counts(l.status) && l.date >= w.startDate && l.date <= w.endDate).length
    return `- ${clean(w.title, 60)} | ${done}/${w.targetCount}번 (${w.startDate}~${w.endDate})`
  })
  const others = active.filter(p => p.target === 'routine' && p.category !== 'faith')
  return [
    `오늘: ${today} (${DAYS[weekday(today)]}요일)`,
    ...section('습관', active.filter(p => p.target === 'habit')),
    ...section('신앙 루틴', active.filter(p => p.category === 'faith')),
    ...(others.length ? section('그 밖의 루틴', others) : []),
    '[루틴 묶음]',
    ...(bundles.length ? bundles.map(b => `- ${clean(b.title, 40)}: ${b.habitIds.map(id => titleOf.get(id)).filter(Boolean).map(t => clean(t!, 40)).join(', ') || '비어 있음'}`) : ['- 없음']),
    `[월간 목표] 진행 중 ${goals.monthly.filter(g => g.endDate >= today).length}개 / 최대 ${goals.slots}개`,
    ...goals.monthly.filter(g => g.endDate >= addDays(today, -31)).map(g =>
      `- ${g.id} | ${g.category === 'faith' ? '신앙' : '개인'} | ${clean(g.title, 80)} | ${g.startDate}~${g.endDate}${g.endDate < today ? ' (끝남)' : ''}`),
    '[이번 주 목표]',
    ...(week.length ? week : ['- 없음']),
    `[보관한 항목] ${archived.slice(0, 30).map(p => `${clean(p.title, 40)} (${p.id})`).join(', ') || '없음'}`,
  ].join('\n')
}

async function logsText(source: RecordSource, input: unknown, today: string): Promise<string> {
  const { from, to } = period(input, 31, today)
  const ids = (input as { ids?: unknown }).ids
  if (ids !== undefined && (!Array.isArray(ids) || ids.some(id => typeof id !== 'string'))) throw new ToolInputError('ids는 id 글자 배열이어야 합니다')
  const [practices, logs] = await Promise.all([source.practices(), source.logs(from, to)])
  const targets = Array.isArray(ids) && ids.length ? practices.filter(p => ids.includes(p.id)) : practices.filter(p => !p.archived)
  if (Array.isArray(ids) && ids.length && targets.length !== new Set(ids).size) throw new ToolInputError('ids 중에 없는 id가 있습니다. get_overview로 다시 확인하세요')
  const byKey = index(logs)
  const lines = targets.map(p => {
    const marks: string[] = [], memos: string[] = []
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const log = byKey.get(logKey(p.id, d))
      const logged = log && log.status !== 'none'
      if (!logged && !isDue(p, d)) continue
      marks.push(`${d.slice(5)}(${DAYS[weekday(d)]})${logged ? MARK[log.status] : d >= today ? '·' : '✗'}`)
      if (log?.memo) memos.push(`  메모 ${d}: ${faithMemo(log.memo)}`)
    }
    return [`${p.id} ${label(p)} ${clean(p.title, 60)}: ${marks.join(' ') || '이 기간에 예정 없음'}`, ...memos].join('\n')
  })
  return lines.join('\n') || '습관·루틴이 없습니다'
}

async function statsText(source: RecordSource, input: unknown, today: string): Promise<string> {
  const { from, to } = period(input, 62, today)
  const end = to >= today ? addDays(today, -1) : to
  if (end < from) return '아직 집계할 지난 날짜가 없습니다(오늘은 진행 중이라 뺍니다)'
  const [practices, logs] = await Promise.all([source.practices(), source.logs(from, end)])
  const byKey = index(logs)
  const lines = practices.filter(p => !p.archived).map(p => {
    const byDay = Array.from({ length: 7 }, () => ({ done: 0, due: 0 }))
    let done = 0, due = 0, skipped = 0
    for (let d = from; d <= end; d = addDays(d, 1)) {
      const status = byKey.get(logKey(p.id, d))?.status
      if (status === 'skipped') { skipped++; continue }
      if (!counts(status) && !isDue(p, d)) continue
      due++; byDay[weekday(d)].due++
      if (counts(status)) { done++; byDay[weekday(d)].done++ }
    }
    const dayText = byDay.map((v, w) => v.due ? `${DAYS[w]} ${v.done}/${v.due}` : '').filter(Boolean).join(', ')
    return `${p.id} ${label(p)} ${clean(p.title, 60)}: ${done}/${due} (${due ? Math.round(done / due * 100) : 0}%)${skipped ? `, 쉬어가기 ${skipped}번` : ''}${dayText ? ` — 요일별 ${dayText}` : ''}`
  })
  return [`기간 ${from} ~ ${end} (오늘 제외, 쉬어가기는 계산에서 뺌)`, ...(lines.length ? lines : ['습관·루틴이 없습니다'])].join('\n')
}

async function notesText(source: RecordSource, input: unknown, today: string): Promise<string> {
  const { from, to } = period(input, 31, today)
  const [practices, logs, diary, review] = await Promise.all([source.practices(), source.logs(from, to), source.diary(from, to), source.lastReview()])
  const titleOf = new Map(practices.map(p => [p.id, p.title]))
  const memos = logs.filter(l => l.memo).sort((a, b) => a.date.localeCompare(b.date))
  return [
    '[일기]',
    ...(diary.length ? diary.map(d => `${d.date}${d.mood ? ` [${clean(d.mood, 12)}]` : ''} ${clean(d.content)}`) : ['이 기간 일기 없음']),
    '[말씀·기도 메모]',
    ...(memos.length ? memos.map(l => `${l.date} ${clean(titleOf.get(l.practiceId) ?? '루틴', 40)}: ${faithMemo(l.memo)}`) : ['이 기간 메모 없음']),
    review ? `[최근 주간 리뷰] ${review.year}년 ${review.week}주차: 개인 ${review.personalRate}%, 신앙 ${review.faithRate}%, 소감 "${clean(review.comment)}", 다짐 "${clean(review.intention)}"` : '[최근 주간 리뷰] 없음',
  ].join('\n')
}

/** 읽기 도구를 실행한다. 입력이 틀리면 ToolInputError를 던진다. */
export async function runReadTool(name: string, input: unknown, source: RecordSource, today: string): Promise<string> {
  const text = name === 'get_overview' ? await overview(source, today)
    : name === 'get_logs' ? await logsText(source, input, today)
    : name === 'get_stats' ? await statsText(source, input, today)
    : name === 'get_notes' ? await notesText(source, input, today)
    : null
  if (text === null) throw new ToolInputError(`없는 도구입니다: ${name.slice(0, 40)}`)
  return text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n…(길어서 잘림. 기간을 줄이거나 ids를 지정하세요)` : text
}
