import type Anthropic from '@anthropic-ai/sdk';
import {
  TODAY,
  addDays,
  describeFrequency,
  isScheduled,
  type Frequency,
  type Log,
  type Practice,
  type Store,
} from './mockData.ts';

// AI가 쓰는 단순한 도구들. 기록은 미리 다 넣지 않고 필요할 때 이 도구로 찾아본다.
// 기록을 바꾸는 일은 propose_change로 제안만 하고, 사용자가 다음 말에서 확인한 뒤 apply_change로 반영한다.
// 삭제 도구는 없다. 보관(archive)도 제안·확인을 거친다.

export const TOOLS: Anthropic.Tool[] = [
  {
    name: 'get_summary',
    description:
      '오늘 날짜, 사용자의 현재 습관·신앙 루틴·루틴 묶음·월간/주간 목표 목록(각 id 포함), 이번 주 주간 목표 진행, 오늘 할 일과 오늘 체크 현황을 짧게 돌려준다. 대화 첫머리에 사용자의 상황을 파악할 때 쓴다.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_records',
    description:
      '기간 동안 습관·신앙 루틴의 날짜별 수행 기록(완료 ✓ / 쉬어가기 ~ / 못 함 ✗)과 메모를 돌려준다. 기간은 최대 31일. practice_ids를 비우면 보관하지 않은 전체.',
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'YYYY-MM-DD' },
        to: { type: 'string', description: 'YYYY-MM-DD (포함)' },
        practice_ids: { type: 'array', items: { type: 'string' } },
      },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_stats',
    description: '기간 동안 습관·신앙 루틴별 달성률과 요일별 달성률을 돌려준다. 기간은 최대 62일.',
    input_schema: {
      type: 'object',
      properties: { from: { type: 'string' }, to: { type: 'string' } },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_diary',
    description: '기간 동안의 일기(기분, 내용)와 지난주 주간 리뷰를 돌려준다.',
    input_schema: {
      type: 'object',
      properties: { from: { type: 'string' }, to: { type: 'string' } },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_groups',
    description: '사용자가 속한 소모임의 목표·약속·멤버별 이번 주 달성률·연속 기록·최근 나눔을 돌려준다.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'recall_memory',
    description: '지난 대화에서 저장해 둔 사용자에 대한 기억을 찾는다. query를 비우면 전부.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      additionalProperties: false,
    },
  },
  {
    name: 'save_memory',
    description:
      '앞으로의 대화에 도움이 될 사용자에 대한 사실·선호를 한 문장으로 저장한다. 사용자가 기억해 달라고 하거나, 계획에 계속 영향을 줄 사실을 말했을 때 쓴다.',
    input_schema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_change',
    description: [
      '사용자 기록을 바꾸는 일을 제안한다. 바로 반영되지 않는다. 돌려받은 요약을 사용자에게 보여 주고 확인을 받은 뒤, 다음 대화에서 apply_change로 반영한다.',
      'action:',
      '- create_habit / create_faith_routine: title, emoji, days, when 필요 (two_minute_habit 선택)',
      '- update_practice: practice_id와 바꿀 항목(title, emoji, days, when, two_minute_habit)',
      '- archive_practice: practice_id. 기록은 남기고 목록에서 내린다. 완전 삭제는 할 수 없다.',
      '- check_practice: practice_id, date, status(done|skipped), memo 선택',
      '- create_todo: title, date',
      '- complete_todo: todo_id',
      '- set_weekly_goal: linked_id(습관/루틴 id), target_count(1~7). 이번 주 목표를 만들거나 횟수를 바꾼다.',
      'days는 요일 번호 배열(0=일, 1=월 … 6=토).',
    ].join('\n'),
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'create_habit',
            'create_faith_routine',
            'update_practice',
            'archive_practice',
            'check_practice',
            'create_todo',
            'complete_todo',
            'set_weekly_goal',
          ],
        },
        practice_id: { type: 'string' },
        todo_id: { type: 'string' },
        linked_id: { type: 'string' },
        title: { type: 'string' },
        emoji: { type: 'string' },
        days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 } },
        when: { type: 'string' },
        two_minute_habit: { type: 'string' },
        date: { type: 'string' },
        status: { type: 'string', enum: ['done', 'skipped'] },
        memo: { type: 'string' },
        target_count: { type: 'integer', minimum: 1, maximum: 7 },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'apply_change',
    description:
      '사용자가 확인한 제안을 반영한다. 사용자가 제안을 본 뒤 동의했을 때만 쓴다. 같은 대화 차례에 만든 제안은 반영되지 않는다.',
    input_schema: {
      type: 'object',
      properties: { proposal_id: { type: 'string' } },
      required: ['proposal_id'],
      additionalProperties: false,
    },
  },
];

