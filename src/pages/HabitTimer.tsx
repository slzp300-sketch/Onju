import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useUIStore } from '../store/uiStore';
import LoadingSpinner from '../components/ui/LoadingSpinner';
import { useHabitStore } from '../store/habitStore';
import FocusMode from '../components/routines/FocusMode';
import TwoMinuteMode from '../components/routines/TwoMinuteMode';
import { toast } from '../store/toastStore';
import { routineHomePath } from '../lib/chatHomeFlag';

/**
 * 위젯 딥링크용 습관 타이머 호스트 페이지.
 * /habit-timer/:id?mode=focus|twomin — 집중 타이머 또는 2분 트리거 모드를 전체화면으로 띄운다.
 */
export default function HabitTimer() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const habit = useHabitStore((s) => s.habits.find((h) => h.id === id && !h.archivedAt));
  const dataHydrated = useUIStore(s => s.dataHydrated);

  if (!habit) {
    return dataHydrated ? <Navigate to={routineHomePath()} replace /> : <LoadingSpinner />;
  }

  const close = () => navigate(routineHomePath(), { replace: true });
  const done = () => {
    const { isHabitCompleted, toggleHabitLog } = useHabitStore.getState();
    try { if (!isHabitCompleted(habit.id)) toggleHabitLog(habit.id); return true; }
    catch (error) { toast.error(error instanceof Error ? error.message : '저장하지 못했어요.'); return false; }
  };
  return params.get('mode') === 'twomin'
    ? <TwoMinuteMode target={habit} onClose={close} onDone={done} />
    : <FocusMode target={habit} onClose={close} onDone={done} />;
}
