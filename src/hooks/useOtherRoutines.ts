import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import { WEEKDAY_LABELS, type DailyRoutine, type HabitFrequency } from '../types';
import { isFaithDue, isHabitDue } from '../utils/scheduledItems';

function frequencyLabel(frequency: HabitFrequency | DailyRoutine['frequency'], customDays?: number[]) {
  const days = Array.isArray(frequency) ? frequency : frequency === 'custom' ? customDays ?? [] : null;
  if (days) return days.length ? [...days].sort((a, b) => (a || 7) - (b || 7)).map(d => WEEKDAY_LABELS[d]).join('·') : '요일 없음';
  return frequency === 'weekdays' ? '평일' : frequency === 'weekends' ? '주말' : '매일';
}

/** 오늘 예정이 없어 화면에 안 보이는 습관·신앙 루틴·묶음. 여기서만 수정 화면으로 갈 수 있다. */
export function useOtherRoutines(date: string) {
  const { habits, personalRoutines } = useHabitStore();
  const { faithRoutines } = useRoutineStore();
  const due = new Set(habits.filter(h => isHabitDue(h, date)).map(h => h.id));
  return [
    ...personalRoutines.filter(b => !b.habitIds.some(id => due.has(id))).map(b => ({ id: b.id, title: b.title, label: '묶음', to: `/personal-routines/edit/${b.id}` })),
    ...habits.filter(h => !h.archivedAt && !due.has(h.id)).map(h => ({ id: h.id, title: h.title, label: frequencyLabel(h.frequency, h.customDays), to: `/habits/edit/${h.id}` })),
    ...faithRoutines.filter(r => r.isActive && !r.archivedAt && !isFaithDue(r, date)).map(r => ({ id: r.id, title: r.title, label: frequencyLabel(r.frequency), to: `/faith-routines/edit/${r.id}` })),
  ];
}
