import { useState } from 'react';
import type { DayItem } from '../../lib/routineDay/dayItems';
import { PERIOD_LABEL, type Period } from '../../lib/routineDay/periods';

const CHECK = <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;

/** '아직 못 한 일 N개' 띠. 지나간 시간대에 남은 것만 모아 바로 체크하거나 지금 시간대로 옮긴다. 없으면 사라진다. */
export default function MissedBar({ items, current, onToggle, onOpen, onMove }: {
  items: DayItem[];
  current: Period;
  onToggle: (item: DayItem) => void;
  onOpen: (item: DayItem) => void;
  onMove: (items: DayItem[]) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  const to = PERIOD_LABEL[current];
  return (
    <div className="rd-miss-bar">
      <div className="rd-mh">
        <button type="button" className="rd-mt" aria-expanded={open} onClick={() => setOpen(v => !v)}>
          <b>아직 못 한 일 {items.length}개</b><span>{open ? '접기 ▴' : '보기 ▾'}</span>
        </button>
        <button type="button" className="rd-ma" onClick={() => onMove(items)}>모두 {to}으로</button>
      </div>
      {open && (
        <ul className="rd-ml" data-rd-scroll>
          {items.map(item => (
            <li key={item.key} className="rd-mr">
              <button type="button" className="rd-mn" onClick={() => onOpen(item)} aria-haspopup="dialog">{item.title}<small>{PERIOD_LABEL[item.period]} · {item.kind === 'routine' ? '루틴' : '할 일'}</small></button>
              <button type="button" className="rd-mv" onClick={() => onMove([item])}>{to}으로</button>
              <button type="button" className={`rd-mc${item.kind === 'todo' ? ' is-todo' : ''}`} onClick={() => onToggle(item)} aria-label={`${item.title} 체크`}>
                <span>{CHECK}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
