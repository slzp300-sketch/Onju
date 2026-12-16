// 온주 AI 비서 서버(supabase/functions/onju-assistant)를 부르는 앱 쪽 창구.
// 비서는 사용자 기록을 직접 고치지 않는다. 승인된 제안의 실제 반영은 lib/assistantChanges가 스토어로 한다.
import { supabase } from '../lib/supabase';
import { newId } from '../utils/id';
import type { ChangeAction } from '../../supabase/functions/onju-assistant/actions.ts';

type AssistantMode = 'chat' | 'deep';

export interface AssistantStatus {
  consent: boolean;
  consentVersion: string;
  dailyLimit: number;
  remainingToday: number;
  deepRemainingToday: number;
}

interface AssistantProposal { id: string; lines: string[] }

export interface AssistantReply {
  conversationId: string;
  mode: AssistantMode;
  text: string;
  proposal: AssistantProposal | null;
}

/** 서버가 준 오류 코드(예: daily_limit, consent_required, busy)와 사용자에게 보여 줄 안내문. */
export class AssistantError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown>;
  constructor(code: string, status: number, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.code = code; this.status = status; this.details = details;
  }
}

/**
 * 이 앱 버전의 동의 화면이 보여 주는 안내문의 버전. 안내문을 바꾸면 이 값도 함께 올린다.
 * 서버가 요구하는 버전(status의 consentVersion)과 다르면 이 앱은 동의를 기록하지 않고 업데이트를 안내한다.
 */
export const ASSISTANT_CONSENT_VERSION = '2026-12-draft';

const FALLBACK = '지금은 온주 비서와 연결하지 못했어요. 잠시 후 다시 시도해 주세요.';
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

type Invoke = (body: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
const invokeFunction: Invoke = body => supabase.functions.invoke('onju-assistant', { body });

async function call(body: Record<string, unknown>, invoke: Invoke): Promise<Record<string, unknown>> {
  let result: { data: unknown; error: unknown };
  try { result = await invoke(body); } catch { throw new AssistantError('network', 0, FALLBACK); }
  if (!result.error) {
    if (!isRecord(result.data)) throw new AssistantError('invalid_response', 0, FALLBACK);
    return result.data;
  }
  // 서버가 답한 오류는 응답 본문에 코드와 안내문이 들어 있다. 연결 실패는 본문이 없다.
  const context = isRecord(result.error) ? result.error.context : undefined;
  if (context instanceof Response) {
    const parsed: unknown = await context.clone().json().catch(() => null);
    if (isRecord(parsed) && typeof parsed.error === 'string') {
      throw new AssistantError(parsed.error, context.status, typeof parsed.message === 'string' ? parsed.message : FALLBACK, parsed);
    }
    throw new AssistantError('server', context.status, FALLBACK);
  }
  throw new AssistantError('network', 0, FALLBACK);
}

export async function fetchAssistantStatus(invoke: Invoke = invokeFunction): Promise<AssistantStatus> {
  const data = await call({ type: 'status' }, invoke);
  return {
    consent: data.consent === true, consentVersion: String(data.consentVersion ?? ''),
    dailyLimit: Number(data.dailyLimit) || 0, remainingToday: Number(data.remainingToday) || 0, deepRemainingToday: Number(data.deepRemainingToday) || 0,
  };
}

export interface AssistantMessage {
  text: string;
  mode?: AssistantMode;
  conversationId?: string | null;
  /** 같은 말을 다시 보낼 때(연결이 끊겨 결과를 모를 때)는 처음의 requestId를 그대로 넘긴다. 횟수가 두 번 세지지 않는다. */
  requestId?: string;
}

export async function sendAssistantMessage(message: AssistantMessage, invoke: Invoke = invokeFunction): Promise<AssistantReply> {
  const data = await call({
    type: 'message', requestId: message.requestId ?? newId(), text: message.text, mode: message.mode ?? 'chat',
    ...(message.conversationId ? { conversationId: message.conversationId } : {}),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }, invoke);
  const proposal = isRecord(data.proposal) && typeof data.proposal.id === 'string' && Array.isArray(data.proposal.lines)
    ? { id: data.proposal.id, lines: data.proposal.lines.map(String) } : null;
  if (typeof data.conversationId !== 'string' || typeof data.text !== 'string') throw new AssistantError('invalid_response', 0, FALLBACK);
  return { conversationId: data.conversationId, mode: data.mode === 'deep' ? 'deep' : 'chat', text: data.text, proposal };
}

/**
 * 승인이면 앱이 반영할 변경 목록을 돌려준다(서버는 기록을 고치지 않는다).
 * 연결이 끊겨 결과를 모르면(AssistantError code 'network') 같은 승인을 다시 보내면 된다. 앱이 반영을 보고하기 전에는
 * 같은 목록이 다시 온다(alreadyAccepted). 두 번 반영하지 않는 일은 applyAssistantChanges가 제안 id로 막는다.
 */
export async function resolveAssistantProposal(proposalId: string, decision: 'accept' | 'decline', invoke: Invoke = invokeFunction): Promise<{ actions: ChangeAction[]; lines: string[]; alreadyAccepted: boolean }> {
  const data = await call({ type: 'resolve', proposalId, decision }, invoke);
  return {
    actions: Array.isArray(data.actions) ? data.actions as ChangeAction[] : [], lines: Array.isArray(data.lines) ? data.lines.map(String) : [],
    alreadyAccepted: data.alreadyAccepted === true,
  };
}

/**
 * 승인한 변경을 앱이 반영했거나(applied) 반영하지 못했거나(failed) 사용자가 되돌렸을 때(undone) 알린다.
 * 비서는 applied를 받아야 "반영됐다"고 안다. 보고가 닿지 않으면 다음 대화에서 기록을 직접 확인한다.
 */
export async function reportAssistantProposal(proposalId: string, result: 'applied' | 'failed' | 'undone', invoke: Invoke = invokeFunction): Promise<void> {
  await call({ type: 'report', proposalId, result }, invoke);
}

/**
 * 동의 화면에서 사용자가 직접 동의했을 때만 부른다. 이 앱이 실제로 보여 준 안내문의 버전만 기록한다
 * (서버가 알려 준 값을 그대로 되돌려 보내지 않는다. 서버 버전이 올라가면 예전 앱은 동의를 기록할 수 없다).
 */
export async function agreeAssistantConsent(requiredVersion: string): Promise<void> {
  if (requiredVersion !== ASSISTANT_CONSENT_VERSION) throw new AssistantError('consent_outdated', 0, '앱을 최신 버전으로 업데이트한 뒤 다시 시도해 주세요.');
  const { error } = await supabase.rpc('assistant_set_consent', { p_version: ASSISTANT_CONSENT_VERSION });
  if (error) throw new AssistantError('consent_failed', 0, FALLBACK);
}

/** 동의를 거두고(이후 서버가 기록을 읽지 않는다) 서버에 남은 대화 기록을 지운다. userId는 지금 로그인한 계정이다. */
export async function withdrawAssistantConsent(userId: string): Promise<void> {
  const consent = await supabase.from('assistant_consents').delete().eq('user_id', userId);
  if (consent.error) throw new AssistantError('withdraw_failed', 0, FALLBACK);
  const { error } = await supabase.rpc('assistant_delete_my_history');
  if (error) throw new AssistantError('delete_failed', 0, FALLBACK);
}
