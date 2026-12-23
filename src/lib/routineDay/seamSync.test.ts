import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropOldTodoSlots, hasOutgoing, mergeServer, outgoing, type SeamData } from './seamSync';
import { useRoutineDayLocal, removeOwnerRoutineDay } from './localSeam';
import { useRoutineStore } from '../../store/routineStore';
import { getDayStartHour, logicalNow, setDayStartHour, today } from '../../utils/date';

const H1 = '11111111-1111-4111-8111-111111111111', H2 = '22222222-2222-4222-8222-222222222222', T1 = '33333333-3333-4333-8333-333333333333';
const SINCE = '2026-12-06', DAY = '2026-12-20';
const data = (patch: Partial<SeamData> = {}): SeamData => ({ v: 1, slots: {}, moves: {}, faithAlt: {}, ...patch });

describe('서버에 올릴 것 고르기', () => {
  it('DB가 생기기 전에 기기에 있던 값은 바꾼 시각 없이 전부 올린다', () => {
    const out = outgoing(data({ slots: { [`habit:${H1}`]: 'ev', [`todo:${T1}`]: 'night' }, moves: { [DAY]: { [`habit:${H2}`]: 'noon' } }, dayStart: 3 }), SINCE);
    expect(out.p_slots).toEqual([{ kind: 'habit', id: H1, slot: 'ev' }, { kind: 'todo', id: T1, slot: 'night' }]);
    expect(out.p_moves).toEqual([{ kind: 'habit', id: H2, day: DAY, slot: 'noon' }]);
    expect(out.p_day_start).toEqual({ hour: 3 });
  });

  it('서버와 같은 값·서버가 받을 수 없는 열쇠·기간이 지난 옮김은 올리지 않고, 바꾼 시각을 함께 보낸다', () => {
    const at = Date.parse('2026-12-20T01:00:00Z');
    const out = outgoing(data({
      slots: { [`habit:${H1}`]: 'ev', [`habit:${H2}`]: 'am', 'habit:demo-1': 'night' },
      moves: { '2026-11-01': { [`habit:${H1}`]: 'noon' } }, dayStart: 2,
      at: { [`habit:${H2}`]: at }, synced: { slots: { [`habit:${H1}`]: 'ev' }, moves: {}, dayStart: 2 },
    }), SINCE);
    expect(out).toEqual({ p_slots: [{ kind: 'habit', id: H2, slot: 'am', at: '2026-12-20T01:00:00.000Z' }], p_moves: [], p_day_start: null, p_since: SINCE });
    expect(hasOutgoing(out)).toBe(true);
    expect(hasOutgoing(outgoing(data(), SINCE))).toBe(false);
  });
});

