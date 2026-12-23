import { beforeEach, expect, test, vi } from 'vitest';
import type { RoutineLog } from '../types';
import { checkWrite } from '../data/recordWrites';
import { routineLogFromRow } from '../data/mappers';
import { buildDayItems } from '../lib/routineDay/dayItems';

const sent: RoutineLog[] = [];
vi.mock('../data/repos', () => ({ upsertRoutineLog: (log: RoutineLog) => { sent.push(log); }, upsertRoutine: vi.fn(), saveRoutineMemo: vi.fn() }));
const { useRoutineStore } = await import('./routineStore');

const ID = '11111111-1111-4111-8111-111111111111', DAY = '2026-12-20';
const log = () => useRoutineStore.getState().logs.find(l => l.routineId === ID && l.date === DAY);
const values = (l: RoutineLog) => (checkWrite(l) as unknown as { args: { item_values: Record<string, unknown> } }).args.item_values;
beforeEach(() => { sent.length = 0; useRoutineStore.setState({ logs: [] }); });

test("신앙 루틴 '대체'는 달성으로 저장되고 서버에 대체 표시와 함께 간다", () => {
  useRoutineStore.getState().setRoutineSubstitute(ID, DAY, true);
  expect(log()).toMatchObject({ completed: true, skipped: false, substitute: true });
  expect(useRoutineStore.getState().isCompleted(ID, DAY)).toBe(true);
  expect(values(sent[0])).toMatchObject({ completed: true, skipped: false, substitute: true });
  // 새 기록은 메모의 첫 기준 버전도 함께 정한다(수행 체크와 같은 규칙).
  expect(sent[0].memoRevision).toBe(sent[0].checkRequestId);
});

test('대체를 풀면 안 한 상태로 돌아가고, 대체가 아닌 기록에는 아무 요청도 보내지 않는다', () => {
  const store = useRoutineStore.getState();
  store.setRoutineSubstitute(ID, DAY, false);
  expect(sent).toHaveLength(0);
  store.toggleRoutineLog(ID, DAY);
  useRoutineStore.getState().setRoutineSubstitute(ID, DAY, false);
  expect(sent).toHaveLength(1);
  expect(log()).toMatchObject({ completed: true });
  useRoutineStore.getState().setRoutineSubstitute(ID, DAY, true);
  useRoutineStore.getState().setRoutineSubstitute(ID, DAY, false);
  expect(log()).toMatchObject({ completed: false, skipped: false });
  expect(log()?.substitute).toBeUndefined();
  expect(values(sent[2])).toEqual({ completed: false, skipped: false, completed_at: null });
});

test('대체한 날을 완료·쉼으로 바꾸면 대체 표시가 풀리고, 예전과 같은 모양의 요청이 간다', () => {
  useRoutineStore.getState().setRoutineSubstitute(ID, DAY, true);
  useRoutineStore.getState().skipRoutineLog(ID, DAY);
  expect(log()).toMatchObject({ completed: false, skipped: true });
  expect(log()?.substitute).toBeUndefined();
  expect(Object.keys(values(sent[1])).sort()).toEqual(['completed', 'completed_at', 'skipped']);
  useRoutineStore.getState().setRoutineSubstitute(ID, DAY, true);
  useRoutineStore.getState().toggleRoutineLog(ID, DAY);
  expect(log()).toMatchObject({ completed: false });
  expect(log()?.substitute).toBeUndefined();
});

test('서버 기록의 대체는 루틴 화면에서 노란 대체로, 기기에만 있던 대체도 그대로 보인다', () => {
  const routine = { id: ID, userId: '', title: '기도', type: 'faith' as const, frequency: 'daily' as const, isActive: true, order: 0, createdAt: '2026-12-01T00:00:00.000Z' };
  const input = { date: DAY, habits: [], habitLogs: [], bundles: [], faithRoutines: [routine], todos: [], slots: {}, moves: {} };
  const server = routineLogFromRow({ id: 'x', routine_id: ID, user_id: 'u', date: DAY, completed: true, skipped: false, substitute: true, completed_at: '2026-12-20T01:00:00Z' });
  expect(buildDayItems({ ...input, routineLogs: [server], faithAlt: [] })[0].state).toBe('alt');
  expect(buildDayItems({ ...input, routineLogs: [{ ...server, substitute: undefined }], faithAlt: [] })[0].state).toBe('done');
  expect(buildDayItems({ ...input, routineLogs: [], faithAlt: [ID] })[0].state).toBe('alt');
  // 예전 서버(대체 칸 없음)의 기록은 대체가 아니다.
  expect(routineLogFromRow({ id: 'x', routine_id: ID, user_id: 'u', date: DAY, completed: true }).substitute).toBeUndefined();
});
