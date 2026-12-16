// AI 비서가 제안하고 사용자가 승인한 변경을 앱이 스토어로 반영·되돌리는 부분을 검사한다(가짜 데이터).
import { beforeEach, expect, test, vi } from 'vitest';
const remote = vi.hoisted(() => ({ enqueue: vi.fn() }));
vi.mock('./sync/outbox', () => ({ enqueue: remote.enqueue, isOutboxOwner: () => true, pendingRecordIds: () => [], pendingPlanIds: () => [], pendingGoalDeletionIds: () => [] }));
vi.mock('./supabase', () => ({ supabase: {} }));
vi.mock('../store/authStore', async () => { const { create } = await import('zustand'); return { useAuthStore: create(() => ({ user: { id: 'A' } as { id: string } | null })) }; });
import { useAuthStore } from '../store/authStore';
import { useGoalStore } from '../store/goalStore';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import type { DailyRoutine, Habit, MonthlyGoal, User } from '../types';
import { today } from '../utils/date';
import { applyAssistantChanges, undoAssistantChanges, wasAssistantProposalApplied } from './assistantChanges';

const run: Habit = { id: 'h1', revision: 'r0', userId: '', title: '아침 달리기', emoji: '🏃', frequency: 'custom', customDays: [1, 3, 5], when: '아침', twoMinuteHabit: '운동화 신기', createdAt: '2026-11-01T00:00:00Z' };
const pray: DailyRoutine = { id: 'f1', revision: 'r0', userId: '', title: '저녁 기도', emoji: '🙏', type: 'faith', isActive: true, order: 0, frequency: 'daily', createdAt: '2026-11-01T00:00:00Z' };
const goal: MonthlyGoal = { id: 'g1', revision: 'r0', userId: '', title: '나는 몸을 움직이는 사람이야', toBeStatement: '나는 몸을 움직이는 사람이야', category: 'personal', month: 12, year: 2026, startDate: '2026-12-01', endDate: '2999-12-31', status: 'active', createdAt: '2026-12-01T00:00:00Z' };

beforeEach(() => {
  remote.enqueue.mockReset();
  localStorage.clear();
  useAuthStore.setState({ user: { id: 'A' } as User });
  useHabitStore.setState({ habits: [run], personalRoutines: [], habitLogs: [] });
  useRoutineStore.setState({ personalRoutines: [], faithRoutines: [pray], logs: [] });
  useGoalStore.setState({ monthlyGoals: [goal], weeklyGoals: [], goalSlots: 2 });
});

test('습관·신앙 루틴·목표를 만들고, 되돌리면 습관·루틴은 보관하고 목표는 삭제를 요청한다', () => {
  const result = applyAssistantChanges([
    { type: 'create_practice', kind: 'habit', title: '저녁 스트레칭', emoji: '🧘', days: [1, 3, 5], when: '퇴근하고', twoMinuteHabit: '매트 펴기', goalId: 'g1' },
    { type: 'create_practice', kind: 'faith_routine', title: '말씀 한 장', emoji: '📖', days: [0, 1, 2, 3, 4, 5, 6], when: '자기 전' },
    { type: 'create_goal', title: '나는 일찍 자는 사람이야', category: 'personal', startDate: today(), endDate: '2999-01-31' },
  ], 'A', 'p1');
  expect(result.ok).toBe(true);
  const habit = useHabitStore.getState().habits.find(h => h.title === '저녁 스트레칭')!;
  expect(habit).toMatchObject({ userId: '', frequency: 'custom', customDays: [1, 3, 5], when: '퇴근하고', twoMinuteHabit: '매트 펴기', goalId: 'g1' });
  expect(habit.id).toMatch(/^[0-9a-f-]{36}$/);
  expect(useRoutineStore.getState().faithRoutines.find(r => r.title === '말씀 한 장')).toMatchObject({ type: 'faith', isActive: true, order: 1, frequency: 'daily' });
  const created = useGoalStore.getState().monthlyGoals.find(g => g.title === '나는 일찍 자는 사람이야')!;
  expect(created).toMatchObject({ toBeStatement: '나는 일찍 자는 사람이야', status: 'active', category: 'personal' });
  expect(remote.enqueue).toHaveBeenCalledTimes(3);

  expect(undoAssistantChanges(result.undo, 'A')).toEqual({ undone: 3, skipped: [] });
  expect(useHabitStore.getState().habits.find(h => h.id === habit.id)?.archivedAt).toBe(today());
  expect(useRoutineStore.getState().faithRoutines.find(r => r.title === '말씀 한 장')).toMatchObject({ isActive: false, archivedAt: today() });
  // 목표 삭제는 서버 확인 전까지 목록에 남는다(기존 삭제 규칙).
  expect(useGoalStore.getState().monthlyGoals.some(g => g.id === created.id)).toBe(true);
  expect(remote.enqueue).toHaveBeenCalledTimes(6);
});

