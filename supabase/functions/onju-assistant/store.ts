// 비서 장부(대화·제안·사용량) 접근. 에지 함수의 service_role 클라이언트로 assistant_* 함수만 부른다.
// 이 클라이언트는 사용자 기록(습관·루틴·목표·일기 등)을 읽거나 쓰는 데 쓰지 않는다. 그 일은 records.ts가
// 로그인한 사용자 권한의 클라이언트로만 한다. 모든 호출에 로그인 토큰에서 확인한 사용자 id(p_user)를 넣는다.
import type { ChangeAction } from './actions.ts'
import type { Mode } from './config.ts'
import type { Item } from './provider.ts'

export interface RpcClient {
  rpc(name: string, params: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>
}

export type BeginResult =
  | { status: 'ok'; turnId: string; used: number; limit: number }
  | { status: 'duplicate'; turnStatus: string; response: unknown }
  | { status: 'busy' | 'budget' }
  | { status: 'daily_limit' | 'deep_limit'; used: number; limit: number }

export interface OpenedConversation { conversationId: string; created: boolean; mode: Mode; model: string; items: Item[]; notes: string[] }
export interface TurnTotals { calls: number; inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; outputTokens: number; costUsd: number }
export type ProposalStatus = 'pending' | 'superseded' | 'expired' | 'declined' | 'accepted' | 'applied' | 'failed' | 'undone' | 'not_found'
export type ReportResult = 'applied' | 'failed' | 'undone'

export interface AssistantStore {
  beginTurn(args: { requestId: string; mode: Mode; dailyLimit: number; deepDailyLimit: number; globalUsdCap: number; userUsdCap: number; reserveUsd: number; retentionDays: number }): Promise<BeginResult>
  finishTurn(args: { turnId: string; status: 'done' | 'failed'; conversationId: string | null; model: string | null; totals: TurnTotals; response: unknown; error: string | null }): Promise<void>
  usageToday(): Promise<{ used: number; deepUsed: number }>
  openConversation(args: { conversationId: string | null; mode: Mode; provider: string; chatModel: string; deepModel: string; promptVersion: string; maxItems: number; maxInputTokens: number; expiredNote: string }): Promise<OpenedConversation>
  appendItems(conversationId: string, items: Item[], lastInputTokens: number | null, notesDelivered: boolean): Promise<void>
  closeConversation(conversationId: string): Promise<void>
  createProposal(conversationId: string, turnId: string, actions: ChangeAction[], lines: string[]): Promise<string>
  resolveProposal(proposalId: string, decision: 'accepted' | 'declined', note: string, maxAgeMinutes: number, replayMinutes: number): Promise<{ status: ProposalStatus; changed: boolean; replay: boolean; actions: ChangeAction[]; lines: string[] }>
  reportProposal(proposalId: string, result: ReportResult, note: string): Promise<{ status: ProposalStatus; changed: boolean }>
}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Json : {}
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : 0

export function createStore(db: RpcClient, userId: string): AssistantStore {
  async function call(name: string, params: Json): Promise<unknown> {
    const { data, error } = await db.rpc(name, { p_user: userId, ...params })
    if (error) throw new Error(`assistant_store_failed:${name}`)
    return data
  }
  return {
    async beginTurn(a) {
      const r = obj(await call('assistant_begin_turn', {
        p_request: a.requestId, p_mode: a.mode, p_daily_limit: a.dailyLimit, p_deep_daily_limit: a.deepDailyLimit,
        p_global_usd_cap: a.globalUsdCap, p_user_usd_cap: a.userUsdCap, p_reserve_usd: a.reserveUsd, p_retention_days: a.retentionDays,
      }))
      switch (r.status) {
        case 'ok': return { status: 'ok', turnId: String(r.turn_id), used: num(r.used), limit: num(r.limit) }
        case 'duplicate': return { status: 'duplicate', turnStatus: String(r.turn_status), response: r.response ?? null }
        case 'busy': case 'budget': return { status: r.status }
        case 'daily_limit': case 'deep_limit': return { status: r.status, used: num(r.used), limit: num(r.limit) }
        default: throw new Error('assistant_store_failed:begin_status')
      }
    },
    async finishTurn(a) {
      await call('assistant_finish_turn', {
        p_turn: a.turnId, p_status: a.status, p_conversation: a.conversationId, p_model: a.model,
        p_calls: a.totals.calls, p_input: a.totals.inputTokens, p_cache_read: a.totals.cacheReadTokens,
        p_cache_write: a.totals.cacheWriteTokens, p_output: a.totals.outputTokens,
        p_cost: Number(a.totals.costUsd.toFixed(6)), p_response: a.response ?? null, p_error: a.error,
      })
    },
    async usageToday() {
      const r = obj(await call('assistant_usage_today', {}))
      return { used: num(r.used), deepUsed: num(r.deep_used) }
    },
    async openConversation(a) {
      const r = obj(await call('assistant_open_conversation', {
        p_conversation: a.conversationId, p_mode: a.mode, p_provider: a.provider, p_chat_model: a.chatModel, p_deep_model: a.deepModel,
        p_prompt_version: a.promptVersion, p_max_items: a.maxItems, p_max_input_tokens: a.maxInputTokens, p_expired_note: a.expiredNote,
      }))
      if (typeof r.conversation_id !== 'string') throw new Error('assistant_store_failed:open')
      return {
        conversationId: r.conversation_id, created: r.created === true, mode: r.mode === 'deep' ? 'deep' : 'chat', model: String(r.model),
        items: Array.isArray(r.items) ? r.items as Item[] : [],
        notes: Array.isArray(r.notes) ? r.notes.filter((n): n is string => typeof n === 'string') : [],
      }
    },
    async appendItems(conversationId, items, lastInputTokens, notesDelivered) {
      await call('assistant_append_items', { p_conversation: conversationId, p_items: items, p_last_input_tokens: lastInputTokens, p_notes_delivered: notesDelivered })
    },
    async closeConversation(conversationId) {
      await call('assistant_close_conversation', { p_conversation: conversationId })
    },
    async createProposal(conversationId, turnId, actions, lines) {
      const id = await call('assistant_create_proposal', { p_conversation: conversationId, p_turn: turnId, p_actions: actions, p_lines: lines })
      if (typeof id !== 'string') throw new Error('assistant_store_failed:proposal')
      return id
    },
    async resolveProposal(proposalId, decision, note, maxAgeMinutes, replayMinutes) {
      const r = obj(await call('assistant_resolve_proposal', { p_proposal: proposalId, p_decision: decision, p_note: note, p_max_age_minutes: maxAgeMinutes, p_replay_minutes: replayMinutes }))
      return {
        status: String(r.status) as ProposalStatus, changed: r.changed === true, replay: r.replay === true,
        actions: Array.isArray(r.actions) ? r.actions as ChangeAction[] : [],
        lines: Array.isArray(r.lines) ? r.lines.filter((l): l is string => typeof l === 'string') : [],
      }
    },
    async reportProposal(proposalId, result, note) {
      const r = obj(await call('assistant_report_proposal', { p_proposal: proposalId, p_result: result, p_note: note }))
      return { status: String(r.status) as ProposalStatus, changed: r.changed === true }
    },
  }
}
