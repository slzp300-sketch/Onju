import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
const repo = vi.hoisted(() => ({ memo: vi.fn() }));
vi.mock('../data/repos', async importOriginal => {
  const real = await importOriginal<Record<string, unknown>>();
  return { ...Object.fromEntries(Object.keys(real).map(k => [k, typeof real[k] === 'function' ? vi.fn() : real[k]])), saveRoutineMemo: repo.memo };
});
vi.mock('../store/authStore', async () => {
  const { create } = await import('zustand');
  return { useAuthStore: create(() => ({ user: { id: 'A' } })) };
});
import RoutineDay from './RoutineDay';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import { useTodoStore } from '../store/todoStore';
import { useGoalStore } from '../store/goalStore';
import { useRoutineDayLocal } from '../lib/routineDay/localSeam';
import { parseFaithMemo } from '../utils/faithMemo';
import type { DailyRoutine, Habit } from '../types';

const DAY = '2026-12-18'; // 금요일
const habit = (id: string, title: string, patch: Partial<Habit> = {}): Habit => ({ id, userId: '', title, emoji: '', frequency: 'daily', when: '', createdAt: '2026-12-01T00:00:00.000Z', ...patch });
const faith = (id: string, title: string): DailyRoutine => ({ id, userId: '', title, type: 'faith', frequency: 'daily', isActive: true, order: 0, createdAt: '2026-12-01T00:00:00.000Z' });

let root: Root, host: HTMLDivElement, router: ReturnType<typeof createMemoryRouter>;
const stub = (path: string) => ({ path, element: h('p', null, path) });
/** 뒤 팝업 위에 새 팝업이 뜰 수 있어 맨 위 것을 본다 */
const popup = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ?? null;
const button = (name: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === name || b.textContent?.trim() === name);
/** 팝업이 열리고 닫히는 움직임이 끝나기를 기다린다 (움직임은 건너뛰게 해 두어 짧다) */
const settle = () => act(async () => { await new Promise(done => setTimeout(done, 60)); });
async function press(name: string, scope?: ParentNode) {
  const found = button(name, scope);
  expect(found, name).toBeDefined();
  await act(async () => found!.click());
  await settle();
}
/** 화면의 항목 이름을 눌러 팝업을 연다 */
async function open(title: string) {
  const name = [...document.querySelectorAll<HTMLButtonElement>('.rd-nm')].find(b => b.textContent?.startsWith(title));
  expect(name, title).toBeDefined();
  await act(async () => name!.click());
  await settle();
  expect(popup()?.querySelector('h2')?.textContent).toBe(title);
}
const habitLog = (id: string) => useHabitStore.getState().habitLogs.find(l => l.habitId === id && l.date === DAY);
const faithLog = (id: string) => useRoutineStore.getState().logs.find(l => l.routineId === id && l.date === DAY);

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); MotionGlobalConfig.skipAnimations = true;
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  Element.prototype.scrollTo = vi.fn() as never;
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 18, 9)); vi.clearAllMocks(); localStorage.clear();
  useHabitStore.setState({
    habits: [habit('h1', '물 한 컵', { twoMinuteHabit: '컵 꺼내기' }), habit('h2', '이불 개기'), habit('h3', '스트레칭'), habit('h4', '주말 산책', { frequency: 'custom', customDays: [6, 0] })],
    habitLogs: [], personalRoutines: [{ id: 'b1', userId: '', title: '아침 준비', emoji: '', when: '', habitIds: ['h2', 'h3'], timerEnabled: true, createdAt: '' }],
  });
  useRoutineStore.setState({ faithRoutines: [faith('f1', '아침 기도')], logs: [], personalRoutines: [] });
  useTodoStore.setState({ todos: [{ id: 't1', userId: '', title: '메일 보내기', date: DAY, completed: false, createdAt: '2026-12-18T00:00:00.000Z' }] });
  useGoalStore.setState({ monthlyGoals: [], weeklyGoals: [] });
  useRoutineDayLocal.setState({ owner: '', data: { v: 1, slots: {}, moves: {}, faithAlt: {} } });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  router = createMemoryRouter([{ path: '/routine', element: h(RoutineDay) }, ...['/habits/edit/:id', '/personal-routines/edit/:id', '/faith-routines/edit/:id', '/todos/edit/:id', '/faith-notes', '/routine-timer/:id', '/review'].map(stub)], { initialEntries: ['/routine'] });
  await act(async () => root.render(h(RouterProvider, { router })));
});
afterEach(async () => { await act(async () => root.unmount()); MotionGlobalConfig.skipAnimations = false; router.dispose(); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test('습관 팝업에서 완료·대체·쉼·체크 풀기를 하면 그 상태로 저장된다', async () => {
  await open('물 한 컵'); await press('완료', popup()!);
  expect(habitLog('h1')?.completed).toBe(true); expect(popup()).toBeNull();
  await open('물 한 컵'); await press('대체로 하기', popup()!);
  expect(habitLog('h1')).toMatchObject({ completed: false, substitute: true });
  await open('물 한 컵'); await press('오늘 쉬기', popup()!);
  expect(habitLog('h1')).toMatchObject({ completed: false, skipped: true }); expect(habitLog('h1')?.substitute).toBeFalsy();
  await open('물 한 컵'); await press('체크 풀기', popup()!);
  expect(habitLog('h1')?.completed || habitLog('h1')?.skipped || habitLog('h1')?.substitute).toBeFalsy();
});

test('묶음을 쉬어도 이미 한 습관의 기록은 그대로 두고, 안의 습관 팝업에서 묶음으로 돌아온다', async () => {
  await open('아침 준비'); await press('이불 개기 체크', popup()!);
  expect(habitLog('h2')?.completed).toBe(true);
  await press('스트레칭 자세히', popup()!);
  expect(popup()?.querySelector('h2')?.textContent).toBe('스트레칭'); expect(button('보관', popup()!)).toBeUndefined();
  await press('아침 준비 묶음으로 돌아가기', popup()!);
  await press('오늘 쉬기', popup()!);
  expect(habitLog('h2')).toMatchObject({ completed: true }); expect(habitLog('h2')?.skipped).toBeFalsy();
  expect(habitLog('h3')?.skipped).toBe(true);
});

test('신앙 루틴의 대체와 완료는 함께 남지 않는다', async () => {
  await open('아침 기도'); await press('대체로 하기', popup()!);
  expect(useRoutineDayLocal.getState().data.faithAlt[DAY]).toEqual(['f1']); expect(faithLog('f1')?.completed).toBeFalsy();
  await open('아침 기도'); await press('체크 풀기', popup()!);
  await open('아침 기도'); await press('완료', popup()!);
  expect(faithLog('f1')?.completed).toBe(true); expect(useRoutineDayLocal.getState().data.faithAlt[DAY] ?? []).toEqual([]);
});

test('체크하기 전에도 기도 메모를 남길 수 있고 완료로 바뀌지 않는다', async () => {
  await open('아침 기도'); await press('기도 메모', popup()!);
  expect(button('저장', popup()!)?.disabled).toBe(true);
  const field = popup()!.querySelector('textarea')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, '예시 기도'); field.dispatchEvent(new Event('input', { bubbles: true })); });
  await press('저장', popup()!);
  expect(parseFaithMemo(faithLog('f1')?.memo)?.type).toBe('prayer'); expect(faithLog('f1')?.completed).toBe(false);
  expect(repo.memo).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.rd')?.textContent).toContain('기록 남김');
});

