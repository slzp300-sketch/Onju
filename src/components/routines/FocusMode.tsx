import { useEffect, useRef, useState } from 'react';
import { useElapsedTimer } from '../../hooks/useElapsedTimer';
import { toast } from '../../store/toastStore';
import type { DailyRoutine, Habit } from '../../types';
import { fmtDuration } from '../../utils/duration';
import TimerScreen from './TimerScreen';

interface FocusModeProps {
  target: Habit | DailyRoutine;
  onClose: () => void;
  /** 완료를 기록한다. 저장하지 못했으면 false를 돌려주고, 그러면 화면을 닫지 않아 다시 누를 수 있다. */
  onDone: () => boolean;
}

/** 한 가지만 하는 집중 타이머. 정한 시간이 있으면 줄어들고, 없으면 지난 시간을 센다. */
export default function FocusMode({ target, onClose, onDone }: FocusModeProps) {
  const total = target.durationSeconds ?? ('durationMinutes' in target ? (target.durationMinutes ?? 0) * 60 : 0);
  const [running, setRunning] = useState(true);
  const finished = useRef(false);
  const finish = (seconds: number) => {
    if (finished.current) return;
    if (!onDone()) return;
    finished.current = true;
    toast.success(seconds >= 60 ? `${fmtDuration(seconds)} 집중했어요` : '완료했어요');
    onClose();
  };
  const timer = useElapsedTimer(total, running, finish);

  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <TimerScreen kicker="집중 모드" title={target.title} note={total ? `${fmtDuration(total)} 동안 이것만 해요` : '끝나면 완료를 눌러 주세요'}
      seconds={total ? total - timer.elapsed : timer.elapsed} progress={total ? timer.elapsed / total : 0} timeLabel={total ? '남은 시간' : '지난 시간'}
      onClose={onClose} closeLabel="집중 모드 닫기">
      <div className="tmr-btns">
        <button type="button" onClick={() => setRunning(v => !v)}>{running ? '일시정지' : '다시 시작'}</button>
        <button type="button" className="is-main" onClick={() => finish(timer.stop())}>완료</button>
      </div>
      <button type="button" className="tmr-later" onClick={onClose}>나중에 할게요</button>
    </TimerScreen>
  );
}
