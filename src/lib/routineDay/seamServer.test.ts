import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoutineLog } from '../../types';

const OWNER = '99999999-9999-4999-8999-999999999999', FAITH = '44444444-4444-4444-8444-444444444444', H1 = '11111111-1111-4111-8111-111111111111';
const DAY = '2026-12-20';
const server = vi.hoisted(() => ({
  session: '' as string,
  response: { data: null as unknown, error: null as { code: string } | null },
  calls: [] as { token: string; args: Record<string, unknown> }[],
}));
vi.mock('../supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: server.session ? { user: { id: server.session }, access_token: `token-${server.session}` } : null } }) } },
  supabaseForSession: (token: string) => ({ rpc: async (_fn: string, args: Record<string, unknown>) => { server.calls.push({ token, args }); return server.response; } }),
}));
const sent: RoutineLog[] = [];
vi.mock('../../data/repos', () => ({ upsertRoutineLog: (log: RoutineLog) => { sent.push(log); }, upsertRoutine: vi.fn(), saveRoutineMemo: vi.fn() }));

const { useRoutineDayLocal, markRoutineLogsLoaded, removeOwnerRoutineDay } = await import('./localSeam');
const { useRoutineStore } = await import('../../store/routineStore');
const { getDayStartHour, isWithinGrace, today, setDayStartHour } = await import('../../utils/date');
const { getHabitStat } = await import('../../utils/habitStats');
const { calcDiaryStreak } = await import('../../utils/diaryStats');

const seam = () => useRoutineDayLocal.getState();
const stored = () => JSON.parse(localStorage.getItem(`onju-routine-day:${OWNER}`)!);
const routine = { id: FAITH, userId: '', title: '기도', type: 'faith' as const, frequency: 'daily' as const, isActive: true, order: 0, createdAt: '2026-12-01T00:00:00.000Z' };
const ok = (patch: Record<string, unknown> = {}) => ({ data: { slots: [], moves: [], dayStart: null, ...patch }, error: null });

beforeEach(() => {
  server.session = OWNER; server.response = ok(); server.calls.length = 0; sent.length = 0;
  useRoutineStore.setState({ faithRoutines: [routine], logs: [] });
  localStorage.setItem(`onju-routine-day:${OWNER}`, JSON.stringify({ v: 1, slots: { [`habit:${H1}`]: 'night' }, moves: {}, faithAlt: { [DAY]: [FAITH] }, dayStart: 3 }));
});
afterEach(async () => { await seam().sync(); removeOwnerRoutineDay(OWNER); seam().load('', ''); vi.useRealTimers(); });

describe('서버와 맞추기', () => {
  it('기기에 있던 값을 시작한 계정의 세션으로 올리고, 서버가 준비됐음을 기억한다', async () => {
    server.response = ok({ slots: [{ kind: 'habit', id: H1, slot: 'night' }], dayStart: 3 });
    seam().load(OWNER, DAY);
    await seam().sync();
    expect(server.calls[0].token).toBe(`token-${OWNER}`);
    expect(server.calls[0].args).toMatchObject({ p_slots: [{ kind: 'habit', id: H1, slot: 'night' }], p_day_start: { hour: 3 } });
    expect(stored()).toMatchObject({ server: true, slots: { [`habit:${H1}`]: 'night' }, dayStart: 3, synced: { slots: { [`habit:${H1}`]: 'night' }, dayStart: 3 } });
    // 맞춘 뒤에는 올릴 것이 없다(다시 맞춰도 빈 요청).
    await seam().sync();
    expect(server.calls.at(-1)!.args).toMatchObject({ p_slots: [], p_moves: [], p_day_start: null });
  });

  it('다른 계정의 세션이거나 로그인 전이면 아무것도 보내지 않는다', async () => {
    server.session = '11111111-2222-4333-8444-555555555555';
    seam().load(OWNER, DAY);
    await seam().sync();
    server.session = '';
    await seam().sync();
    expect(server.calls).toHaveLength(0);
    expect(stored().slots).toEqual({ [`habit:${H1}`]: 'night' });
  });

  it('서버가 실패하면 기기 값을 그대로 두고, 함수가 없어졌으면(되돌림) 대체를 다시 기기에만 둔다', async () => {
    seam().load(OWNER, DAY);
    await seam().sync();
    expect(seam().data.server).toBe(true);
    server.response = { data: null, error: { code: '500' } };
    await seam().sync();
    expect(seam().data.server).toBe(true);
    server.response = { data: null, error: { code: 'PGRST202' } };
    seam().setSlot(`habit:${H1}`, 'am');
    await seam().sync();
    expect(seam().data.server).toBeUndefined();
    expect(seam().data.slots).toEqual({ [`habit:${H1}`]: 'am' });
    seam().setFaithAlt(DAY, H1, true);
    expect(seam().data.faithAlt[DAY]).toContain(H1);
    expect(sent).toHaveLength(0);
  });

  it('서버에서 받은 하루가 바뀌는 시각을 날짜 계산에 바로 쓴다', async () => {
    server.response = ok({ dayStart: 5 });
    localStorage.setItem(`onju-routine-day:${OWNER}`, JSON.stringify({ v: 1, slots: {}, moves: {}, faithAlt: {} }));
    seam().load(OWNER, DAY);
    expect(getDayStartHour()).toBe(0);
    await seam().sync();
    expect(seam().data.dayStart).toBe(5);
    expect(getDayStartHour()).toBe(5);
  });
});