export interface ProposalInput {
  action: string;
  practice_id?: string;
  todo_id?: string;
  linked_id?: string;
  title?: string;
  emoji?: string;
  days?: number[];
  when?: string;
  two_minute_habit?: string;
  date?: string;
  status?: 'done' | 'skipped';
  memo?: string;
  target_count?: number;
}

interface Proposal {
  id: string;
  turn: number;
  input: ProposalInput;
  summary: string;
  applied: boolean;
}

export interface ToolResult {
  content: string;
  isError: boolean;
  /** 사용자 기록이 실제로 바뀌었으면 그 내용 */
  applied?: string;
}

/** 대화 하나의 도구 실행 상태. turn은 사용자가 말할 때마다 1씩 오른다. */
export class ToolContext {
  readonly store: Store;
  turn = 0;
  private proposals = new Map<string, Proposal>();
  private seq = 0;

  constructor(store: Store) {
    this.store = store;
  }

  run(name: string, rawInput: unknown): ToolResult {
    try {
      const input = (rawInput ?? {}) as Record<string, unknown>;
      switch (name) {
        case 'get_summary':
          return ok(this.summary());
        case 'get_records':
          return ok(this.records(str(input.from), str(input.to), input.practice_ids as string[] | undefined));
        case 'get_stats':
          return ok(this.stats(str(input.from), str(input.to)));
        case 'get_diary':
          return ok(this.diary(str(input.from), str(input.to)));
        case 'get_groups':
          return ok(this.groups());
        case 'recall_memory':
          return ok(this.recall(typeof input.query === 'string' ? input.query : ''));
        case 'save_memory':
          return this.saveMemory(str(input.text));
        case 'propose_change':
          return this.propose(input as unknown as ProposalInput);
        case 'apply_change':
          return this.apply(str(input.proposal_id));
        default:
          return fail(`없는 도구입니다: ${name}`);
      }
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  }

  private practice(id: string | undefined): Practice {
    const p = this.store.practices.find((x) => x.id === id);
    if (!p) throw new Error(`없는 습관/루틴 id입니다: ${id}`);
    return p;
  }

  private summary(): string {
    const s = this.store;
    const active = s.practices.filter((p) => !p.archived);
    const archived = s.practices.filter((p) => p.archived);
    const line = (p: Practice) =>
      `- ${p.id} | ${p.emoji} ${p.title} | ${describeFrequency(p.frequency)} | ${p.when}${p.goalId ? ` | 목표:${p.goalId}` : ''}${p.twoMinuteHabit ? ` | 2분습관:${p.twoMinuteHabit}` : ''}`;
    const todayChecks = active
      .filter((p) => isScheduled(p.frequency, TODAY))
      .map((p) => {
        const log = s.logs.find((l) => l.practiceId === p.id && l.date === TODAY);
        return `${p.title} ${log ? mark(log.status) : '아직'}`;
      });
    const weekly = s.weeklyGoals.map((w) => {
      const done = s.logs.filter(
        (l) => l.practiceId === w.linkedId && l.status === 'done' && l.date >= w.startDate && l.date <= w.endDate,
      ).length;
      return `- ${w.id} | ${w.title} | ${done}/${w.targetCount} (${w.startDate}~${w.endDate}, 연결:${w.linkedId})`;
    });
    return [
      `오늘: ${TODAY} (${'일월화수목금토'[new Date(`${TODAY}T00:00:00Z`).getUTCDay()]}요일), 사용자 이름: ${s.userName}`,
      '[습관]',
      ...active.filter((p) => p.kind === 'habit').map(line),
      '[신앙 루틴]',
      ...active.filter((p) => p.kind === 'faith').map(line),
      `[보관한 항목] ${archived.map((p) => `${p.id} ${p.title}`).join(', ') || '없음'}`,
      '[루틴 묶음]',
      ...s.personalRoutines.map((r) => `- ${r.id} | ${r.emoji} ${r.title} | ${r.when} | 습관: ${r.habitIds.join(', ')}`),
      '[월간 목표]',
      ...s.monthlyGoals.map((g) => `- ${g.id} | ${g.category === 'faith' ? '신앙' : '개인'} | ${g.title} | "${g.toBe}" | ${g.startDate}~${g.endDate}`),
      '[이번 주 목표]',
      ...weekly,
      `[오늘 체크] ${todayChecks.join(', ')}`,
      `[오늘 할 일] ${s.todos.filter((t) => t.date === TODAY).map((t) => `${t.id} ${t.title} ${t.completed ? '✓' : '미완료'}`).join(', ')}`,
    ].join('\n');
  }

  private records(from: string, to: string, ids?: string[]): string {
    assertRange(from, to, 31);
    const targets = ids?.length ? ids.map((id) => this.practice(id)) : this.store.practices.filter((p) => !p.archived);
    return targets
      .map((p) => {
        const days: string[] = [];
        const memos: string[] = [];
        for (let d = from; d <= to; d = addDays(d, 1)) {
          if (!isScheduled(p.frequency, d)) continue;
          const log = this.store.logs.find((l) => l.practiceId === p.id && l.date === d);
          if (!log && d < p.createdAt) continue;
          days.push(`${d.slice(5)}(${'일월화수목금토'[new Date(`${d}T00:00:00Z`).getUTCDay()]})${log ? mark(log.status) : d >= TODAY ? '·' : '✗'}`);
          if (log?.memo) memos.push(`  메모 ${d}: ${log.memo}`);
        }
        return [`${p.id} ${p.title}: ${days.join(' ') || '예정 없음'}`, ...memos].join('\n');
      })
      .join('\n');
  }

  private stats(from: string, to: string): string {
    assertRange(from, to, 62);
    const end = to >= TODAY ? addDays(TODAY, -1) : to; // 오늘은 아직 진행 중이라 뺀다
    const lines = this.store.practices
      .filter((p) => !p.archived)
      .map((p) => {
        const logs = this.store.logs.filter((l) => l.practiceId === p.id && l.date >= from && l.date <= end);
        const done = logs.filter((l) => l.status === 'done').length;
        const byDay = new Map<number, { done: number; total: number }>();
        for (const l of logs) {
          const w = new Date(`${l.date}T00:00:00Z`).getUTCDay();
          const v = byDay.get(w) ?? { done: 0, total: 0 };
          v.total++;
          if (l.status === 'done') v.done++;
          byDay.set(w, v);
        }
        const dayText = [...byDay.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([w, v]) => `${'일월화수목금토'[w]} ${v.done}/${v.total}`)
          .join(', ');
        return `${p.id} ${p.title}: ${done}/${logs.length} (${logs.length ? Math.round((done / logs.length) * 100) : 0}%) — 요일별 ${dayText}`;
      });
    return [`기간 ${from} ~ ${end} (오늘 제외)`, ...lines].join('\n');
  }

  private diary(from: string, to: string): string {
    assertRange(from, to, 62);
    const entries = this.store.diary.filter((d) => d.date >= from && d.date <= to);
    const r = this.store.lastWeekReview;
    return [
      ...(entries.length ? entries.map((d) => `${d.date} [${d.mood}] ${d.content}`) : ['이 기간 일기 없음']),
      `지난주 리뷰(${r.week}): 개인 ${r.personalRate}%, 신앙 ${r.faithRate}%, 소감 "${r.comment}", 다짐 "${r.intention}"`,
    ].join('\n');
  }

  private groups(): string {
    return this.store.groups
      .map((g) =>
        [
          `${g.id} ${g.title} (${g.category}) ${g.startDate}~${g.endDate}`,
          `  목표: ${g.goal} / 약속: ${g.rules.join('; ')}`,
          ...g.members.map(
            (m) => `  - ${m.name}: 이번 주 ${m.weeklyRate}%, 연속 ${m.streak}일${m.lastShare ? `, 최근 나눔 "${m.lastShare}"` : ''}`,
          ),
        ].join('\n'),
      )
      .join('\n');
  }

  private recall(query: string): string {
    const q = query.trim();
    const hits = this.store.memories.filter((m) => !q || q.split(/\s+/).some((w) => m.text.includes(w)));
    const list = hits.length ? hits : this.store.memories; // 키워드가 안 맞으면 전부 보여 준다(몇 개 안 된다)
    return list.map((m) => `${m.savedAt}: ${m.text}`).join('\n') || '저장된 기억 없음';
  }

  private saveMemory(text: string): ToolResult {
    if (!text.trim()) return fail('text가 비었습니다');
    const id = `m-${this.store.memories.length + 1}`;
    this.store.memories.push({ id, savedAt: TODAY, text: text.trim() });
    return { content: `저장함 (${id})`, isError: false, applied: `기억 저장: ${text.trim()}` };
  }

  private propose(input: ProposalInput): ToolResult {
    const summary = this.describe(input); // 검증도 겸한다
    const id = `p-${++this.seq}`;
    this.proposals.set(id, { id, turn: this.turn, input, summary, applied: false });
    return ok(
      `제안 ${id} 준비됨 (아직 반영 안 됨): ${summary}\n사용자에게 이 내용을 보여 주고 확인을 받은 뒤, 다음 차례에 apply_change(${id})로 반영하세요.`,
    );
  }

  private apply(proposalId: string): ToolResult {
    const p = this.proposals.get(proposalId);
    if (!p) return fail(`없는 제안입니다: ${proposalId}`);
    if (p.applied) return fail(`이미 반영한 제안입니다: ${proposalId}`);
    if (p.turn >= this.turn) {
      return fail('사용자가 아직 이 제안을 확인하지 않았습니다. 먼저 내용을 보여 주고 사용자의 답을 기다리세요.');
    }
    if (this.turn - p.turn > 2) return fail('오래된 제안입니다. 다시 제안하고 확인을 받으세요.');
    this.execute(p.input);
    p.applied = true;
    return { content: `반영 완료: ${p.summary}`, isError: false, applied: p.summary };
  }

  /** 제안 내용을 검증하고 사람이 읽을 요약을 만든다. */
  private describe(i: ProposalInput): string {
    switch (i.action) {
      case 'create_habit':
      case 'create_faith_routine': {
        if (!i.title?.trim()) throw new Error('title이 필요합니다');
        const freq = toFrequency(i.days);
        return `${i.action === 'create_habit' ? '습관' : '신앙 루틴'} 추가 "${i.emoji ?? ''} ${i.title}" (${describeFrequency(freq)}, ${i.when ?? '시간 미정'}${i.two_minute_habit ? `, 2분 습관: ${i.two_minute_habit}` : ''})`;
      }
      case 'update_practice': {
        const p = this.practice(i.practice_id);
        const parts: string[] = [];
        if (i.title) parts.push(`이름 "${p.title}" → "${i.title}"`);
        if (i.emoji) parts.push(`아이콘 ${p.emoji} → ${i.emoji}`);
        if (i.days) parts.push(`요일 ${describeFrequency(p.frequency)} → ${describeFrequency(toFrequency(i.days))}`);
        if (i.when) parts.push(`시간 "${p.when}" → "${i.when}"`);
        if (i.two_minute_habit) parts.push(`2분 습관 "${p.twoMinuteHabit ?? '없음'}" → "${i.two_minute_habit}"`);
        if (!parts.length) throw new Error('바꿀 항목이 없습니다');
        return `"${p.title}" 수정: ${parts.join(', ')} (오늘부터 적용, 지난 기록은 그대로)`;
      }
      case 'archive_practice': {
        const p = this.practice(i.practice_id);
        if (p.archived) throw new Error('이미 보관한 항목입니다');
        return `"${p.title}" 보관 (목록에서 내리고 지난 기록은 남김. 언제든 복원 가능)`;
      }
      case 'check_practice': {
        const p = this.practice(i.practice_id);
        const date = i.date ?? TODAY;
        if (date > TODAY) throw new Error('미래 날짜는 체크할 수 없습니다');
        if (!i.status) throw new Error('status가 필요합니다');
        return `${date} "${p.title}" ${i.status === 'done' ? '완료' : '쉬어가기'} 체크${i.memo ? `, 메모 "${i.memo}"` : ''}`;
      }
      case 'create_todo':
        if (!i.title?.trim()) throw new Error('title이 필요합니다');
        return `할 일 추가 "${i.title}" (${i.date ?? TODAY})`;
      case 'complete_todo': {
        const t = this.store.todos.find((x) => x.id === i.todo_id);
        if (!t) throw new Error(`없는 할 일입니다: ${i.todo_id}`);
        return `할 일 완료 "${t.title}"`;
      }
      case 'set_weekly_goal': {
        const p = this.practice(i.linked_id);
        if (!i.target_count || i.target_count < 1 || i.target_count > 7) throw new Error('target_count는 1~7');
        const existing = this.store.weeklyGoals.find((w) => w.linkedId === p.id);
        return existing
          ? `이번 주 목표 "${existing.title}" 횟수 ${existing.targetCount} → ${i.target_count}`
          : `이번 주 목표 추가 "${p.title} ${i.target_count}번"`;
      }
      default:
        throw new Error(`지원하지 않는 action입니다: ${i.action} (삭제는 앱에서 사용자가 직접 합니다)`);
    }
  }

  private execute(i: ProposalInput): void {
    const s = this.store;
    switch (i.action) {
      case 'create_habit':
      case 'create_faith_routine':
        s.practices.push({
          id: `${i.action === 'create_habit' ? 'h' : 'f'}-new-${s.practices.length + 1}`,
          kind: i.action === 'create_habit' ? 'habit' : 'faith',
          title: i.title!.trim(),
          emoji: i.emoji ?? '✨',
          frequency: toFrequency(i.days),
          when: i.when ?? '',
          twoMinuteHabit: i.two_minute_habit,
          archived: false,
          createdAt: TODAY,
        });
        return;
      case 'update_practice': {
        const p = this.practice(i.practice_id);
        if (i.title) p.title = i.title;
        if (i.emoji) p.emoji = i.emoji;
        if (i.days) p.frequency = toFrequency(i.days);
        if (i.when) p.when = i.when;
        if (i.two_minute_habit) p.twoMinuteHabit = i.two_minute_habit;
        return;
      }
      case 'archive_practice':
        this.practice(i.practice_id).archived = true;
        return;
      case 'check_practice': {
        const date = i.date ?? TODAY;
        const log: Log = { practiceId: i.practice_id!, date, status: i.status!, ...(i.memo ? { memo: i.memo } : {}) };
        s.logs = s.logs.filter((l) => !(l.practiceId === log.practiceId && l.date === date));
        s.logs.push(log);
        return;
      }
      case 'create_todo':
        s.todos.push({ id: `t-${s.todos.length + 1}`, title: i.title!.trim(), date: i.date ?? TODAY, completed: false });
        return;
      case 'complete_todo':
        s.todos.find((t) => t.id === i.todo_id)!.completed = true;
        return;
      case 'set_weekly_goal': {
        const existing = s.weeklyGoals.find((w) => w.linkedId === i.linked_id);
        if (existing) existing.targetCount = i.target_count!;
        else {
          const p = this.practice(i.linked_id);
          s.weeklyGoals.push({
            id: `w-new-${s.weeklyGoals.length + 1}`,
            title: `이번 주 ${p.title} ${i.target_count}번`,
            startDate: '2026-12-07',
            endDate: '2026-12-13',
            targetCount: i.target_count!,
            linkedId: p.id,
          });
        }
        return;
      }
    }
  }
}

function ok(content: string): ToolResult {
  return { content, isError: false };
}

function fail(content: string): ToolResult {
  return { content, isError: true };
}

function str(v: unknown): string {
  if (typeof v !== 'string') throw new Error('필수 값이 빠졌습니다');
  return v;
}

function mark(status: Log['status']): string {
  return status === 'done' ? '✓' : status === 'skipped' ? '~' : '✗';
}

function assertRange(from: string, to: string, maxDays: number): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('날짜는 YYYY-MM-DD');
  if (from > to) throw new Error('from이 to보다 늦습니다');
  if (addDays(from, maxDays) <= to) throw new Error(`기간은 최대 ${maxDays}일입니다`);
}

export function toFrequency(days?: number[]): Frequency {
  if (!days || days.length === 0) return 'daily';
  const set = [...new Set(days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort();
  if (set.length === 7) return 'daily';
  if (set.join() === '1,2,3,4,5') return 'weekdays';
  if (set.join() === '0,6') return 'weekends';
  return set;
}
