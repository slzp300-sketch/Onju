import { useId, useState } from 'react';
import { useElapsedTimer } from '../../hooks/useElapsedTimer';
import type { DailyRoutine, Habit } from '../../types';
import OverlayDialog from '../ui/OverlayDialog';
import Button from '../ui/Button';
import FocusMode from './FocusMode';
import { clock } from '../../utils/duration';

interface TwoMinuteModeProps {
  target: Habit | DailyRoutine;
  onClose: () => void;
  /** 완료를 기록한다. 저장하지 못했으면 false. */
  onDone: () => boolean;
}

const TOTAL = 120;

/** 2분만 해 보기. 2분이 지나면 여기까지 완료하거나 타이머로 이어서 한다. */
export default function TwoMinuteMode({ target, onClose, onDone }: TwoMinuteModeProps) {
  const [phase, setPhase] = useState<'ready' | 'running' | 'over' | 'focus'>('ready');
  const titleId = useId();
  const timer = useElapsedTimer(TOTAL, phase === 'running', () => setPhase('over'));
  if (phase === 'focus') return <FocusMode target={target} onClose={onClose} onDone={onDone} />;
  const over = phase === 'over';
  return (
    <OverlayDialog isOpen onClose={onClose} labelledBy={titleId} closeOnScrim={phase === 'ready'} className="two">
      <h2 id={titleId}>{over ? '2분 했어요!' : '2분만 해 볼까요?'}</h2>
      <p>{over ? '여기까지만 해도 충분해요.' : '시작이 제일 어려워요. 딱 2분만 해요.'}</p>
      <dl>
        {target.twoMinuteHabit && <><dt>시작 신호</dt><dd>{target.twoMinuteHabit}</dd><dt>그다음</dt></>}
        <dd>{target.title}</dd>
      </dl>
      <p className="two-time" role="timer" aria-label={`남은 시간 ${clock(TOTAL - timer.elapsed)}`}>{clock(TOTAL - timer.elapsed)}</p>
      <div className="two-btns">
        {phase === 'ready' ? <>
          <Button variant="assistive" className="flex-1" onClick={onClose}>닫기</Button>
          <Button className="flex-1" onClick={() => setPhase('running')}>2분 시작</Button>
        </> : <>
          <Button variant="assistive" className="flex-1" onClick={() => setPhase('focus')}>이어서 하기</Button>
          <Button className="flex-1" onClick={() => { if (onDone()) onClose(); }}>완료</Button>
        </>}
      </div>
    </OverlayDialog>
  );
}
