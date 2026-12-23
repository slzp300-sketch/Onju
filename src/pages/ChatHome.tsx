import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowUp, BookOpen, ChartLine, Check, ChevronRight, NotebookPen, SquarePen, Target } from '../icons';
import Pebble from '../components/pebble/Pebble';
import ReviewRecoveryBanner from '../components/review/ReviewRecoveryBanner';
import { useAuthStore } from '../store/authStore';
import { useHabitStore } from '../store/habitStore';
import { useRoutineStore } from '../store/routineStore';
import { useSettingsStore } from '../store/settingsStore';
import { useOnjuChat } from '../hooks/useOnjuChat';
import { useRoutineDay } from '../hooks/useRoutineDay';
import { greeting, remainingItems, remainingLine, weekRecap } from '../lib/assistant/dayRecords';
import { QUICK_ASKS } from '../lib/assistant/recordsAssistant';
import type { AssistantContext, ChatMessage } from '../lib/assistant/types';
import { routineHomePath } from '../lib/chatHomeFlag';
import type { DayItem } from '../lib/routineDay/dayItems';
import { PERIOD_LABEL, type Period } from '../lib/routineDay/periods';

const SHORTCUTS = [
  { label: '목표', to: '/goals', icon: Target },
  { label: '하루 일기', to: '/diary', icon: NotebookPen },
  { label: '주간 리뷰', to: '/review', icon: ChartLine },
  { label: '말씀·기도', to: '/faith-notes', icon: BookOpen },
];

const pane = 'rounded-2xl bg-surface shadow-emphasize';

/** 대화를 시작하기 전 첫 화면: 돌멩이, 인사, 오늘 남은 일, 바로가기 */
function Welcome({ hour, items, current }: { hour: number; items: DayItem[]; current: Period }) {
  const navigate = useNavigate();
  const [petted, setPetted] = useState(0);
  const [smiling, setSmiling] = useState(false);
  const next = remainingItems(items, current)[0];

  useEffect(() => {
    if (!petted) return;
    const timer = setTimeout(() => setSmiling(false), 1600);
    return () => clearTimeout(timer);
  }, [petted]);

  return (
    <div className="px-5 pt-9 text-center">
      <button type="button" aria-label="온주 돌멩이 쓰다듬기" className="mx-auto block w-[120px]"
        onClick={() => { setSmiling(true); setPetted(n => n + 1); }}>
        <span key={petted} className={`block origin-bottom ${petted ? 'pebble-squish' : ''}`}>
          <Pebble live face={smiling ? 'happy' : 'calm'} className="block h-auto w-full" />
        </span>
      </button>
      <h1 className="mt-[18px] text-[26px] font-extrabold leading-tight tracking-[-0.6px] text-label" aria-live="polite">
        {smiling ? '반가워요. 오늘도 같이 가요' : greeting(hour)}
      </h1>
      <p className="mt-1.5 text-[15px] text-label-alt">{remainingLine(items)}</p>

      <div className="mt-[22px] flex flex-col gap-2 text-left">
        <button type="button" onClick={() => navigate('/todos/new')}
          className={`${pane} flex min-h-[52px] items-center justify-between px-4 text-body1 font-bold text-label active:scale-[0.98]`}>
          오늘 할 일 추가하기<ChevronRight size={18} aria-hidden className="shrink-0 text-label-assistive" />
        </button>
        <button type="button" onClick={() => navigate(routineHomePath())}
          className={`${pane} flex min-h-[52px] items-center justify-between gap-2 px-4 py-2.5 text-body1 font-bold text-label active:scale-[0.98]`}>
          <span className="min-w-0 text-left">
            {PERIOD_LABEL[current]} 루틴 보기
            {next && <span className="block truncate text-[13.5px] font-medium text-label-alt">다음 · {next.title}</span>}
          </span>
          <ChevronRight size={18} aria-hidden className="shrink-0 text-label-assistive" />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        {SHORTCUTS.map(({ label, to, icon: Icon }) => (
          <button key={to} type="button" onClick={() => navigate(to)}
            className="flex flex-col items-center gap-1.5 rounded-2xl bg-fill pb-2.5 pt-3 text-[12.5px] font-semibold text-label active:scale-[0.94]">
            <Icon size={22} strokeWidth={1.9} aria-hidden />{label}
          </button>
        ))}
      </div>
    </div>
  );
}