describe('서버 응답 합치기', () => {
  it('서버가 남긴 값(다른 기기에서 더 늦게 바꾼 값 포함)을 따르고 새 항목을 받아 온다', () => {
    const before = data({ slots: { [`habit:${H1}`]: 'ev' }, dayStart: 3 });
    const next = mergeServer(before, before, { slots: [{ kind: 'habit', id: H1, slot: 'night' }, { kind: 'todo', id: T1, slot: 'am' }],
      moves: [{ kind: 'habit', id: H2, day: DAY, slot: 'ev' }], dayStart: 5 }, SINCE);
    expect(next.slots).toEqual({ [`habit:${H1}`]: 'night', [`todo:${T1}`]: 'am' });
    expect(next.moves).toEqual({ [DAY]: { [`habit:${H2}`]: 'ev' } });
    expect(next.dayStart).toBe(5);
    expect(next.server).toBe(true);
    expect(hasOutgoing(outgoing(next, SINCE))).toBe(false);
  });

  it('보내는 사이 기기에서 또 바꾼 값은 지키고 다음에 다시 올린다', () => {
    const before = data({ slots: { [`habit:${H1}`]: 'ev' }, moves: { [DAY]: { [`habit:${H2}`]: 'am' } }, dayStart: 1 });
    const current = data({ slots: { [`habit:${H1}`]: 'night' }, moves: { [DAY]: { [`habit:${H2}`]: 'ev' } }, dayStart: 4 });
    const next = mergeServer(before, current, { slots: [{ kind: 'habit', id: H1, slot: 'ev' }], moves: [{ kind: 'habit', id: H2, day: DAY, slot: 'am' }], dayStart: 1 }, SINCE);
    expect(next.slots[`habit:${H1}`]).toBe('night');
    expect(next.moves[DAY][`habit:${H2}`]).toBe('ev');
    expect(next.dayStart).toBe(4);
    const out = outgoing(next, SINCE);
    expect([out.p_slots.length, out.p_moves.length, out.p_day_start?.hour]).toEqual([1, 1, 4]);
  });

  it('서버에 없는 값은 기기에서 지우지 않고 다시 올린다 (DB를 되돌렸다가 다시 적용하거나 서버 표가 비워진 경우)', () => {
    const before = data({
      slots: { [`todo:${T1}`]: 'ev', 'habit:demo-1': 'night', [`habit:${H1}`]: 'am' },
      moves: { '2026-11-01': { [`habit:${H1}`]: 'noon' }, [DAY]: { [`habit:${H2}`]: 'night' } }, dayStart: 3,
      synced: { slots: { [`todo:${T1}`]: 'ev', [`habit:${H1}`]: 'am' }, moves: { [`${DAY}|habit:${H2}`]: 'night' }, dayStart: 3 },
      server: true,
    });
    // 기기는 이미 올렸다고 기억하므로 보낼 것이 없다.
    expect(hasOutgoing(outgoing(before, SINCE))).toBe(false);
    const next = mergeServer(before, before, { slots: [], moves: [], dayStart: null }, SINCE);
    expect(next.slots).toEqual(before.slots);
    expect(next.moves).toEqual(before.moves);
    expect(next.dayStart).toBe(3);
    // 서버가 비어 있음을 알았으니 다음 번에 전부 다시 올린다.
    const out = outgoing(next, SINCE);
    expect(out.p_slots.map(s => `${s.kind}:${s.id}`).sort()).toEqual([`habit:${H1}`, `todo:${T1}`]);
    expect(out.p_moves).toEqual([{ kind: 'habit', id: H2, day: DAY, slot: 'night' }]);
    expect(out.p_day_start).toEqual({ hour: 3 });
  });

  it('두 달 지난 할 일의 시간대만 기기에서 정리하고, 예전 값에 바꾼 시각을 지어내지 않는다', () => {
    const now = Date.parse('2026-12-20T00:00:00Z'), day = 86_400_000;
    const start = data({
      slots: { [`todo:${T1}`]: 'ev', [`todo:${H2}`]: 'noon', [`habit:${H1}`]: 'am' },
      at: { [`todo:${H2}`]: now - 61 * day }, synced: { slots: { [`todo:${H2}`]: 'noon' }, moves: {} },
    });
    const first = dropOldTodoSlots(start, now);
    expect(first.slots).toEqual({ [`todo:${T1}`]: 'ev', [`habit:${H1}`]: 'am' });
    expect(first.synced?.slots).toEqual({});
    // 시각을 모르는 예전 값은 지금부터 세고, 서버에는 여전히 '시각 모름'으로 올라간다.
    expect(first.seen).toEqual({ [`todo:${T1}`]: now });
    expect(outgoing(first, SINCE).p_slots.find(s => s.id === T1)).toEqual({ kind: 'todo', id: T1, slot: 'ev' });
    expect(dropOldTodoSlots(first, now + 59 * day).slots[`todo:${T1}`]).toBe('ev');
    expect(dropOldTodoSlots(first, now + 61 * day).slots).toEqual({ [`habit:${H1}`]: 'am' });
  });
});

describe('기기에 이미 있던 값', () => {
  const OWNER = '99999999-9999-4999-8999-999999999999', FAITH = '44444444-4444-4444-8444-444444444444';
  beforeEach(() => {
    localStorage.setItem(`onju-routine-day:${OWNER}`, JSON.stringify({ v: 1, slots: { [`habit:${H1}`]: 'night' },
      moves: { [DAY]: { [`todo:${T1}`]: 'ev' } }, faithAlt: { [DAY]: [FAITH] }, dayStart: 3 }));
  });
  afterEach(() => { removeOwnerRoutineDay(OWNER); useRoutineDayLocal.getState().load('', ''); useRoutineStore.setState({ logs: [] }); vi.useRealTimers(); });

  it('DB가 생기기 전 형식의 값을 그대로 읽고, 서버가 준비되기 전에는 대체를 기기에만 둔다', () => {
    useRoutineDayLocal.getState().load(OWNER, DAY);
    const { data: loaded, setFaithAlt } = useRoutineDayLocal.getState();
    expect(loaded.slots).toEqual({ [`habit:${H1}`]: 'night' });
    expect(loaded.moves[DAY]).toEqual({ [`todo:${T1}`]: 'ev' });
    expect(loaded.faithAlt[DAY]).toEqual([FAITH]);
    expect(loaded.server).toBeUndefined();
    setFaithAlt(DAY, H2, true);
    expect(useRoutineDayLocal.getState().data.faithAlt[DAY]).toEqual([FAITH, H2]);
    expect(useRoutineStore.getState().logs).toEqual([]);
    setFaithAlt(DAY, H2, false);
    expect(JSON.parse(localStorage.getItem(`onju-routine-day:${OWNER}`)!).faithAlt[DAY]).toEqual([FAITH]);
  });

  it("하루가 바뀌는 시각을 읽으면 '오늘'이 루틴 화면과 같아지고, 계정을 비우면 0시로 돌아간다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 21, 1, 30));
    expect(today()).toBe('2026-12-21');
    useRoutineDayLocal.getState().load(OWNER, DAY);
    expect(getDayStartHour()).toBe(3);
    expect(today()).toBe('2026-12-20');
    expect(logicalNow().getDate()).toBe(20);
    vi.setSystemTime(new Date(2026, 11, 21, 3, 0));
    expect(today()).toBe('2026-12-21');
    useRoutineDayLocal.getState().load('', '');
    expect(getDayStartHour()).toBe(0);
    setDayStartHour(9);
    expect(getDayStartHour()).toBe(0);
  });
});
