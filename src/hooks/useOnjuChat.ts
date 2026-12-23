import { useCallback, useEffect, useRef, useState } from 'react';
import { getAssistant } from '../lib/assistant';
import type { AssistantContext, AssistantTurn, ChatMessage } from '../lib/assistant/types';
import { newId } from '../utils/id';

/** 탭을 옮겼다 돌아와도 대화가 남도록 앱을 연 동안만 보관한다(기기·서버에는 저장하지 않음). */
let session: { owner: string; messages: ChatMessage[] } | null = null;

export function useOnjuChat(owner: string, ctx: AssistantContext) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => (session?.owner === owner ? session.messages : []));
  const [thinking, setThinking] = useState(false);
  /** 이번에 새로 받은 답 — 이것만 글자가 차례로 나타난다 */
  const [freshId, setFreshId] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => { session = { owner, messages }; }, [owner, messages]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const send = useCallback(async (raw: string) => {
    const text = raw.trim();
    if (!text || thinking) return;
    setMessages(prev => [...prev, { id: newId(), role: 'user', text }]);
    setThinking(true);
    let turn: AssistantTurn;
    try {
      turn = await getAssistant().reply(text, ctx);
    } catch {
      turn = { text: '지금은 답을 드리지 못했어요. 잠시 뒤 다시 말해 주세요.' };
    }
    if (!mounted.current) return;
    const id = newId();
    setMessages(prev => [...prev, { ...turn, id, role: 'assistant', date: ctx.date }]);
    setFreshId(id);
    setThinking(false);
  }, [ctx, thinking]);

  const reset = useCallback(() => { if (!thinking) setMessages([]); }, [thinking]);

  return { messages, thinking, freshId, send, reset };
}
