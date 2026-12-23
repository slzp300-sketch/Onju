import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ItemDialog, { type ItemAction } from './ItemDialog';
import ConfirmModal from '../ui/ConfirmModal';
import FocusMode from '../routines/FocusMode';
import TwoMinuteMode from '../routines/TwoMinuteMode';
import BibleInput from '../routines/BibleInput';
import PrayerMemo from '../routines/PrayerMemo';
import { useHabitStore } from '../../store/habitStore';
import { useRoutineStore } from '../../store/routineStore';
import { useTodoStore } from '../../store/todoStore';
import { toast } from '../../store/toastStore';
import type { useRoutineDay } from '../../hooks/useRoutineDay';
import { findItem, type CheckState, type DayItem } from '../../lib/routineDay/dayItems';
import { PERIOD_LABEL, type Period } from '../../lib/routineDay/periods';
import { inferFaithKind, parseFaithMemo } from '../../utils/faithMemo';
import type { DailyRoutine, Habit, PersonalRoutine, RoutineLog, Todo } from '../../types';

export interface OpenItem { key: string; open: boolean; parentKey?: string }

type Asking =
  | { kind: 'archive'; item: DayItem }
  | { kind: 'bundle'; bundle: PersonalRoutine }
  | { kind: 'todo'; todo: Todo };

interface Props {
  day: ReturnType<typeof useRoutineDay>;
  opened: OpenItem | null;
  setOpened: (next: OpenItem | null) => void;
  pendingKeys: string[];
  /** 체크 상태를 바꾼다. 저장하지 못하면 안내하고 false. */
  mark: (item: DayItem, target: CheckState) => boolean;
  onMoved: (to: Period) => void;
}

const EDIT_PATH = { habit: '/habits/edit/', bundle: '/personal-routines/edit/', faith: '/faith-routines/edit/', todo: '/todos/edit/' } as const;

