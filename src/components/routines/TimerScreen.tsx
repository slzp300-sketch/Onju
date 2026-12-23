import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from '../../icons';
import { clock } from '../../utils/duration';
import './timer.css';

const R = 96;
const LENGTH = 2 * Math.PI * R;

interface Props {
  kicker: string;
  title: string;
  note?: string;
  /** 시간 고리를 그리지 않으려면 비운다 (마친 화면) */
  seconds?: number;
  /** 지난 정도 0~1 */
  progress?: number;
  timeLabel?: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
}

/** 어두운 전체 화면 타이머의 공통 틀 (집중 타이머, 루틴 묶음 타이머) */
export default function TimerScreen({ kicker, title, note, seconds, progress = 0, timeLabel, onClose, closeLabel, children }: Props) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div ref={ref} className="tmr" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      <button type="button" className="tmr-x" onClick={onClose} aria-label={closeLabel}><X size={22} /></button>
      <div className="tmr-in">
        <p className="tmr-k">{kicker}</p>
        <h1 id={titleId}>{title}</h1>
        <p className="tmr-n">{note}</p>
        {seconds !== undefined && (
          <div className="tmr-ring" role="timer" aria-label={`${timeLabel} ${clock(seconds)}`}>
            <svg viewBox="0 0 220 220" aria-hidden="true">
              <circle cx="110" cy="110" r={R} />
              <circle cx="110" cy="110" r={R} className="is-left" strokeDasharray={LENGTH} strokeDashoffset={LENGTH * Math.min(1, Math.max(0, progress))} />
            </svg>
            <b aria-hidden="true">{clock(seconds)}</b><small aria-hidden="true">{timeLabel}</small>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