describe("기기에만 있던 '대체' 옮기기", () => {
  it('서버의 수행 기록을 실제로 불러오기 전에는 옮기지 않는다 (불러오기가 건너뛰어지거나 실패한 경우)', async () => {
    seam().load(OWNER, DAY);
    await seam().sync();
    expect(seam().data.server).toBe(true);
    expect(sent).toHaveLength(0);
    expect(seam().data.faithAlt[DAY]).toEqual([FAITH]);
  });

  it('불러온 뒤에 옮기고, 그날 이미 완료·쉼 기록이 있으면 그 기록을 덮지 않는다', async () => {
    const other = '55555555-5555-4555-8555-555555555555';
    localStorage.setItem(`onju-routine-day:${OWNER}`, JSON.stringify({ v: 1, slots: {}, moves: {}, faithAlt: { [DAY]: [FAITH, other, H1] } }));
    useRoutineStore.setState({ faithRoutines: [routine, { ...routine, id: other }],
      logs: [{ id: 'x', routineId: other, userId: '', date: DAY, completed: false, skipped: true }] });
    seam().load(OWNER, DAY);
    await seam().sync();
    markRoutineLogsLoaded(OWNER);
    await seam().sync();
    expect(sent.map(l => [l.routineId, l.completed, l.substitute])).toEqual([[FAITH, true, true]]);
    expect(useRoutineStore.getState().logs.find(l => l.routineId === other)).toMatchObject({ skipped: true, completed: false });
    // 이 기기가 모르는 루틴의 대체는 지우지 않고 남긴다.
    expect(seam().data.faithAlt).toEqual({ [DAY]: [H1] });
  });

  it('다른 계정에서 불러온 것은 이 계정의 준비로 치지 않고, 준비된 뒤의 대체는 수행 기록으로 바로 저장한다', async () => {
    markRoutineLogsLoaded('11111111-2222-4333-8444-555555555555');
    seam().load(OWNER, DAY);
    await seam().sync();
    expect(sent).toHaveLength(0);
    seam().setFaithAlt(DAY, FAITH, false);
    expect(seam().data.faithAlt[DAY]).toBeUndefined();
    seam().setFaithAlt(DAY, FAITH, true);
    expect(sent.at(-1)).toMatchObject({ routineId: FAITH, completed: true, substitute: true });
    expect(seam().data.faithAlt[DAY]).toBeUndefined();
    seam().setFaithAlt(DAY, FAITH, false);
    expect(sent.at(-1)).toMatchObject({ completed: false });
  });
});

describe('하루가 바뀌는 시각의 경계', () => {
  const at = (h: number, m: number) => vi.setSystemTime(new Date(2026, 11, 21, h, m));
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => setDayStartHour(0));

  it("3시로 정하면 2:59까지 전날, 3:00부터 오늘이다", () => {
    setDayStartHour(3);
    at(0, 0); expect(today()).toBe('2026-12-20');
    at(2, 59); expect(today()).toBe('2026-12-20');
    at(3, 0); expect(today()).toBe('2026-12-21');
    at(23, 59); expect(today()).toBe('2026-12-21');
    setDayStartHour(0);
    at(0, 0); expect(today()).toBe('2026-12-21');
  });

  it('전날 체크 유예는 하루가 바뀐 뒤부터 유예 끝까지만이다', () => {
    setDayStartHour(3);
    at(2, 59); expect(isWithinGrace(6)).toBe(false);
    at(3, 0); expect(isWithinGrace(6)).toBe(true);
    at(5, 59); expect(isWithinGrace(6)).toBe(true);
    at(6, 0); expect(isWithinGrace(6)).toBe(false);
    at(4, 0); expect(isWithinGrace(3)).toBe(false);
    setDayStartHour(0);
    at(2, 59); expect(isWithinGrace(3)).toBe(true);
    at(1, 0); expect(isWithinGrace(0)).toBe(false);
  });

  it('습관 통계와 일기 연속 기록도 같은 오늘을 쓴다', () => {
    const logs = [{ date: '2026-12-19', completed: true }, { date: '2026-12-20', completed: true }];
    setDayStartHour(3);
    at(1, 0);
    // 새벽 1시는 아직 20일이므로 20일까지 한 것으로 연속 2일이다.
    const stat = getHabitStat('daily', undefined, '2026-12-19', logs);
    expect([stat.streak, stat.sched30, stat.recent.at(-1)]).toEqual([2, 2, { date: '2026-12-20', status: 'done' }]);
    expect(calcDiaryStreak(['2026-12-19', '2026-12-20'])).toBe(2);
    at(3, 0);
    expect(calcDiaryStreak(['2026-12-20'])).toBe(1);
    expect(calcDiaryStreak(['2026-12-19'])).toBe(0);
  });
});
