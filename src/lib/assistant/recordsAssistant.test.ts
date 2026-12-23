import { describe, expect, it } from 'vitest';
import type { Habit } from '../../types';
import type { DayItem } from '../routineDay/dayItems';
import type { Period } from '../routineDay/periods';
import { greeting, remainingItems, remainingLine, weekRecap } from './dayRecords';
import { QUICK_ASKS, answerFromRecords } from './recordsAssistant';
import type { AssistantContext } from './types';

const item = (key: string, period: Period, state: DayItem['state'] = 'none', kind: DayItem['kind'] = 'routine'): DayItem =>
  ({ key, id: key, title: key, period, state, kind, source: kind === 'todo' ? 'todo' : 'habit', faith: false });
const ctx = (items: DayItem[], over: Partial<AssistantContext> = {}): AssistantContext =>
  ({ date: '2026-10-28', current: 'noon', items, week: { days: 0, kept: 0, missed: null }, ...over });

describe('오늘 기록', () => {
  const items = [item('아침', 'am'), item('점심', 'noon'), item('끝낸 점심', 'noon', 'done'), item('저녁', 'ev', 'none', 'todo')];

  it('남은 일은 지금 → 뒤 → 지난 시간대 순서다', () => {
    expect(remainingItems(items, 'noon').map(x => x.key)).toEqual(['점심', '저녁', '아침']);
  });

  it('인사 아래 한 줄은 남은 종류만 말한다', () => {
    expect(remainingLine(items)).toBe('오늘 루틴 2개, 할 일 1개가 남았어요');
    expect(remainingLine([item('저녁', 'ev', 'none', 'todo')])).toBe('오늘 할 일 1개가 남았어요');
    expect(remainingLine([item('쉼', 'am', 'rest'), item('대체', 'am', 'alt')])).toBe('오늘 다 했어요. 푹 쉬어요');
    expect(remainingLine([])).toContain('아직 없어요');
  });

  it('인사는 시각에 맞춘다', () => {
    expect([0, 8, 13, 18, 22].map(greeting)).toEqual(['오늘도 수고했어요', '좋은 아침이에요', '좋은 오후예요', '좋은 저녁이에요', '오늘도 수고했어요']);
  });
});

describe('기록으로 답하기', () => {
  it('빠른 물음은 모두 알아듣는다', () => {
    for (const ask of QUICK_ASKS) expect(answerFromRecords(ask, ctx([item('a', 'noon')])).text).not.toContain('준비 중');
  });

  it('남은 일이 많으면 다섯 개만 보여 주고 루틴 화면으로 안내한다', () => {
    const many = Array.from({ length: 7 }, (_, i) => item(`k${i}`, 'noon'));
    const turn = answerFromRecords('오늘 뭐 남았어?', ctx(many));
    expect(turn.text).toContain('7개');
    expect(turn.itemKeys).toHaveLength(5);
    expect(turn.link?.to).toBe('/routine');
  });

  it('다음 할 일이 지난 시간대 것뿐이면 못 한 일이라고 말한다', () => {
    expect(answerFromRecords('다음 할 일은?', ctx([item('산책', 'ev')])).text).toBe('다음은 저녁 루틴이에요.');
    const late = answerFromRecords('다음 할 일은?', ctx([item('물', 'am')]));
    expect(late.text).toBe('아침에 못 한 루틴이 남아 있어요.');
    expect(late.itemKeys).toEqual(['물']);
  });

  it('다 했을 때와 아무것도 없을 때를 구분한다', () => {
    expect(answerFromRecords('오늘 뭐 남았어?', ctx([item('a', 'am', 'done')])).text).toContain('다 했어요');
    expect(answerFromRecords('오늘 뭐 남았어?', ctx([])).link?.to).toBe('/todos/new');
  });

  it('바꾸는 일이나 모르는 말은 한 척하지 않는다', () => {
    expect(answerFromRecords('할 일 추가해줘', ctx([])).link?.to).toBe('/todos/new');
    expect(answerFromRecords('12시에 알림 줘', ctx([])).text).toContain('준비 중');
    expect(answerFromRecords('지금 너무 힘들어', ctx([])).text).toContain('준비 중');
  });
});

describe('이번 주 돌아보기', () => {
  const habit = (id: string, title: string): Habit =>
    ({ id, userId: '', title, emoji: '', frequency: 'daily', createdAt: '2026-10-01T00:00:00Z' }) as Habit;
  const base = { weekStartDay: 1, faithRoutines: [], routineLogs: [], habits: [habit('w', '걷기'), habit('r', '읽기')] };
  const log = (habitId: string, date: string) => ({ habitId, date, completed: true });

  it('어제까지만 세고 가장 많이 놓친 것을 찾는다', () => {
    // 10-28은 수요일: 월·화 이틀을 센다
    const recap = weekRecap({ ...base, date: '2026-10-28', habitLogs: [log('r', '2026-10-26'), log('r', '2026-10-28')] });
    expect(recap).toEqual({ days: 2, kept: 1, missed: { title: '걷기', count: 2 } });
    const turn = answerFromRecords('이번 주 돌아보기', ctx([], { week: recap }));
    expect(turn.text).toBe('이번 주는 어제까지 2일 중 1일을 지켰어요. 가장 많이 놓친 건 ‘걷기’ 2번이에요.');
    expect(turn.link?.to).toBe('/review');
  });

  it('한 주의 첫날에는 돌아볼 기록이 없다고 말한다', () => {
    const recap = weekRecap({ ...base, date: '2026-10-26', habitLogs: [] });
    expect(recap).toEqual({ days: 0, kept: 0, missed: null });
    expect(answerFromRecords('이번 주 돌아보기', ctx([], { week: recap })).text).toContain('아직');
  });
});
