import { useEffect, useMemo } from 'react';
import { format, subDays } from 'date-fns';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import { useTodoStore } from '../store/todoStore';
import { useAuthStore } from '../store/authStore';
import { useLocalNow } from './useLocalNow';
import { useRoutineDayLocal } from '../lib/routineDay/localSeam';
import { buildDayItems, type DayItem } from '../lib/routineDay/dayItems';
import { minutesOfDay, periodAt, type Period } from '../lib/routineDay/periods';

/**
 * 새 루틴 화면의 하루.
 * 하루는 '하루가 바뀌는 시각'(기본 0시, 사용자가 0~6시 중 고름)에 넘어간다.
 * 예를 들어 3시로 정하면 0~3시에는 전날 기록을 보여 주고 체크한다.
 */
export function useRoutineDay() {
  const now = useLocalNow();
  const minutes = minutesOfDay(now);
  const owner = useAuthStore(s => s.user?.id ?? '');
  const local = useRoutineDayLocal();
  const dayStart = local.owner === owner ? local.data.dayStart ?? 0 : 0;
  const date = format(minutes < dayStart * 60 ? subDays(now, 1) : now, 'yyyy-MM-dd');
  const current: Period = periodAt(minutes, dayStart);

  const { habits, habitLogs, personalRoutines, toggleHabitLog, skipHabitLog, substituteHabitLog } = useHabitStore();
  const { faithRoutines, logs, toggleRoutineLog, skipRoutineLog } = useRoutineStore();
  const { todos, toggleTodo } = useTodoStore();
  const { load } = local;

  useEffect(() => { load(owner, date); }, [load, owner, date]);

  const items = useMemo(() => buildDayItems({
    date, habits, habitLogs, bundles: personalRoutines, faithRoutines, routineLogs: logs, todos,
    slots: local.data.slots, moves: local.data.moves[date] ?? {}, faithAlt: local.data.faithAlt[date] ?? [], dayStartHour: dayStart,
  }), [dayStart, date, habits, habitLogs, personalRoutines, faithRoutines, logs, todos, local.data]);

  const clearHabit = (habitId: string) => {
    const log = habitLogs.find(l => l.habitId === habitId && l.date === date);
    if (!log) return;
    if (log.completed) toggleHabitLog(habitId, date);
    else if (log.substitute) substituteHabitLog(habitId, date);
    else if (log.skipped) skipHabitLog(habitId, date);
  };

  /** 체크 칸 누르기: 안 한 항목은 완료로, 완료·대체·쉼은 체크를 푼다. 체크했으면 true. */
  const toggle = (item: DayItem): boolean => {
    const checking = item.state === 'none';
    switch (item.source) {
      case 'habit':
        if (checking) toggleHabitLog(item.id, date); else clearHabit(item.id);
        break;
      case 'bundle':
        for (const id of item.habitIds ?? []) {
          const log = habitLogs.find(l => l.habitId === id && l.date === date);
          const achieved = !!log && (log.completed || log.skipped || log.substitute);
          if (checking && !achieved) toggleHabitLog(id, date);
          if (!checking) clearHabit(id);
        }
        break;
      case 'faith':
        // 대체를 풀면 안 한 상태로 돌아간다(기기에만 있던 대체와 서버에 저장된 대체 모두).
        if (item.state === 'alt') local.setFaithAlt(date, item.id, false);
        else if (item.state === 'rest') skipRoutineLog(item.id, date);
        else toggleRoutineLog(item.id, date);
        break;
      case 'todo':
        toggleTodo(item.id);
        break;
    }
    return checking;
  };

  /** 그날만 지금 시간대로 옮기기 */
  const moveToNow = (keys: string[]) => local.moveForDay(date, keys, current);

  return { now, minutes, date, dayStart, setDayStart: local.setDayStart, current, items, toggle, moveToNow, saveFailed: local.saveFailed };
}
