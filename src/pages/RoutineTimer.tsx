import { useState, useRef } from 'react';
import { useElapsedTimer } from '../hooks/useElapsedTimer';
import { useUIStore } from '../store/uiStore';
import LoadingSpinner from '../components/ui/LoadingSpinner';
import EmptyState from '../components/ui/EmptyState';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useHabitStore } from '../store/habitStore';
import type { Habit, PersonalRoutine } from '../types';
import TimerScreen from '../components/routines/TimerScreen';
import { fmtDuration } from '../utils/duration';
import { toast } from '../store/toastStore';
import { isHabitDue } from '../utils/scheduledItems';
import { today, yesterday } from '../utils/date';
import { routineHomePath } from '../lib/chatHomeFlag';

const DEFAULT_SECS = 60;

type Status = 'running' | 'paused' | 'done';

export default function RoutineTimer() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { personalRoutines, habits } = useHabitStore();
  // 하루가 바뀌는 시각을 늦춘 사용자는 자정 뒤에도 전날 루틴을 하므로, 루틴 화면이 넘긴 날짜에 기록한다.
  // 타이머 도중 자정이 지나도 시작한 날에 남도록 처음 값을 붙잡아 둔다.
  const { state } = useLocation();
  const [date] = useState(() => [today(), yesterday()].find(d => d === state?.date) ?? today());

  const routine = personalRoutines.find(r => r.id === id);
  const routineHabits = (routine?.habitIds ?? [])
    .map(hId => habits.find(h => h.id === hId))
    .filter((habit): habit is Habit => !!habit && isHabitDue(habit, date));

  const dataHydrated = useUIStore(s => s.dataHydrated);
  if (!routine || routineHabits.length === 0) {
    if (!dataHydrated) return <LoadingSpinner />;
    return <EmptyState title="실행할 습관이 없어요" description="오늘 예정된 습관이 없거나 루틴이 삭제되었어요. 홈에서 다시 확인해주세요."
      action={<button className="min-h-11 px-4 text-primary font-bold" onClick={() => navigate(routineHomePath(), { replace: true })}>홈으로</button>} />;
  }
  return <RoutineSession key={`${routine.id}:${routineHabits.map(h => h.id).join(',')}`} routine={routine} routineHabits={routineHabits} date={date} />;
}

function RoutineSession({ routine, routineHabits, date }: { routine: PersonalRoutine; routineHabits: Habit[]; date: string }) {
  const navigate = useNavigate();
  const { toggleHabitLog, isHabitCompleted } = useHabitStore();
  const getDuration = (habitId: string) => Math.max(1, routine.habitDurations?.[habitId] ?? DEFAULT_SECS);
  const [idx, setIdx] = useState(0);
  const [status, setStatus] = useState<Status>('running');
  const [elapsed, setElapsed] = useState<Record<string, number | null>>({});
  const advancedStep = useRef(-1);
  const advance = (skipped: boolean, seconds: number) => {
    if (advancedStep.current === idx || status === 'done') return;
    const currentHabit = routineHabits[idx];
    if (!skipped && !isHabitCompleted(currentHabit.id, date)) {
      try { toggleHabitLog(currentHabit.id, date); }
      catch (error) { toast.error(error instanceof Error ? error.message : '저장하지 못했어요. 완료를 다시 눌러 주세요.'); return; }
    }
    advancedStep.current = idx;
    const result = { ...elapsed, [currentHabit.id]: skipped ? null : seconds };
    setElapsed(result);
    if (idx >= routineHabits.length - 1) {
      setStatus('done');
    } else {
      setIdx(idx + 1);
      setStatus('running');
    }
  };
  const timer = useElapsedTimer(getDuration(routineHabits[idx].id), status === 'running', seconds => advance(false, seconds), idx);
  const timeLeft = Math.max(0, getDuration(routineHabits[idx].id) - timer.elapsed);
  const current = routineHabits[idx];
  const next = routineHabits[idx + 1];
  const leave = () => navigate(routineHomePath(), { replace: true });
  const steps = (
    <ol className="tmr-steps">
      {routineHabits.map((h, i) => {
        const seconds = elapsed[h.id];
        const past = status === 'done' || i < idx;
        const mark = !past ? i + 1 : seconds === null ? '–' : '✓';
        return (
          <li key={h.id} className={!past && i === idx ? 'is-now' : past && seconds !== null ? 'is-done' : ''}>
            <i aria-hidden="true">{mark}</i><span>{h.title}</span>
            <small>{past ? seconds === null ? '건너뜀' : fmtDuration(seconds ?? 0) : fmtDuration(getDuration(h.id))}</small>
          </li>
        );
      })}
    </ol>
  );

  if (status === 'done') {
    const results = Object.values(elapsed);
    const total = results.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    const done = results.filter(value => value !== null).length;
    return (
      <TimerScreen kicker="루틴을 마쳤어요" title={routine.title} note={`${fmtDuration(total)} · ${done}개 완료`} onClose={leave} closeLabel="타이머 닫기">
        {steps}
        <div className="tmr-btns mt-7"><button type="button" className="is-main" onClick={leave}>루틴으로 돌아가기</button></div>
      </TimerScreen>
    );
  }

  const planned = getDuration(current.id);
  return (
    <TimerScreen kicker={routine.title} title={current.title} note={next ? `다음: ${next.title}` : '마지막 습관이에요'}
      seconds={timeLeft} progress={(planned - timeLeft) / planned} timeLabel={status === 'paused' ? '잠시 멈춤' : '남은 시간'} onClose={leave} closeLabel="타이머 닫기">
      <div className="tmr-btns">
        <button type="button" onClick={() => advance(true, timer.stop())} aria-label="현재 습관 건너뛰기">건너뛰기</button>
        <button type="button" className="is-main" onClick={() => advance(false, timer.stop())} aria-label="현재 습관 완료">완료</button>
      </div>
      <button type="button" className="tmr-later" onClick={() => setStatus(s => s === 'running' ? 'paused' : 'running')}>{status === 'running' ? '일시정지' : '다시 시작'}</button>
      {steps}
    </TimerScreen>
  );
}