test('요일 수정은 오늘부터 적용하고 지난 일정 이력을 남기며, 되돌리면 원래 요일로 돌아간다', () => {
  const result = applyAssistantChanges([{ type: 'update_practice', target: 'habit', id: 'h1', title: '아침 달리기', before: { days: [1, 3, 5] }, after: { days: [1, 2, 3, 4, 5] } }], 'A', 'p2');
  expect(result.ok).toBe(true);
  const changed = useHabitStore.getState().habits[0];
  expect(changed).toMatchObject({ frequency: 'weekdays', title: '아침 달리기', twoMinuteHabit: '운동화 신기' });
  expect(changed.customDays).toBeUndefined();
  expect(changed.scheduleHistory?.map(r => r.frequency)).toEqual(['custom', 'weekdays']);
  expect(undoAssistantChanges(result.undo, 'A').undone).toBe(1);
  expect(useHabitStore.getState().habits[0]).toMatchObject({ frequency: 'custom', customDays: [1, 3, 5] });
});

test('보관과 목표 수정을 반영하고 되돌린다', () => {
  const result = applyAssistantChanges([
    { type: 'archive_practice', target: 'routine', id: 'f1', title: '저녁 기도' },
    { type: 'update_goal', id: 'g1', title: goal.title, before: { title: goal.title }, after: { title: '나는 매일 걷는 사람이야', description: '가볍게' } },
  ], 'A', 'p3');
  expect(result.ok).toBe(true);
  expect(useRoutineStore.getState().faithRoutines[0]).toMatchObject({ isActive: false, archivedAt: today() });
  expect(useGoalStore.getState().monthlyGoals[0]).toMatchObject({ title: '나는 매일 걷는 사람이야', toBeStatement: '나는 매일 걷는 사람이야', description: '가볍게', endDate: '2999-12-31' });
  expect(undoAssistantChanges(result.undo, 'A').undone).toBe(2);
  expect(useRoutineStore.getState().faithRoutines[0].isActive).toBe(true);
  expect(useRoutineStore.getState().faithRoutines[0].archivedAt).toBeUndefined();
  expect(useGoalStore.getState().monthlyGoals[0]).toMatchObject({ title: goal.title, endDate: '2999-12-31' });
});

test('그 사이 기록이 바뀌었거나 목표 자리가 없으면 아무것도 반영하지 않는다', () => {
  const stale = applyAssistantChanges([
    { type: 'create_practice', kind: 'habit', title: '물 마시기', emoji: '💧', days: [0, 1, 2, 3, 4, 5, 6], when: '아침' },
    { type: 'update_practice', target: 'habit', id: 'h1', title: '아침 달리기', before: { days: [2, 4] }, after: { days: [1] } },
  ], 'A', 'p4');
  expect(stale).toMatchObject({ ok: false, undo: [] });
  expect(useHabitStore.getState().habits).toEqual([run]);

  useGoalStore.setState({ goalSlots: 1 });
  expect(applyAssistantChanges([{ type: 'create_goal', title: '새 목표', category: 'personal', startDate: today(), endDate: '2999-01-31' }], 'A', 'p5').ok).toBe(false);
  expect(applyAssistantChanges([{ type: 'archive_practice', target: 'habit', id: 'missing', title: '없는 습관' }], 'A', 'p6').ok).toBe(false);
  expect(applyAssistantChanges([{ type: 'create_practice', kind: 'faith_routine', title: '묵상', emoji: '📖', days: [0], when: '아침', goalId: 'g1' }], 'A', 'p7').ok).toBe(false);
  expect(remote.enqueue).not.toHaveBeenCalled();
});

