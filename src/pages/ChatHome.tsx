import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowUp, Check, SquarePen } from '../icons';
import { useAuthStore } from '../store/authStore';
import { useOnjuChat } from '../hooks/useOnjuChat';
import type { ChatMessage } from '../lib/assistant/types';
import { routineHomePath } from '../lib/chatHomeFlag';

const LOGO = '/brand/onju-tree-logo.webp';

function formatTime(at: number): string {
  const d = new Date(at);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `오늘 ${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${m}`;
}

function AssistantName() {
  return (
    <div className="mb-1.5 flex items-center gap-1.5">
      <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border-[1.5px] border-line bg-primary-soft">
        <img src={LOGO} alt="" className="w-[22px] rounded-full mix-blend-multiply" />
      </span>
      <b className="text-label2 text-label-alt">온주</b>
    </div>
  );
}

type Message = Extract<ChatMessage, { role: 'assistant' }>;

function AssistantBubble({ message, busy, onConfirm, onUndo, onToggle }: {
  message: Message; busy: boolean;
  onConfirm: (accepted: boolean) => void; onUndo: () => void; onToggle: (itemId: string) => void;
}) {
  const navigate = useNavigate();
  const { brief, confirm, applied, link } = message;
  const doneCount = brief?.items.filter(i => i.done).length ?? 0;
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
      <AssistantName />
      <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-label-strong">{message.text}</p>

      {brief && (
        <div className="mt-2 rounded-2xl border-[1.5px] border-line bg-surface px-3 py-2.5">
          <div className="mb-1 flex justify-between text-caption1 font-bold text-label-alt">
            <span>{brief.title}</span><span className="text-primary tabular-nums">{doneCount}/{brief.items.length}</span>
          </div>
          <ul>
            {brief.items.map(item => (
              <li key={item.id}>
                <button type="button" onClick={() => onToggle(item.id)} aria-pressed={item.done}
                  className="flex min-h-10 w-full items-center gap-2 text-left text-label1 text-label-strong">
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.5px] ${item.done ? 'border-primary bg-primary text-surface-alt' : 'border-line'}`}>
                    {item.done && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className={item.done ? 'text-label-alt line-through' : ''}>{item.title}</span>
                  {item.note && <span className="text-caption2 text-label-alt">· {item.note}</span>}
                  {item.change && <b className="text-label1">{item.change.from} → {item.change.to}</b>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {confirm && confirm.state === 'pending' && (
        <div className="mt-2 flex gap-1.5">
          <button type="button" disabled={busy} onClick={() => onConfirm(true)}
            className="min-h-11 flex-1 rounded-xl bg-primary text-label1 font-bold text-surface-alt disabled:opacity-50">{confirm.acceptLabel}</button>
          <button type="button" disabled={busy} onClick={() => onConfirm(false)}
            className="min-h-11 flex-1 rounded-xl border-[1.5px] border-line bg-surface-alt text-label1 font-bold text-primary disabled:opacity-50">{confirm.declineLabel}</button>
        </div>
      )}

      {applied && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-caption1 text-label-alt">
          {applied.changes.map(c => (
            <span key={c} className={`inline-flex items-center gap-0.5 ${applied.undone ? 'line-through' : ''}`}><Check size={12} />{c}</span>
          ))}
          {applied.undone
            ? <span>· 되돌림</span>
            : <button type="button" disabled={busy} onClick={onUndo} className="min-h-8 font-bold text-primary disabled:opacity-50">· 되돌리기</button>}
        </p>
      )}

      {link && (
        <button type="button" onClick={() => navigate(link.to === '/routine' ? routineHomePath() : link.to)}
          className="mt-2 min-h-10 rounded-full border-[1.5px] border-line bg-surface px-4 text-label2 font-bold text-primary">
          {link.label}
        </button>
      )}
    </motion.div>
  );
}

export default function ChatHome() {
  const user = useAuthStore(s => s.user);
  const { messages, thinking, isSample, send, answerConfirm, undo, toggleBriefItem, reset } = useOnjuChat(user?.id ?? '', user?.name ?? '');
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [messages.length, thinking]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || thinking) return;
    send(draft);
    setDraft('');
  };

  return (
    // 높이를 고정하지 않는다 — 위에 저장 상태 안내 등이 붙어도 입력창이 하단 메뉴 바로 위에 붙어 있게 한다
    <div className="flex flex-col" style={{ minHeight: 'calc(100dvh - 5.5rem - var(--app-safe-bottom) - var(--app-safe-top))' }}>
      <header className="flex shrink-0 items-center justify-between px-4 pb-2 pt-3">
        <span className="w-11" aria-hidden />
        <h1 className="flex items-center gap-1.5 text-headline1 font-bold text-label-strong">
          <img src={LOGO} alt="" className="w-[22px] rounded-full mix-blend-multiply" />온주
        </h1>
        <button type="button" onClick={reset} disabled={thinking} aria-label="새 대화"
          className="flex h-11 w-11 items-center justify-center text-label-alt disabled:opacity-50">
          <SquarePen size={20} />
        </button>
      </header>

      {isSample && (
        <p className="mx-4 mb-1 shrink-0 rounded-xl bg-fill px-3 py-2 text-caption1 text-label-alt">
          미리 보기예요. 지금은 정해진 예시로만 답하고, 실제 기록은 바꾸지 않아요.
        </p>
      )}

      <div className="flex-1 px-[18px] py-2" role="log" aria-live="polite" aria-label="온주와의 대화">
        <div className="flex flex-col gap-4">
          {messages[0] && <p className="text-center text-caption2 text-label-assistive">{formatTime(messages[0].at)}</p>}
          {messages.map(m => m.role === 'user' ? (
            <motion.p key={m.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
              className="max-w-[78%] self-end whitespace-pre-wrap rounded-[18px] rounded-tr-[4px] bg-primary px-3 py-2 text-label1 leading-normal text-surface-alt">
              {m.text}
            </motion.p>
          ) : (
            <AssistantBubble key={m.id} message={m} busy={thinking}
              onConfirm={accepted => answerConfirm(m.id, accepted)} onUndo={() => undo(m.id)} onToggle={itemId => toggleBriefItem(m.id, itemId)} />
          ))}
          {thinking && (
            <div aria-label="온주가 답을 쓰는 중">
              <AssistantName />
              <span className="inline-flex gap-1 pl-1">
                {[0, 1, 2].map(i => (
                  <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-label-alt"
                    animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }} />
                ))}
              </span>
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      <div className="sticky z-10 shrink-0 bg-surface-alt px-3 pb-2 pt-1" style={{ bottom: 'max(calc(5.5rem + var(--app-safe-bottom)), var(--keyboard-inset, 0px))' }}>
      <form onSubmit={submit} className="flex items-center gap-2 rounded-3xl border-[1.5px] border-line bg-surface py-1.5 pl-4 pr-1.5">
        <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="온주에게 말하기…" aria-label="온주에게 말하기"
          enterKeyHint="send" maxLength={500}
          className="min-h-9 flex-1 bg-transparent text-label1 text-label-strong outline-none placeholder:text-label-assistive" />
        <button type="submit" disabled={!draft.trim() || thinking} aria-label="보내기"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-surface-alt disabled:opacity-40">
          <ArrowUp size={18} strokeWidth={2.4} />
        </button>
      </form>
      </div>
    </div>
  );
}