const STATE_STYLE: Record<DayItem['state'], { box: string; note: string }> = {
  none: { box: 'border-2 border-[#CFCBC3]', note: '' },
  done: { box: 'bg-[#3A9A4D]', note: '완료' },
  alt: { box: 'bg-[#E3B400]', note: '대체' },
  rest: { box: 'bg-[#D9483B]', note: '쉼' },
};

/** 답 아래의 오늘 항목. 여기서 바로 체크할 수 있고, 루틴 화면과 같은 기록이다. */
function ItemList({ items, onToggle }: { items: DayItem[]; onToggle: (item: DayItem) => void }) {
  return (
    <ul className={`${pane} mt-2 px-1.5 py-1`}>
      {items.map(item => {
        const checked = item.state !== 'none';
        const style = STATE_STYLE[item.state];
        return (
          <li key={item.key}>
            <button type="button" onClick={() => onToggle(item)} aria-pressed={checked}
              aria-label={`${item.title} ${checked ? '체크 풀기' : '체크'}`}
              className="flex min-h-[52px] w-full items-center gap-3 px-2 text-left">
              <span className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center text-white ${item.kind === 'todo' ? 'rounded-full' : 'rounded-[8px]'} ${style.box}`}>
                {checked && <Check size={16} strokeWidth={3} aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-[15.5px] font-semibold ${checked ? 'text-label-alt' : 'text-label'}`}>{item.title}</span>
                <span className="block text-[13px] text-label-alt">
                  {PERIOD_LABEL[item.period]} {item.kind === 'todo' ? '할 일' : '루틴'}{style.note && ` · ${style.note}`}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** 글자가 차례로 나타난다. 아직 안 나온 글자도 자리는 차지해 화면이 밀리지 않고, 읽어 주는 기능은 전체를 읽는다. */
function TypedText({ text, animate }: { text: string; animate: boolean }) {
  const [shown, setShown] = useState(() => (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : text.length));
  useEffect(() => {
    if (shown >= text.length) return;
    const timer = setTimeout(() => setShown(n => n + 2), 22);
    return () => clearTimeout(timer);
  }, [shown, text.length]);
  return <>{text.slice(0, shown)}<span className="opacity-0">{text.slice(shown)}</span></>;
}

function OnjuReply({ message, latest, fresh, items, onToggle }: {
  message: Extract<ChatMessage, { role: 'assistant' }>;
  latest: boolean; fresh: boolean; items: DayItem[]; onToggle: (item: DayItem) => void;
}) {
  const navigate = useNavigate();
  const { link, itemKeys } = message;
  const listed = (itemKeys ?? []).flatMap(key => items.find(x => x.key === key) ?? []);
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="max-w-[92%]">
      <p className="mb-1 flex items-center gap-1.5 text-[13px] font-extrabold text-label-alt">
        <Pebble live={latest} className="h-auto w-6" />온주
      </p>
      <p className="w-fit whitespace-pre-wrap rounded-[14px] rounded-tl-[4px] bg-fill px-3.5 py-2.5 text-[15.5px] leading-relaxed text-label">
        <TypedText text={message.text} animate={fresh} />
      </p>
      {listed.length > 0 && <ItemList items={listed} onToggle={onToggle} />}
      {link && (
        <button type="button" onClick={() => navigate(link.to === '/routine' ? routineHomePath() : link.to)}
          className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-full bg-fill pl-4 pr-3 text-label1 font-bold text-label">
          {link.label}<ChevronRight size={16} aria-hidden className="text-label-assistive" />
        </button>
      )}
    </motion.div>
  );
}

export default function ChatHome() {
  const owner = useAuthStore(s => s.user?.id ?? '');
  const { now, date, current, items, toggle } = useRoutineDay();
  const { habits, habitLogs } = useHabitStore();
  const { faithRoutines, logs } = useRoutineStore();
  const weekStartDay = useSettingsStore(s => s.weekStartDay);
  const ctx = useMemo<AssistantContext>(() => ({
    date, current, items, week: weekRecap({ date, weekStartDay, habits, habitLogs, faithRoutines, routineLogs: logs }),
  }), [current, date, faithRoutines, habitLogs, habits, items, logs, weekStartDay]);
  const { messages, thinking, freshId, send, reset } = useOnjuChat(owner, ctx);
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const chatting = messages.length > 0;
  const lastId = messages.at(-1)?.id;

  useEffect(() => {
    if (!chatting) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    endRef.current?.scrollIntoView({ block: 'end', behavior: reduce ? 'auto' : 'smooth' });
  }, [chatting, lastId, thinking]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || thinking) return;
    void send(draft);
    setDraft('');
  };

  return (
    // 높이를 고정하지 않는다 — 위에 저장 상태 안내 등이 붙어도 입력창이 하단 메뉴 바로 위에 붙어 있게 한다
    <div className="flex flex-col" style={{ minHeight: 'calc(100dvh - 5.5rem - var(--app-safe-bottom) - var(--app-safe-top))' }}>
      {chatting && (
        <header className="sticky top-0 z-10 flex shrink-0 items-center justify-end bg-surface-alt px-2 pt-1">
          <h1 className="sr-only">온주와의 대화</h1>
          <button type="button" onClick={reset} disabled={thinking}
            className="flex min-h-11 items-center gap-1.5 px-3 text-label1 font-semibold text-label-alt disabled:opacity-50">
            <SquarePen size={18} aria-hidden />새 대화
          </button>
        </header>
      )}
      <div className="empty:hidden pt-3"><ReviewRecoveryBanner /></div>

      <div className="flex-1 pb-4">
        {!chatting && <Welcome hour={now.getHours()} items={items} current={current} />}
        <div role="log" aria-live="polite" aria-label="온주와의 대화" className={chatting ? 'flex flex-col gap-3 px-[18px] pt-1' : undefined}>
          {messages.map(m => m.role === 'user' ? (
            <motion.p key={m.id} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.2 }}
              className="max-w-[80%] origin-bottom-right self-end whitespace-pre-wrap break-words rounded-[14px] rounded-br-[4px] bg-primary px-3.5 py-2.5 text-[15px] text-surface-alt">
              {m.text}
            </motion.p>
          ) : (
            <OnjuReply key={m.id} message={m} latest={m.id === lastId} fresh={m.id === freshId}
              items={m.date === date ? items : []} onToggle={toggle} />
          ))}
          {thinking && (
            <p className="flex items-center gap-2.5 text-[14.5px] text-label-alt">
              <Pebble face="closed" className="h-auto w-11" />기록 보는 중…
            </p>
          )}
        </div>
        <div ref={endRef} className="scroll-mb-[calc(13rem+var(--app-safe-bottom))]" />
      </div>

      <div className="sticky z-10 shrink-0 bg-surface-alt pb-2 pt-1" style={{ bottom: 'max(calc(5.5rem + var(--app-safe-bottom)), var(--keyboard-inset, 0px))' }}>
        <div className="flex gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
          {QUICK_ASKS.map(ask => (
            <button key={ask} type="button" disabled={thinking} onClick={() => void send(ask)}
              className="min-h-10 shrink-0 rounded-full bg-fill px-3.5 text-[13.5px] font-semibold text-label active:scale-[0.94] disabled:opacity-50">
              {ask}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="mx-4 flex h-[52px] items-center gap-2 rounded-[22px] bg-fill pl-4 pr-1.5 shadow-emphasize">
          <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="온주에게 말하기…" aria-label="온주에게 말하기"
            enterKeyHint="send" maxLength={500}
            className="min-h-10 min-w-0 flex-1 bg-transparent text-body1 text-label outline-none placeholder:text-label-assistive" />
          <button type="submit" disabled={!draft.trim() || thinking} aria-label="보내기"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-surface-alt disabled:opacity-40">
            <ArrowUp size={20} strokeWidth={2.4} />
          </button>
        </form>
      </div>
    </div>
  );
}
