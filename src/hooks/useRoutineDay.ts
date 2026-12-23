import { useEffect, useMemo } from 'react';
import { addDays, format, subDays } from 'date-fns';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import { useTodoStore } from '../store/todoStore';
import { useAuthStore } from '../store/authStore';
import { useLocalNow } from './useLocalNow';
import { useRoutineDayLocal } from '../lib/routineDay/localSeam';
import { buildDayItems, type CheckState, type DayItem } from '../lib/routineDay/dayItems';
import { minutesOfDay, periodAt, type Period } from '../lib/routineDay/periods';
import { newId } from '../utils/id';

function setHabitState(habitId: string, date: string, target: CheckState) {
  const { habitLogs, toggleHabitLog, skipHabitLog, substituteHabitLog } = useHabitStore.getState();
  const log = habitLogs.find(l => l.habitId === habitId && l.date === date);
  if (target === 'done') { if (!log?.completed) toggleHabitLog(habitId, date); }
  else if (target === 'alt') { if (!log?.substitute) substituteHabitLog(habitId, date); }
  else if (target === 'rest') { if (!log?.skipped) skipHabitLog(habitId, date); }
  else if (log?.completed) toggleHabitLog(habitId, date);
  else if (log?.substitute) substituteHabitLog(habitId, date);
  else if (log?.skipped) skipHabitLog(habitId, date);
}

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

  const { habits, habitLogs, personalRoutines } = useHabitStore();
  const { faithRoutines, logs } = useRoutineStore();
  const { todos } = useTodoStore();
  const { load } = local;

  useEffect(() => { load(owner, date); }, [load, owner, date]);

  const items = useMemo(() => buildDayItems({
    date, habits, habitLogs, bundles: personalRoutines, faithRoutines, routineLogs: logs, todos,
    slots: local.data.slots, moves: local.data.moves[date] ?? {}, faithAlt: local.data.faithAlt[date] ?? [], dayStartHour: dayStart,
  }), [dayStart, date, habits, habitLogs, personalRoutines, faithRoutines, logs, todos, local.data]);

  /** 체크 상태를 정한 값으로 맞춘다. 이미 그 상태면 아무것도 보내지 않는다. */
  const setState = (item: DayItem, target: CheckState) => {
    switch (item.source) {
      case 'habit': setHabitState(item.id, date, target); break;
      case 'bundle':
        // 묶음의 완료·대체·쉼은 아직 안 한 습관에만 적용한다. 이미 남긴 기록은 바꾸지 않는다.
        for (const step of item.steps ?? []) if (target === 'none' || step.state === 'none') setHabitState(step.id, date, target);
        break;
      case 'faith': {
        const log = useRoutineStore.getState().logs.find(l => l.routineId === item.id && l.date === date);
        const { toggleRoutineLog, skipRoutineLog } = useRoutineStore.getState();
        if (target === 'done' && !log?.completed) toggleRoutineLog(item.id, date);
        else if (target === 'rest' && !log?.skipped) skipRoutineLog(item.id, date);
        else if (target === 'none' || target === 'alt') {
          if (log?.completed) toggleRoutineLog(item.id, date);
          else if (log?.skipped) skipRoutineLog(item.id, date);
        }
        const alt = (useRoutineDayLocal.getState().data.faithAlt[date] ?? []).includes(item.id);
        if (alt !== (target === 'alt')) local.setFaithAlt(date, item.id, target === 'alt');
        break;
      }
      case 'todo': {
        const todo = useTodoStore.getState().todos.find(t => t.id === item.id);
        if (todo && todo.completed !== (target === 'done')) useTodoStore.getState().toggleTodo(item.id);
        break;
      }
    }
  };

  /**
   * 할 일을 내일로 넘긴다. 서버의 할 일은 날짜를 바꿀 수 없어서, 내일 할 일을 먼저 만들고 오늘 것을 지운다.
   * 중간에 실패해도 할 일이 사라지지 않고 오늘 것이 남는다.
   */
  const moveToTomorrow = (item: DayItem) => {
    const { todos: all, addTodo, removeTodo } = useTodoStore.getState();
    const todo = all.find(t => t.id === item.id);
    if (!todo || todo.completed) return;
    const id = newId();
    addTodo(todo.title, format(addDays(new Date(`${date}T12:00:00`), 1), 'yyyy-MM-dd'), todo.emoji, id);
    local.setSlot(`todo:${id}`, item.period);
    removeTodo(todo.id, todo);
  };

  /** 그날만 다른 시간대로 옮기기 */
  const moveTo = (keys: string[], period: Period) => local.moveForDay(date, keys, period);

  return { now, minutes, date, dayStart, setDayStart: local.setDayStart, current, items, setState, moveTo, moveToTomorrow, saveFailed: local.saveFailed };
}
