/**
 * 하루치 루틴 화면 항목 만들기 (순수 함수).
 * 왼쪽 '루틴' = 습관·루틴 묶음·신앙 루틴, 오른쪽 '할 일' = 그날의 할 일.
 * 시간대는 임시 저장 자리(localSeam)의 값 → 기존 칸(신앙 루틴 time_slot) → '언제' 글자 추측 순으로 정한다.
 */
import type { DailyRoutine, Habit, PersonalRoutine, RoutineLog, Todo } from '../../types';
import { isFaithDue, isHabitDue } from '../../utils/scheduledItems';
import { parseFaithMemo } from '../../utils/faithMemo';
import { itemOnDate } from '../../utils/scheduleHistory';
import { format } from 'date-fns';
import { periodAt, periodIndex, minutesOfDay, type Period } from './periods';

/** 체크 상태: 안 함 / 완료(녹색) / 대체(노란색) / 쉼(빨간색) */
export type CheckState = 'none' | 'done' | 'alt' | 'rest';

export interface DayItem {
  key: string;
  kind: 'routine' | 'todo';
  source: 'habit' | 'bundle' | 'faith' | 'todo';
  id: string;
  title: string;
  period: Period;
  state: CheckState;
  /** 신앙 루틴이면 true */
  faith: boolean;
  /** 루틴 묶음: 그날 할 습관들 (묶음 순서대로) */
  steps?: DayItem[];
  /** 대체로 했을 때 보여 줄 작은 버전 (습관의 대체 습관) */
  altText?: string;
  /** 오늘 남긴 기록(말씀·기도)이 있으면 true */
  hasMemo?: boolean;
  /** 완료한 시각 HH:mm (서버에 시각이 있는 신앙 루틴·할 일만) */
  at?: string;
}

const hhmm = (iso: string | undefined) => {
  if (!iso) return undefined;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : format(d, 'HH:mm');
};

interface HabitLogLike {
  habitId: string;
  date: string;
  completed: boolean;
  skipped?: boolean;
  substitute?: boolean;
}

export interface DayInput {
  date: string;
  habits: Habit[];
  habitLogs: HabitLogLike[];
  bundles: PersonalRoutine[];
  faithRoutines: DailyRoutine[];
  routineLogs: RoutineLog[];
  todos: Todo[];
  slots: Record<string, Period>;
  moves: Record<string, Period>;
  faithAlt: string[];
  /** 하루가 바뀌는 시각 (기본 0시) */
  dayStartHour?: number;
}

const RULES: [RegExp, Period][] = [
  [/자기\s*전|잠들|취침|밤|씻고/, 'night'],
  [/저녁|퇴근/, 'ev'],
  [/점심|낮|오후|식사\s*후/, 'noon'],
  [/아침|기상|출근|눈\s*뜨|새벽|오전/, 'am'],
];

/** '언제' 글자에서 시간대를 짐작한다. 모르면 null. */
export function guessPeriod(text: string | undefined): Period | null {
  if (!text) return null;
  for (const [re, p] of RULES) if (re.test(text)) return p;
  return null;
}

const FAITH_SLOT: Record<string, Period> = { morning: 'am', afternoon: 'noon', evening: 'ev' };

function habitState(log: HabitLogLike | undefined): CheckState {
  if (!log) return 'none';
  if (log.completed) return 'done';
  if (log.substitute) return 'alt';
  if (log.skipped) return 'rest';
  return 'none';
}

function bundleState(states: CheckState[]): CheckState {
  if (!states.length || states.some(s => s === 'none')) return 'none';
  if (states.every(s => s === 'rest')) return 'rest';
  if (states.every(s => s === 'done')) return 'done';
  return 'alt';
}

/** 할 일의 기본 시간대: 그날 만든 할 일이면 만든 시각의 시간대, 아니면 아침. */
function todoDefault(todo: Todo, dayStartHour: number): Period {
  const created = new Date(todo.createdAt);
  if (Number.isNaN(created.getTime()) || format(created, 'yyyy-MM-dd') !== todo.date) return 'am';
  return periodAt(minutesOfDay(created), dayStartHour);
}

