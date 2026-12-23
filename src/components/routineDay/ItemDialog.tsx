import { useId, type ReactNode } from 'react';
import { format } from 'date-fns';
import {
  Archive, ArrowRight, Check, ChevronLeft, ListOrdered, Moon, NotebookPen, Pencil, Repeat2, Timer, Trash2, Undo2, X, Zap,
} from '../../icons';
import OverlayDialog from '../ui/OverlayDialog';
import { useHabitStore } from '../../store/habitStore';
import { useRoutineStore } from '../../store/routineStore';
import { useGoalStore } from '../../store/goalStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useRoutineDayLocal } from '../../lib/routineDay/localSeam';
import type { DayItem } from '../../lib/routineDay/dayItems';
import { PERIODS, PERIOD_LABEL, type Period } from '../../lib/routineDay/periods';
import { getWeekDays } from '../../utils/date';
import { isItemDue } from '../../utils/scheduleHistory';
import { faithMemoSummary, inferFaithKind, parseFaithMemo } from '../../utils/faithMemo';
import './itemDialog.css';

export type ItemAction =
  | 'check' | 'alt' | 'rest' | 'timer' | 'two' | 'bundle-timer' | 'memo' | 'notes' | 'edit' | 'archive' | 'delete' | 'tomorrow';

interface Props {
  item: DayItem | undefined;
  isOpen: boolean;
  /** 루틴 묶음에서 들어온 습관이면 그 묶음 */
  parent?: DayItem;
  date: string;
  /** 서버가 삭제를 확인하는 중 */
  pending: boolean;
  onClose: () => void;
  onAction: (action: ItemAction, item: DayItem) => void;
  onMove: (item: DayItem, to: Period) => void;
  onToggleStep: (step: DayItem) => void;
  onOpenStep: (step: DayItem) => void;
  onBack: () => void;
}

const KIND = { habit: '개인 습관', bundle: '루틴 묶음', faith: '신앙 루틴', todo: '오늘 할 일' } as const;