/** 항목 팝업과 거기서 여는 화면들(타이머·2분·말씀/기도 기록·확인 창)을 한곳에서 띄운다. */
export default function ItemLayer({ day, opened, setOpened, pendingKeys, mark, onMoved }: Props) {
  const navigate = useNavigate();
  const { date, items } = day;
  const [runner, setRunner] = useState<{ mode: 'focus' | 'two'; target: Habit | DailyRoutine; item: DayItem } | null>(null);
  const [memo, setMemo] = useState<{ routine: DailyRoutine; kind: 'bible' | 'prayer'; date: string; base?: RoutineLog } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const item = findItem(items, opened?.key);
  const parent = findItem(items, opened?.parentKey);
  const close = () => { if (opened) setOpened({ ...opened, open: false }); };
  const attempt = (action: () => void) => {
    try { action(); return true; }
    catch (error) { toast.error(error instanceof Error ? error.message : '저장하지 못했어요. 다시 시도해 주세요.'); return false; }
  };

  const run = (action: ItemAction, x: DayItem) => {
    close();
    const { habits, personalRoutines } = useHabitStore.getState();
    const { faithRoutines, logs } = useRoutineStore.getState();
    switch (action) {
      case 'check': mark(x, x.state === 'none' ? 'done' : 'none'); return;
      case 'alt': mark(x, 'alt'); return;
      case 'rest': mark(x, 'rest'); return;
      case 'edit': navigate(EDIT_PATH[x.source] + x.id); return;
      case 'notes': navigate('/faith-notes'); return;
      case 'bundle-timer': navigate(`/routine-timer/${x.id}`, { state: { date } }); return;
      case 'timer':
      case 'two': {
        const target = x.source === 'habit' ? habits.find(h => h.id === x.id) : faithRoutines.find(r => r.id === x.id);
        if (target) setRunner({ mode: action === 'two' ? 'two' : 'focus', target, item: x });
        return;
      }
      case 'memo': {
        const routine = faithRoutines.find(r => r.id === x.id);
        const base = logs.find(l => l.routineId === x.id && l.date === date);
        // 이미 남긴 기록이 있으면 제목이 바뀌었어도 그 종류로 연다 (다른 종류로 덮어쓰지 않게)
        const kind = parseFaithMemo(base?.memo)?.type ?? (routine && inferFaithKind(routine.title));
        if (routine && kind) setMemo({ routine, kind, date, base });
        return;
      }
      case 'archive':
        // 오늘 기록이 있는 채로 보관하면 오늘 달성률에서 그 기록이 빠진다
        if (x.state !== 'none') toast.info('오늘 체크한 기록이 있어요. 체크를 푼 뒤 보관해 주세요');
        else setAsking({ kind: 'archive', item: x });
        return;
      case 'delete': {
        const bundle = personalRoutines.find(r => r.id === x.id);
        const todo = useTodoStore.getState().todos.find(t => t.id === x.id);
        if (x.source === 'bundle' && bundle) setAsking({ kind: 'bundle', bundle });
        if (x.source === 'todo' && todo) setAsking({ kind: 'todo', todo });
        return;
      }
      case 'tomorrow':
        if (attempt(() => day.moveToTomorrow(x))) toast.success('내일로 넘겼어요');
    }
  };

  const confirm = () => {
    if (!asking) return;
    const ok = attempt(() => {
      if (asking.kind === 'bundle') useHabitStore.getState().removePersonalRoutine(asking.bundle.id, asking.bundle);
      else if (asking.kind === 'todo') useTodoStore.getState().removeTodo(asking.todo.id, asking.todo);
      else if (asking.item.source === 'habit') useHabitStore.getState().removeHabit(asking.item.id);
      else useRoutineStore.getState().removeRoutine(asking.item.id);
    });
    if (ok && asking.kind === 'archive') toast.success('보관했어요. 마이에서 다시 꺼낼 수 있어요');
    setAsking(null);
  };
  const ask = !asking ? { title: '' }
    : asking.kind === 'archive' ? { title: `‘${asking.item.title}’을 보관할까요?`, message: '오늘부터 목록에서 숨기고 지난 기록은 그대로 남아요. 마이에서 다시 꺼낼 수 있어요.', confirmLabel: '보관' }
    : asking.kind === 'bundle' ? { title: `‘${asking.bundle.title}’ 묶음을 삭제할까요?`, message: '묶음만 없어져요. 안의 습관과 지난 기록은 그대로 남아요.', confirmLabel: '묶음 삭제' }
    : { title: '할 일을 삭제할까요?', message: `‘${asking.todo.title}’이 목록에서 사라져요.`, confirmLabel: '삭제' };

  const Memo = memo?.kind === 'bible' ? BibleInput : PrayerMemo;
  return <>
    <ItemDialog item={item} parent={parent} isOpen={!!opened?.open} date={date} pending={!!item && pendingKeys.includes(item.key)}
      onClose={close} onAction={run}
      onMove={(x, to) => { close(); if (attempt(() => day.moveTo([x.key], to))) { toast.success(`${PERIOD_LABEL[to]}으로 옮겼어요`); onMoved(to); } }}
      onToggleStep={step => mark(step, step.state === 'none' ? 'done' : 'none')}
      onOpenStep={step => setOpened({ key: step.key, open: true, parentKey: item?.key })}
      onBack={() => { if (parent) setOpened({ key: parent.key, open: true }); }} />

    {runner && (runner.mode === 'two'
      ? <TwoMinuteMode target={runner.target} onClose={() => setRunner(null)} onDone={() => mark(runner.item, 'done')} />
      : <FocusMode target={runner.target} onClose={() => setRunner(null)} onDone={() => mark(runner.item, 'done')} />)}

    {memo && <Memo key={`${memo.routine.id}:${memo.date}`} isOpen onClose={() => setMemo(null)}
      draftKey={`faith:${memo.routine.id}:${memo.date}:${memo.kind}`} initialMemo={memo.base?.memo} baseLog={memo.base}
      onSave={(text, base) => { useRoutineStore.getState().updateLogMemo(memo.routine.id, memo.date, text, base); toast.success('기록했어요'); }} />}

    <ConfirmModal isOpen={!!asking} {...ask} danger={asking?.kind !== 'archive'} onConfirm={confirm} onCancel={() => setAsking(null)} />
  </>;
}
