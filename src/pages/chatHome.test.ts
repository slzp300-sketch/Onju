import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
vi.mock('../store/authStore', async () => {
  const { create } = await import('zustand');
  return { useAuthStore: create(() => ({ user: { id: 'preview-user', name: '체험', email: 'preview@example.invalid' } })) };
});
import { setOutboxOwner } from '../lib/sync/outbox';
import ChatHome from './ChatHome';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import { useTodoStore } from '../store/todoStore';

let root: Root, host: HTMLDivElement;
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 9, 27, 12));
  setOutboxOwner('preview-user');
  useHabitStore.setState({ habits: [], habitLogs: [], personalRoutines: [] });
  useRoutineStore.setState({ faithRoutines: [], logs: [] });
  useTodoStore.setState({ todos: [{ id: 'todo', userId: '', title: '확인할 일', date: '2026-10-27', completed: false, createdAt: '' }] });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(h(MemoryRouter, null, h(ChatHome))));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); setOutboxOwner(null); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function press(label: string) {
  const button = [...host.querySelectorAll('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label)!;
  await act(async () => button.click());
  await act(async () => vi.advanceTimersByTimeAsync(600));
}

test('온주 홈은 오늘 실제 기록을 보여 주고, 답에서 체크하면 기록에 남는다', async () => {
  expect(host.textContent).toContain('좋은 오후예요');
  expect(host.textContent).toContain('오늘 할 일 1개가 남았어요');
  await press('오늘 뭐 남았어?');
  expect(host.textContent).toContain('남은 건 1개예요.');
  await press('확인할 일 체크');
  expect(useTodoStore.getState().todos[0].completed).toBe(true);
  expect(host.querySelector('[aria-label="확인할 일 체크 풀기"]')).not.toBeNull();
  await press('새 대화');
  expect(host.textContent).toContain('오늘 다 했어요. 푹 쉬어요');
});