function Act({ icon, children, tone, disabled, onClick }: { icon: ReactNode; children: ReactNode; tone?: 'main' | 'alt' | 'rest'; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className={`rdi-act${tone ? ` is-${tone}` : ''}`} disabled={disabled} onClick={onClick}>{icon}<span>{children}</span></button>;
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return <><h3 className="rdi-gl">{label}</h3><div className="rdi-acts">{children}</div></>;
}

/** 이번 주 7일 중 예정된 날과 실천한 날. 완료·대체·쉼은 모두 실천으로 센다(통계와 같은 기준). */
function useWeek(item: DayItem, date: string) {
  const { habits, habitLogs } = useHabitStore();
  const { faithRoutines, logs } = useRoutineStore();
  const faithAlt = useRoutineDayLocal(s => s.data.faithAlt);
  const weekStartDay = useSettingsStore(s => s.weekStartDay);
  const source = item.source === 'habit' ? habits.find(h => h.id === item.id) : faithRoutines.find(r => r.id === item.id);
  return getWeekDays(new Date(`${date}T12:00:00`), weekStartDay as 0 | 1).map(d => {
    const day = format(d, 'yyyy-MM-dd');
    const log = item.source === 'habit'
      ? habitLogs.find(l => l.habitId === item.id && l.date === day)
      : logs.find(l => l.routineId === item.id && l.date === day);
    const done = !!log && (log.completed || !!log.skipped || ('substitute' in log && !!log.substitute));
    return { day, due: !!source && isItemDue(source, day), done: done || (item.source === 'faith' && !!faithAlt[day]?.includes(item.id)) };
  });
}

function Week({ item, date }: { item: DayItem; date: string }) {
  const week = useWeek(item, date).map(d => ({ ...d, done: d.due && d.done }));
  const due = week.filter(d => d.due).length, done = week.filter(d => d.done).length;
  return (
    <div className="rdi-week" role="img" aria-label={`이번 주 ${due}일 중 ${done}일 실천`}>
      <p><span>이번 주</span><b>{done}/{due}일</b></p>
      <div>{week.map(d => <i key={d.day} className={`${d.done ? 'is-done' : ''}${d.due ? '' : ' is-off'}${d.day === date ? ' is-today' : ''}`} />)}</div>
    </div>
  );
}

const STATE_LABEL = { none: '', done: '완료', alt: '대체', rest: '쉼' } as const;

function Steps({ item, onToggle, onOpen }: { item: DayItem; onToggle: (s: DayItem) => void; onOpen: (s: DayItem) => void }) {
  return (
    <ul className="rdi-steps">
      {item.steps?.map(step => (
        <li key={step.key} className={`is-${step.state}`}>
          <button type="button" className="rdi-sn" onClick={() => onOpen(step)} aria-label={`${step.title} 자세히`}>
            <span>{step.title}</span>{step.state !== 'none' && <small>{STATE_LABEL[step.state]}</small>}
          </button>
          <button type="button" className="rdi-sc" aria-pressed={step.state !== 'none'} onClick={() => onToggle(step)}
            aria-label={`${step.title} ${step.state === 'none' ? '체크' : '체크 풀기'}`}><i><Check size={15} strokeWidth={3} /></i></button>
        </li>
      ))}
    </ul>
  );
}

function Body({ item, titleId, parent, date, pending, onClose, onAction, onMove, onToggleStep, onOpenStep, onBack }: Omit<Props, 'item' | 'isOpen'> & { item: DayItem; titleId: string }) {
  const { habits, personalRoutines } = useHabitStore();
  const { faithRoutines, logs } = useRoutineStore();
  const goals = useGoalStore(s => s.monthlyGoals);
  const habit = item.source === 'habit' ? habits.find(h => h.id === item.id) : undefined;
  const faith = item.source === 'faith' ? faithRoutines.find(r => r.id === item.id) : undefined;
  const bundle = item.source === 'bundle' ? personalRoutines.find(r => r.id === item.id) : undefined;
  const practice = habit ?? faith;
  const goal = practice?.goalId ? goals.find(g => g.id === practice.goalId) : undefined;
  const when = (practice ?? bundle)?.when;
  const memo = faith ? parseFaithMemo(logs.find(l => l.routineId === faith.id && l.date === date)?.memo) : null;
  const memoKind = faith ? memo?.type ?? inferFaithKind(faith.title) : null;
  const fresh = item.state === 'none';
  const act = (action: ItemAction) => () => onAction(action, item);
  const icon = { size: 17, strokeWidth: 2 };

  return (
    <div className="rdi">
      <header className="rdi-head">
        {parent && <button type="button" className="rdi-back" onClick={onBack} aria-label={`${parent.title} 묶음으로 돌아가기`}><ChevronLeft size={16} />{parent.title}</button>}
        <h2 id={titleId}>{item.title}</h2>
        <p>{[PERIOD_LABEL[item.period], KIND[item.source], when].filter(Boolean).join(' · ')}</p>
        <button type="button" className="icon-button rdi-x" aria-label="닫기" onClick={onClose}><X size={20} /></button>
      </header>

      {pending ? <p role="status" className="rdi-note">삭제를 확인하는 중이에요. 확인이 끝나면 목록에서 사라져요.</p> : <>
        {item.source === 'bundle' && <Steps item={item} onToggle={onToggleStep} onOpen={onOpenStep} />}
        {practice && <Week item={item} date={date} />}
        {goal && <p className="rdi-goal"><span>목표</span><b><i style={{ background: goal.color ?? 'var(--color-accent)' }} />{goal.title}</b></p>}
        {memo && <p className="rdi-memo">{faithMemoSummary(memo)}</p>}
        {item.altText && fresh && <p className="rdi-note">힘든 날엔 ‘{item.altText}’로 대신해도 괜찮아요.</p>}

        <Group label="체크하기">
          <Act tone="main" icon={fresh ? <Check {...icon} strokeWidth={2.4} /> : <Undo2 {...icon} />} onClick={act('check')}>{fresh ? '완료' : '체크 풀기'}</Act>
          {item.kind === 'routine' && <>
            <Act tone={item.state === 'alt' ? 'alt' : undefined} disabled={item.state === 'alt' || (!fresh && !!bundle)} icon={<Repeat2 {...icon} />} onClick={act('alt')}>대체로 하기</Act>
            <Act tone={item.state === 'rest' ? 'rest' : undefined} disabled={item.state === 'rest' || (!fresh && !!bundle)} icon={<Moon {...icon} />} onClick={act('rest')}>오늘 쉬기</Act>
          </>}
        </Group>

        {fresh && practice && (
          <Group label="시작하기">
            <Act icon={<Timer {...icon} />} onClick={act('timer')}>타이머</Act>
            <Act icon={<Zap {...icon} />} onClick={act('two')}>2분만</Act>
          </Group>
        )}
        {fresh && bundle?.timerEnabled && (
          <Group label="시작하기"><Act icon={<ListOrdered {...icon} />} onClick={act('bundle-timer')}>순서대로</Act></Group>
        )}

        {item.source === 'todo' && <>
          <h3 className="rdi-gl">다른 시간대로 옮기기</h3>
          <div className="rdi-move">
            {PERIODS.map(p => (
              <button key={p} type="button" disabled={p === item.period} aria-label={p === item.period ? `${PERIOD_LABEL[p]}, 지금 자리` : `${PERIOD_LABEL[p]}으로 옮기기`} onClick={() => onMove(item, p)}>{PERIOD_LABEL[p]}</button>
            ))}
          </div>
        </>}

        <Group label={memoKind ? '기록·관리' : '관리'}>
          {memoKind && <Act icon={<NotebookPen {...icon} />} onClick={act('memo')}>{memoKind === 'bible' ? '말씀 기록' : '기도 메모'}</Act>}
          {item.source === 'todo' && fresh && <Act icon={<ArrowRight {...icon} />} onClick={act('tomorrow')}>내일로</Act>}
          <Act icon={<Pencil {...icon} />} onClick={act('edit')}>수정</Act>
          {practice && !parent && <Act icon={<Archive {...icon} />} onClick={act('archive')}>보관</Act>}
          {(bundle || item.source === 'todo') && <Act icon={<Trash2 {...icon} />} onClick={act('delete')}>{bundle ? '묶음 삭제' : '삭제'}</Act>}
        </Group>
        {memoKind && <button type="button" className="rdi-link" onClick={act('notes')}>지난 말씀·기도 기록 보기 ›</button>}
      </>}
    </div>
  );
}

/** 항목 이름을 누르면 뜨는 가운데 팝업: 체크·대체·쉼, 타이머, 기록, 수정, 보관을 한곳에서 한다. */
export default function ItemDialog({ item, isOpen, onClose, ...rest }: Props) {
  const titleId = useId();
  return (
    <OverlayDialog isOpen={isOpen && !!item} onClose={onClose} labelledBy={titleId} className="rdi-dialog">
      {item && <Body key={item.key} item={item} titleId={titleId} onClose={onClose} {...rest} />}
    </OverlayDialog>
  );
}