export function buildDayItems(input: DayInput): DayItem[] {
  const { date, slots, moves } = input;
  const pick = (key: string, fallback: Period) => moves[key] ?? slots[key] ?? fallback;
  const logOf = (habitId: string) => input.habitLogs.find(l => l.habitId === habitId && l.date === date);
  const items: DayItem[] = [];

  const dueHabits = input.habits.filter(h => isHabitDue(h, date)).map(h => itemOnDate(h, date));
  const inBundle = new Set(input.bundles.flatMap(b => b.habitIds));
  const habitItem = (h: Habit, period: Period): DayItem => ({
    key: `habit:${h.id}`, kind: 'routine', source: 'habit', id: h.id, title: h.title, faith: false,
    period, state: habitState(logOf(h.id)), altText: h.miniRoutine || undefined,
  });

  for (const b of input.bundles) {
    const ids = b.habitIds.filter(id => dueHabits.some(h => h.id === id));
    if (!ids.length) continue;
    const first = dueHabits.find(h => h.id === ids[0]);
    const key = `bundle:${b.id}`;
    const period = pick(key, guessPeriod(b.when) ?? guessPeriod(first?.when) ?? 'am');
    const steps = ids.flatMap(id => dueHabits.filter(h => h.id === id)).map(h => habitItem(h, period));
    items.push({
      key, kind: 'routine', source: 'bundle', id: b.id, title: b.title, faith: false,
      period, state: bundleState(steps.map(x => x.state)), steps,
    });
  }

  for (const h of dueHabits) {
    if (inBundle.has(h.id)) continue;
    items.push(habitItem(h, pick(`habit:${h.id}`, guessPeriod(h.when) ?? 'am')));
  }

  const alt = new Set(input.faithAlt);
  for (const r of input.faithRoutines.filter(x => isFaithDue(x, date)).map(x => itemOnDate(x, date))) {
    const key = `faith:${r.id}`;
    const log = input.routineLogs.find(l => l.routineId === r.id && l.date === date);
    const state: CheckState = log?.completed ? 'done' : log?.skipped ? 'rest' : alt.has(r.id) ? 'alt' : 'none';
    items.push({
      key, kind: 'routine', source: 'faith', id: r.id, title: r.title, faith: true,
      period: pick(key, (r.timeSlot && FAITH_SLOT[r.timeSlot]) || guessPeriod(r.when) || guessPeriod(r.title) || 'am'),
      state, at: state === 'done' ? hhmm(log?.completedAt) : undefined, hasMemo: !!parseFaithMemo(log?.memo),
    });
  }

  for (const t of input.todos.filter(x => x.date === date)) {
    const key = `todo:${t.id}`;
    items.push({
      key, kind: 'todo', source: 'todo', id: t.id, title: t.title, faith: false,
      period: pick(key, todoDefault(t, input.dayStartHour ?? 0)),
      state: t.completed ? 'done' : 'none', at: t.completed ? hhmm(t.completedAt) : undefined,
    });
  }
  return items;
}

/** 지금 시간대보다 앞선 칸에 남은 항목 (아직 못 한 일) */
export function missedItems(items: DayItem[], current: Period): DayItem[] {
  const c = periodIndex(current);
  return items.filter(x => x.state === 'none' && periodIndex(x.period) < c);
}

/** 열쇠로 항목 찾기. 루틴 묶음 안의 습관도 찾는다. */
export function findItem(items: DayItem[], key: string | undefined): DayItem | undefined {
  return key ? items.find(x => x.key === key) ?? items.flatMap(x => x.steps ?? []).find(x => x.key === key) : undefined;
}

export function periodCount(items: DayItem[], period: Period) {
  const xs = items.filter(x => x.period === period);
  return { done: xs.filter(x => x.state !== 'none').length, total: xs.length };
}