test('타이머와 2분만은 완료를 눌러야 기록되고 닫으면 기록하지 않는다', async () => {
  await open('물 한 컵'); await press('타이머', popup()!); await press('집중 모드 닫기');
  expect(habitLog('h1')?.completed).toBeFalsy();
  await open('물 한 컵'); await press('2분만', popup()!);
  expect(popup()?.textContent).toContain('컵 꺼내기');
  await press('2분 시작', popup()!); await press('완료', popup()!);
  expect(habitLog('h1')?.completed).toBe(true); expect(popup()).toBeNull();
});

test('수정·묶음 타이머·지난 기록은 각 화면으로 이동한다', async () => {
  await open('물 한 컵'); await press('수정', popup()!); expect(router.state.location.pathname).toBe('/habits/edit/h1');
  await act(async () => router.navigate('/routine'));
  await open('아침 준비'); await press('순서대로', popup()!);
  expect(router.state.location.pathname).toBe('/routine-timer/b1'); expect(router.state.location.state).toEqual({ date: DAY });
  await act(async () => router.navigate('/routine'));
  await open('아침 기도'); await press('지난 말씀·기도 기록 보기 ›', popup()!); expect(router.state.location.pathname).toBe('/faith-notes');
});

test('보관은 확인한 뒤에만 하고, 오늘 체크한 기록이 있으면 막는다', async () => {
  await open('물 한 컵'); await press('보관', popup()!); await press('취소', popup()!);
  expect(useHabitStore.getState().habits.find(x => x.id === 'h1')?.archivedAt).toBeUndefined();
  await open('물 한 컵'); await press('완료', popup()!);
  await open('물 한 컵'); await press('보관', popup()!); expect(popup()).toBeNull();
  await open('물 한 컵'); await press('체크 풀기', popup()!);
  await open('물 한 컵'); await press('보관', popup()!); await press('보관', popup()!);
  expect(useHabitStore.getState().habits.find(x => x.id === 'h1')?.archivedAt).toBeTruthy();
});

test('할 일은 다른 시간대와 내일로 옮길 수 있고 내일 것을 먼저 만든다', async () => {
  await open('메일 보내기'); await press('저녁으로 옮기기', popup()!);
  expect(useRoutineDayLocal.getState().data.moves[DAY]).toEqual({ 'todo:t1': 'ev' });
  await open('메일 보내기'); await press('내일로', popup()!);
  const next = useTodoStore.getState().todos.find(t => t.date === '2026-12-19');
  expect(next).toMatchObject({ title: '메일 보내기', completed: false }); expect(next?.id).not.toBe('t1');
  expect(useRoutineDayLocal.getState().data.slots[`todo:${next!.id}`]).toBe('ev');
});

test('오늘 예정이 아닌 습관은 + 메뉴에서 찾아 수정할 수 있다', async () => {
  expect(document.querySelector('.rd')?.textContent).not.toContain('주말 산책');
  const plus = [...document.querySelectorAll<HTMLButtonElement>('.rd-head button')].find(b => b.getAttribute('aria-label')?.includes('추가'))!;
  await act(async () => plus.click());
  const row = [...document.querySelectorAll('button')].find(b => b.textContent?.startsWith('오늘 안 하는 루틴'))!;
  await act(async () => row.click()); await settle();
  await press('주말 산책 수정'); expect(router.state.location.pathname).toBe('/habits/edit/h4');
});
