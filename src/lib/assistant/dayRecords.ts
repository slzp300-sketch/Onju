/** 온주 홈이 말하는 오늘·이번 주 기록 계산 (순수 함수). */
import { eachDayOfInterval, format, subDays } from 'date-fns';
import type { DailyRoutine, Habit, RoutineLog } from '../../types';
import { getDayCompletion } from '../../utils/dayCompletion';
import { getWeekRangeFor } from '../../utils/date';
import type { DayItem } from '../routineDay/dayItems';
import { PERIODS, periodIndex, type Period } from '../routineDay/periods';

/** 남은 항목을 할 순서대로: 지금 시간대 → 뒤 시간대 → 이미 지난 시간대 */
export function remainingItems(items: DayItem[], current: Period): DayItem[] {
  const now = periodIndex(current);
  const order = (item: DayItem) => (periodIndex(item.period) - now + PERIODS.length) % PERIODS.length;
  return items.filter(x => x.state === 'none').sort((a, b) => order(a) - order(b));
}

/** 인사 아래 한 줄 */
export function remainingLine(items: DayItem[]): string {
  if (items.length === 0) return '오늘 정해 둔 일이 아직 없어요';
  const left = items.filter(x => x.state === 'none');
  if (left.length === 0) return '오늘 다 했어요. 푹 쉬어요';
  const todos = left.filter(x => x.kind === 'todo').length;
  const routines = left.length - todos;
  const parts = [routines ? `루틴 ${routines}개` : '', todos ? `할 일 ${todos}개` : ''].filter(Boolean);
  return `오늘 ${parts.join(', ')}가 남았어요`;
}

export function greeting(hour: number): string {
  if (hour < 5 || hour >= 21) return '오늘도 수고했어요';
  if (hour < 11) return '좋은 아침이에요';
  if (hour < 17) return '좋은 오후예요';
  return '좋은 저녁이에요';
}

export interface WeekRecap {
  /** 이번 주 시작부터 어제까지, 할 일이 있던 날 수 */
  days: number;
  /** 그중 절반 이상 기록한 날 수 (연속 기록과 같은 기준) */
  kept: number;
  /** 가장 많이 놓친 습관·신앙 루틴 (2번 이상일 때만) */
  missed: { title: string; count: number } | null;
}

interface WeekInput {
  date: string;
  weekStartDay: number;
  habits: Habit[];
  habitLogs: Parameters<typeof getDayCompletion>[2];
  faithRoutines: DailyRoutine[];
  routineLogs: RoutineLog[];
}

/** 이번 주 돌아보기. 오늘은 아직 끝나지 않아 세지 않는다. 달성 판단은 통계와 같은 함수를 쓴다. */
export function weekRecap({ date, weekStartDay, habits, habitLogs, faithRoutines, routineLogs }: WeekInput): WeekRecap {
  const today = new Date(`${date}T12:00:00`);
  const { start } = getWeekRangeFor(today, weekStartDay);
  const end = subDays(today, 1);
  const dates = end < start ? [] : eachDayOfInterval({ start, end }).map(d => format(d, 'yyyy-MM-dd'));
  const results = dates.map(d => getDayCompletion(d, habits, habitLogs, faithRoutines, routineLogs)).filter(r => r.state !== 'rest');
  const isMissed = (d: string, h: Habit[], f: DailyRoutine[]) => getDayCompletion(d, h, habitLogs, f, routineLogs).state === 'missed';
  const missed = [
    ...habits.map(h => ({ title: h.title, count: dates.filter(d => isMissed(d, [h], [])).length })),
    ...faithRoutines.map(r => ({ title: r.title, count: dates.filter(d => isMissed(d, [], [r])).length })),
  ].sort((a, b) => b.count - a.count)[0];
  return {
    days: results.length,
    kept: results.filter(r => r.combinedRate >= 50).length,
    missed: missed && missed.count >= 2 ? missed : null,
  };
}