test('승인한 계정이 아니면 반영도 되돌리기도 하지 않는다', () => {
  const ok = applyAssistantChanges([{ type: 'archive_practice', target: 'habit', id: 'h1', title: '아침 달리기' }], 'A', 'p8');
  useAuthStore.setState({ user: { id: 'B' } as User });
  expect(undoAssistantChanges(ok.undo, 'A')).toEqual({ undone: 0, skipped: ['아침 달리기'] });
  expect(applyAssistantChanges([{ type: 'archive_practice', target: 'routine', id: 'f1', title: '저녁 기도' }], 'A', 'p9').ok).toBe(false);
  useAuthStore.setState({ user: null });
  expect(applyAssistantChanges([{ type: 'archive_practice', target: 'routine', id: 'f1', title: '저녁 기도' }], '', 'p99').ok).toBe(false);
  expect(useRoutineStore.getState().faithRoutines[0].isActive).toBe(true);
});

test('반영 뒤 사용자가 직접 고친 항목은 되돌리기가 덮지 않는다', () => {
  const result = applyAssistantChanges([{ type: 'update_practice', target: 'habit', id: 'h1', title: '아침 달리기', before: { when: '아침' }, after: { when: '점심' } }], 'A', 'p10');
  useHabitStore.getState().updateHabit('h1', { when: '저녁' });
  expect(undoAssistantChanges(result.undo, 'A')).toEqual({ undone: 0, skipped: ['아침 달리기'] });
  expect(useHabitStore.getState().habits[0].when).toBe('저녁');
});

test('저장 요청을 기기에 보관하지 못하면 실패로 알리고, 앞에서 반영된 것만 되돌리기에 남긴다', () => {
  remote.enqueue.mockImplementationOnce(() => undefined).mockImplementationOnce(() => { throw new Error('quota'); });
  const result = applyAssistantChanges([
    { type: 'update_practice', target: 'habit', id: 'h1', title: '아침 달리기', before: { when: '아침' }, after: { when: '점심' } },
    { type: 'archive_practice', target: 'routine', id: 'f1', title: '저녁 기도' },
  ], 'A', 'p11');
  expect(result.ok).toBe(false);
  expect(result.undo).toHaveLength(1);
  expect(useRoutineStore.getState().faithRoutines[0].isActive).toBe(true);
});

test('같은 제안은 이 기기에서 한 번만 반영한다(승인 응답이 끊겨 같은 목록을 다시 받았을 때)', () => {
  const actions = [{ type: 'create_practice' as const, kind: 'habit' as const, title: '저녁 스트레칭', emoji: '🧘', days: [1, 3, 5], when: '퇴근하고' }];
  expect(wasAssistantProposalApplied('same', 'A')).toBe(false);
  expect(applyAssistantChanges(actions, 'A', 'same').ok).toBe(true);
  expect(wasAssistantProposalApplied('same', 'A')).toBe(true);
  expect(applyAssistantChanges(actions, 'A', 'same')).toMatchObject({ ok: false, already: true, undo: [] });
  expect(useHabitStore.getState().habits.filter(h => h.title === '저녁 스트레칭')).toHaveLength(1);
  // 표시는 계정별이다. 기기에 표시를 남기지 못하면 반영하지 않는다.
  expect(wasAssistantProposalApplied('same', 'B')).toBe(false);
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  expect(applyAssistantChanges([{ type: 'archive_practice', target: 'habit', id: 'h1', title: '아침 달리기' }], 'A', 'other')).toMatchObject({ ok: false, undo: [] });
  setItem.mockRestore();
  expect(useHabitStore.getState().habits.find(h => h.id === 'h1')?.archivedAt).toBeUndefined();
});
