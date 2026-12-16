import { useCallback, useEffect, useRef, useState } from 'react';
import { getAssistant } from '../lib/assistant';
import type { AssistantContext, AssistantTurn, ChatMessage } from '../lib/assistant/types';
import { newId } from '../utils/id';

/** 탭을 옮겼다 돌아와도 대화가 남도록 앱을 연 동안만 보관한다(기기·서버에는 저장하지 않음). */
let session: { owner: string; messages: ChatMessage[] } | null = null;

function toMessage(turn: AssistantTurn): ChatMessage {
  return {
    id: newId(),
    role: 'assistant',
    at: Date.now(),
    text: turn.text,
    brief: turn.brief,
    confirm: turn.confirm ? { ...turn.confirm, state: 'pending' } : undefined,
    applied: turn.applied ? { changes: turn.applied.changes, undone: false } : undefined,
    link: turn.link,
  };
}

export function useOnjuChat(owner: string, userName: string) {
  const assistant = getAssistant();
  const [messages, setMessages] = useState<ChatMessage[]>(() => (session?.owner === owner ? session.messages : []));
  const [thinking, setThinking] = useState(false);
  const mounted = useRef(true);
  const ctx = useCallback((): AssistantContext => ({ userName, now: new Date() }), [userName]);

  useEffect(() => { session = { owner, messages }; }, [owner, messages]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    if (messages.length > 0) return;
    let cancelled = false;
    void assistant.opening(ctx()).then(turn => { if (!cancelled) setMessages([toMessage(turn)]); });
    return () => { cancelled = true; };
  }, [assistant, ctx, messages.length]);

  const run = useCallback(async (request: Promise<AssistantTurn>) => {
    setThinking(true);
    try {
      const turn = await request;
      if (mounted.current) setMessages(prev => [...prev, toMessage(turn)]);
    } catch {
      if (mounted.current) setMessages(prev => [...prev, toMessage({ text: '지금은 답을 드리지 못했어요. 잠시 뒤 다시 말해 주세요.' })]);
    } finally {
      if (mounted.current) setThinking(false);
    }
  }, []);

  const send = useCallback((raw: string) => {
    const text = raw.trim();
    if (!text || thinking) return;
    const userMessage: ChatMessage = { id: newId(), role: 'user', text, at: Date.now() };
    const history = [...messages, userMessage];
    setMessages(history);
    void run(assistant.reply(text, history, ctx()));
  }, [assistant, ctx, messages, run, thinking]);

  const answerConfirm = useCallback((messageId: string, accepted: boolean) => {
    if (thinking) return;
    const target = messages.find(m => m.id === messageId);
    if (!target || target.role !== 'assistant' || target.confirm?.state !== 'pending') return;
    const label = accepted ? target.confirm.acceptLabel : target.confirm.declineLabel;
    const history: ChatMessage[] = [
      ...messages.map(m => m.id === messageId && m.role === 'assistant' && m.confirm
        ? { ...m, confirm: { ...m.confirm, state: accepted ? 'accepted' as const : 'declined' as const } } : m),
      { id: newId(), role: 'user', text: label, at: Date.now() },
    ];
    setMessages(history);
    void run(assistant.answerConfirm(messageId, accepted, history, ctx()));
  }, [assistant, ctx, messages, run, thinking]);

  const undo = useCallback((messageId: string) => {
    if (thinking) return;
    const target = messages.find(m => m.id === messageId);
    if (!target || target.role !== 'assistant' || !target.applied || target.applied.undone) return;
    const history = messages.map(m => m.id === messageId && m.role === 'assistant' && m.applied
      ? { ...m, applied: { ...m.applied, undone: true } } : m);
    setMessages(history);
    void run(assistant.undo(messageId, history, ctx()));
  }, [assistant, ctx, messages, run, thinking]);

  const toggleBriefItem = useCallback((messageId: string, itemId: string) => {
    setMessages(prev => prev.map(m => m.id === messageId && m.role === 'assistant' && m.brief
      ? { ...m, brief: { ...m.brief, items: m.brief.items.map(i => i.id === itemId ? { ...i, done: !i.done } : i) } } : m));
  }, []);

  const reset = useCallback(() => { if (!thinking) setMessages([]); }, [thinking]);

  return { messages, thinking, isSample: assistant.isSample, send, answerConfirm, undo, toggleBriefItem, reset };
}
