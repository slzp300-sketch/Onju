// 요청 하나를 처리하는 본체. Deno·SDK·supabase-js에 직접 기대지 않고 주입받은 것만 쓴다(테스트에서 가짜로 바꿀 수 있게).
//
// 대화 한 차례(message)의 흐름
//   1. 동의 확인 → 한도·비용 자리 잡기(DB가 판정) → 이어 갈 대화 열기
//   2. 모델 호출(최대 maxCallsPerTurn번). 모델이 도구를 부르면 서버가 검사·실행해 결과를 돌려준다.
//      읽기 도구는 로그인한 사용자 권한으로만 읽는다. 쓰기는 propose_changes로 "제안"만 저장한다.
//   3. 답과 제안 카드 내용을 돌려준다. 실제 반영은 사용자가 버튼을 누른 뒤 앱이 한다(resolve → 앱 반영 → 필요하면 report).
import { ChangeError, describeChange, isUuid, validateChanges, type ChangeAction } from './actions.ts'
import type { AssistantConfig, Mode } from './config.ts'
import { costOf, estimateCall } from './pricing.ts'
import { PROMPT_VERSION, SYSTEM_PROMPT } from './prompt.ts'
import { ProviderError, type AssistantItem, type ChatProvider, type GenerateResult, type Item, type ToolCall, type ToolResult } from './provider.ts'
import { localDate, snapshotOf, weekday, type RecordSource } from './records.ts'
import type { AssistantStore, TurnTotals } from './store.ts'
import { READ_TOOLS, TOOLS, ToolInputError, runReadTool } from './tools.ts'

export interface EngineDeps {
  config: AssistantConfig
  /** 로그인 토큰에서 확인한 사용자 id */
  userId: string
  provider: ChatProvider
  store: AssistantStore
  /** 로그인한 사용자 권한으로 기록을 읽는 원천. 시간대를 받아 만든다. */
  records(timeZone: string): RecordSource
  /** 로그인한 사용자 권한으로 읽은 동의 버전(없으면 null). */
  consentVersion(): Promise<string | null>
  now(): Date
  /** 운영 로그. 대화 내용이나 사용자 정보는 넣지 않는다(숫자와 고정된 코드만). */
  log(event: Record<string, string | number | boolean | null>): void
}

export interface EngineResponse { status: number; body: Record<string, unknown> }
interface Proposal { id: string; lines: string[]; actions: ChangeAction[] }

const TEXT = {
  dailyLimit: '오늘 나눌 수 있는 대화를 모두 썼어요. 내일 다시 이야기해요 🌿',
  deepLimit: '오늘의 깊은 대화는 모두 썼어요. 평소 대화로는 계속 이야기할 수 있어요.',
  budget: '오늘은 온주 비서가 잠시 쉬어 가요. 내일 다시 찾아 주세요.',
  busy: '앞의 답을 아직 준비하고 있어요. 잠시만 기다려 주세요.',
  unavailable: '지금은 답을 드리기 어려워요. 잠시 후 다시 시도해 주세요.',
  refusal: '죄송해요, 이 요청은 제가 도와드리기 어려워요. 다른 방식으로 말씀해 주시겠어요?',
  cutOff: '답이 길어져서 중간에 끊겼어요. 조금 나눠서 다시 물어봐 주세요.',
  empty: '제가 답을 준비하지 못했어요. 다시 한 번 말씀해 주시겠어요?',
  proposalOnly: '이렇게 바꿔 드릴까요? 아래 카드에서 확인해 주세요.',
  tooLarge: '대화가 길어져서 새로 시작할게요. 다시 한 번 말씀해 주세요.',
}
const NOTE = {
  expired: '[앱 알림] 앞의 제안은 사용자가 버튼을 누르지 않아 취소됐어요. 반영되지 않았어요.',
  // 승인 시점에는 앱이 아직 반영하기 전이다. 반영됐다는 보고(applied)를 받아야 반영됐다고 알린다.
  accepted: '[앱 알림] 사용자가 카드에서 방금 제안을 승인했어요. 앱이 반영했는지는 아직 확인되지 않았어요. 반영됐다고 말하기 전에 get_overview로 확인하세요.',
  applied: '[앱 알림] 사용자가 카드에서 방금 제안을 승인했고, 앱이 반영했어요.',
  declined: '[앱 알림] 사용자가 카드에서 방금 제안을 거절했어요. 반영되지 않았어요.',
  failed: '[앱 알림] 사용자가 제안을 승인했지만 앱이 반영하지 못했어요. 일부만 바뀌었을 수 있으니 필요하면 get_overview로 확인하세요.',
  undone: '[앱 알림] 사용자가 되돌리기를 눌러, 방금 반영한 변경을 원래대로 돌렸어요.',
}
const PROPOSAL_MAX_AGE_MINUTES = 30
/** 승인 응답이 사용자에게 닿지 않았을 때, 같은 승인을 다시 보내면 변경 목록을 다시 돌려주는 시간. */
const ACCEPT_REPLAY_MINUTES = 30
const MIN_CALL_MS = 10_000, MAX_CALL_MS = 60_000
const MAX_TOOL_CALLS_PER_STEP = 8
const INTERRUPTED = '중단되어 실행하지 못했습니다.'
/** 한 차례에 도구 결과로 읽어 들일 수 있는 글자 수(비용 상한을 위해). */
const TURN_TOOL_CHARS = 30000

/** 로그·장부에는 미리 정해 둔 코드 모양의 오류만 남긴다(예외 원문에는 사용자 글이 섞일 수 있다). */
const errorCode = (error: unknown) => error instanceof Error && /^[a-z_]+(:[a-z_]+)?$/.test(error.message) ? error.message : 'internal'
const reply = (status: number, body: Record<string, unknown>): EngineResponse => ({ status, body })
const fail = (status: number, error: string, message?: string) => reply(status, { error, ...(message ? { message } : {}) })
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function validTimeZone(value: unknown): string {
  if (typeof value !== 'string' || value.length > 64) return 'Asia/Seoul'
  try { new Intl.DateTimeFormat('en-CA', { timeZone: value }); return value } catch { return 'Asia/Seoul' }
}

function nowLabel(now: Date, timeZone: string): { today: string; label: string } {
  const today = localDate(now.toISOString(), timeZone)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now)
  return { today, label: `[지금 ${today} ${'일월화수목금토'[weekday(today)]}요일 ${time}]` }
}

/** 도구 호출 뒤에 결과가 붙지 않은 채 끝난 기록이 있으면 실패 결과를 덧붙여 대화를 이어 갈 수 있게 한다. */
function danglingResults(items: Item[]): Item[] {
  const last = items[items.length - 1]
  if (last?.role !== 'assistant' || !last.toolCalls.length) return []
  return [{ role: 'tool', results: last.toolCalls.map(c => ({ id: c.id, content: INTERRUPTED, isError: true })) }]
}

/** 한 차례 안에서는 같은 목록을 한 번만 읽는다. */
function memoize(source: RecordSource): RecordSource {
  let practices: ReturnType<RecordSource['practices']> | undefined, goals: ReturnType<RecordSource['goals']> | undefined
  return { ...source, practices: () => practices ??= source.practices(), goals: () => goals ??= source.goals() }
}

export async function handleRequest(body: unknown, deps: EngineDeps): Promise<EngineResponse> {
  if (!isRecord(body)) return fail(400, 'invalid_request')
  const { config } = deps
  if (!config.enabled) return fail(503, 'assistant_disabled', TEXT.unavailable)
  if (config.allowedUsers.length && !config.allowedUsers.includes(deps.userId.toLowerCase())) return fail(403, 'assistant_not_open', TEXT.unavailable)

  if (body.type === 'status') {
    const [consent, usage] = await Promise.all([deps.consentVersion(), deps.store.usageToday()])
    return reply(200, {
      consent: consent === config.consentVersion, consentVersion: config.consentVersion,
      dailyLimit: config.dailyTurnLimit, remainingToday: Math.max(0, config.dailyTurnLimit - usage.used),
      deepRemainingToday: Math.max(0, Math.min(config.deepDailyTurnLimit - usage.deepUsed, config.dailyTurnLimit - usage.used)),
    })
  }

  // 동의하지 않은 사용자의 기록은 읽지도, AI 회사로 보내지도 않는다.
  if (await deps.consentVersion() !== config.consentVersion) return reply(403, { error: 'consent_required', consentVersion: config.consentVersion })

  if (body.type === 'resolve') {
    if (!isUuid(body.proposalId) || (body.decision !== 'accept' && body.decision !== 'decline')) return fail(400, 'invalid_request')
    const accepted = body.decision === 'accept'
    const result = await deps.store.resolveProposal(body.proposalId, accepted ? 'accepted' : 'declined', accepted ? NOTE.accepted : NOTE.declined, PROPOSAL_MAX_AGE_MINUTES, ACCEPT_REPLAY_MINUTES)
    if (result.status === 'not_found') return fail(404, 'proposal_not_found')
    // 승인 응답이 닿지 않았을 수 있어(연결 끊김), 앱이 반영을 보고하기 전에는 같은 승인에 같은 목록을 다시 준다.
    // 앱은 제안 id별로 반영 여부를 기기에 남겨 두 번 반영하지 않는다(alreadyAccepted로 알려 준다).
    if (result.replay) return reply(200, { status: 'accepted', alreadyAccepted: true, actions: result.actions, lines: result.lines })
    // 그 밖의 이미 처리된 제안(반영 완료, 거절, 만료 등)은 내용을 돌려주지 않는다.
    if (!result.changed) return reply(409, { error: 'proposal_not_pending', status: result.status })
    return reply(200, { status: result.status, ...(accepted ? { alreadyAccepted: false, actions: result.actions, lines: result.lines } : {}) })
  }

  if (body.type === 'report') {
    const kind = body.result
    if (!isUuid(body.proposalId) || (kind !== 'applied' && kind !== 'failed' && kind !== 'undone')) return fail(400, 'invalid_request')
    const result = await deps.store.reportProposal(body.proposalId, kind, NOTE[kind])
    if (result.status === 'not_found') return fail(404, 'proposal_not_found')
    if (!result.changed) return reply(409, { error: 'proposal_not_accepted', status: result.status })
    return reply(200, { status: result.status })
  }

  if (body.type === 'message') return handleMessage(body, deps)
  return fail(400, 'invalid_request')
}

async function handleMessage(body: Record<string, unknown>, deps: EngineDeps): Promise<EngineResponse> {
  const { config, store } = deps
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!isUuid(body.requestId) || !text || text.length > config.maxUserTextChars) return fail(400, 'invalid_request')
  if (body.conversationId !== undefined && body.conversationId !== null && !isUuid(body.conversationId)) return fail(400, 'invalid_request')
  if (body.mode !== undefined && body.mode !== 'chat' && body.mode !== 'deep') return fail(400, 'invalid_request')
  const requestedMode: Mode = body.mode === 'deep' ? 'deep' : 'chat'
  const timeZone = validTimeZone(body.timeZone)

  const begin = await store.beginTurn({
    requestId: body.requestId, mode: requestedMode, dailyLimit: config.dailyTurnLimit, deepDailyLimit: config.deepDailyTurnLimit,
    globalUsdCap: config.globalDailyUsdCap, userUsdCap: config.userDailyUsdCap, reserveUsd: config.modes[requestedMode].turnCostCapUsd, retentionDays: config.retentionDays,
  })
  if (begin.status === 'duplicate') {
    if (begin.turnStatus === 'done' && isRecord(begin.response)) return reply(200, begin.response)
    return begin.turnStatus === 'running' ? fail(409, 'busy', TEXT.busy) : fail(502, 'turn_failed', TEXT.unavailable)
  }
  if (begin.status === 'busy') return fail(409, 'busy', TEXT.busy)
  if (begin.status === 'daily_limit') return fail(429, 'daily_limit', TEXT.dailyLimit)
  if (begin.status === 'deep_limit') return fail(429, 'deep_limit', TEXT.deepLimit)
  if (begin.status !== 'ok') return fail(503, 'paused_today', TEXT.budget)

  const started = deps.now().getTime()
  const totals: TurnTotals = { calls: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, costUsd: 0 }
  const toolNames: string[] = []
  let conversationId: string | null = null, model: string | null = null, mode: Mode = requestedMode

  try {
    const open = (id: string | null) => store.openConversation({
      conversationId: id, mode: requestedMode, provider: deps.provider.id, chatModel: config.modes.chat.model, deepModel: config.modes.deep.model,
      promptVersion: PROMPT_VERSION, maxItems: config.maxConversationItems, maxInputTokens: config.maxConversationInputTokens, expiredNote: NOTE.expired,
    })
    let conversation = await open(typeof body.conversationId === 'string' ? body.conversationId : null)
    const { today, label } = nowLabel(deps.now(), timeZone)
    const source = memoize(deps.records(timeZone))

    let outcome: { text: string; proposal: Proposal | null } | null = null
    for (let attempt = 0; attempt < 2 && !outcome; attempt++) {
      conversationId = conversation.conversationId; mode = conversation.mode; model = conversation.model
      const userItem: Item = { role: 'user', text: [...conversation.notes, label, text].join('\n') }
      const items = [...conversation.items]
      const lastItem = items[items.length - 1]
      // 같은 요청을 다시 처리하는 경우(앞 시도가 모델을 부르기 전에 실패) 사용자 말을 두 번 넣지 않는다.
      const repeated = lastItem?.role === 'user' && lastItem.text.endsWith(`\n${text}`) && attempt === 0 && !conversation.created
      const fresh: Item[] = repeated ? [] : [...danglingResults(items), userItem]
      if (fresh.length) {
        await store.appendItems(conversationId, fresh, null, true)
        items.push(...fresh)
      }
      try {
        outcome = await runLoop({ deps, deadline: started + config.turnDeadlineMs, items, conversationId, turnId: begin.turnId, mode, model, source, today, totals, toolNames })
      } catch (error) {
        // 저장해 둔 대화를 모델이 받아들이지 않으면(드문 경우) 그 대화를 닫고 새 대화로 한 번만 다시 시도한다.
        if (!(error instanceof ProviderError) || error.kind !== 'bad_request' || conversation.created || attempt > 0) throw error
        await store.closeConversation(conversationId)
        conversation = await open(null)
      }
    }
    if (!outcome) throw new ProviderError('bad_request')

    const response = {
      conversationId, mode, text: outcome.text, proposal: outcome.proposal,
      usage: { used: begin.used, limit: begin.limit, remainingToday: Math.max(0, begin.limit - begin.used) },
    }
    await store.finishTurn({ turnId: begin.turnId, status: 'done', conversationId, model, totals, response, error: null })
    deps.log({ event: 'assistant_turn', outcome: 'done', turn: begin.turnId, mode, model, calls: totals.calls, input: totals.inputTokens,
      cache_read: totals.cacheReadTokens, cache_write: totals.cacheWriteTokens, output: totals.outputTokens, cost_usd: Number(totals.costUsd.toFixed(6)),
      tools: toolNames.join(','), proposal: !!outcome.proposal, ms: deps.now().getTime() - started })
    return reply(200, response)
  } catch (error) {
    const code = errorCode(error)
    try {
      await store.finishTurn({ turnId: begin.turnId, status: 'failed', conversationId, model, totals, response: null, error: code })
    } catch { /* 정리하지 못한 차례는 다음 요청에서 시간 초과로 정리된다 */ }
    deps.log({ event: 'assistant_turn', outcome: 'failed', turn: begin.turnId, mode, model, calls: totals.calls, cost_usd: Number(totals.costUsd.toFixed(6)), error: code,
      ms: deps.now().getTime() - started })
    return code === 'turn_too_large' ? fail(413, code, TEXT.tooLarge) : fail(503, 'assistant_unavailable', TEXT.unavailable)
  }
}

interface LoopArgs {
  deps: EngineDeps; deadline: number; items: Item[]; conversationId: string; turnId: string; mode: Mode; model: string
  source: RecordSource; today: string; totals: TurnTotals; toolNames: string[]
}

async function runLoop(a: LoopArgs): Promise<{ text: string; proposal: Proposal | null }> {
  const { deps, items, totals } = a
  const { config, store } = deps
  const settings = config.modes[a.mode]
  let proposal: Proposal | null = null, invalidProposals = 0, toolChars = 0, lastInput: number | null = null
  // 마지막 호출 뒤에 새로 붙은 글자 수(다음 호출에서 새로 계산되는 입력의 넉넉한 어림).
  let newChars = 0

  const append = async (item: Item) => { await store.appendItems(a.conversationId, [item], lastInput, false); items.push(item); newChars += JSON.stringify(item).length }
  const say = async (text: string) => { await append({ role: 'assistant', provider: 'onju', model: a.model, text, toolCalls: [] }); return text }

  async function runTool(call: ToolCall): Promise<ToolResult> {
    a.toolNames.push(TOOLS.some(t => t.name === call.name) ? call.name : 'unknown')
    try {
      if (READ_TOOLS.includes(call.name)) {
        if (toolChars >= TURN_TOOL_CHARS) throw new ToolInputError('이번 차례에 읽을 수 있는 양을 넘었습니다. 지금까지 읽은 것으로 답하세요.')
        const text = await runReadTool(call.name, call.input, a.source, a.today)
        toolChars += text.length
        // 사용자가 쓴 글이 섞인 결과는 자료 표시로 감싼다(안의 글을 지시로 따르지 않도록 안내문에 적혀 있다).
        return { id: call.id, isError: false, content: `<records tool="${call.name}">\n${text}\n</records>` }
      }
      if (call.name !== 'propose_changes') throw new ToolInputError(`없는 도구입니다: ${String(call.name).slice(0, 40)}`)
      if (invalidProposals >= 2) throw new ChangeError('이번 차례에는 더 제안할 수 없습니다. 무엇이 안 되는지 사용자에게 설명하세요.')
      const [practices, goals] = await Promise.all([a.source.practices(), a.source.goals()])
      const actions = validateChanges(call.input, snapshotOf(practices, goals, a.today))
      const lines = actions.map(describeChange)
      proposal = { id: await store.createProposal(a.conversationId, a.turnId, actions, lines), lines, actions }
      return { id: call.id, isError: false, content: `제안 카드를 준비했습니다(아직 반영되지 않음):\n${lines.map(l => `- ${l}`).join('\n')}\n사용자가 카드의 버튼으로 승인하거나 거절합니다.` }
    } catch (error) {
      if (error instanceof ChangeError) {
        // 틀린 제안은 한 번만 다시 시킨다. 두 번째도 틀리면 사용자에게 설명하게 한다.
        invalidProposals++
        return { id: call.id, isError: true, content: invalidProposals >= 2 ? `${error.message}\n다시 제안하지 말고, 무엇이 안 되는지 사용자에게 설명하세요.` : `${error.message}\n고쳐서 한 번만 다시 제안하세요.` }
      }
      if (error instanceof ToolInputError) return { id: call.id, isError: true, content: error.message }
      deps.log({ event: 'assistant_tool_failed', turn: a.turnId, tool: call.name.slice(0, 40), error: errorCode(error) })
      return { id: call.id, isError: true, content: '일시적인 문제로 실행하지 못했습니다. 사용자에게 잠시 후 다시 해 달라고 하세요.' }
    }
  }

  for (let call = 1; call <= config.maxCallsPerTurn; call++) {
    // 답 하나의 시간 예산이 얼마 남지 않았으면 더 부르지 않는다(함수 응답 제한 안에 끝내기 위해).
    const remainingMs = a.deadline - deps.now().getTime()
    if (remainingMs < MIN_CALL_MS) break
    const request = { model: a.model, system: SYSTEM_PROMPT, tools: TOOLS, items, maxTokens: settings.maxTokens, effort: settings.effort,
      allowTools: call < config.maxCallsPerTurn, timeoutMs: Math.min(MAX_CALL_MS, remainingMs) }
    // 다음 호출의 예상 비용까지 더해 답 하나의 비용 한도를 넘길 것 같으면 부르지 않는다. 요청이 정해 둔 크기를 넘으면 아예 부르지 않는다.
    const estimate = estimateCall(a.model, lastInput ?? 0, lastInput === null ? JSON.stringify(items).length : newChars, settings.maxTokens)
    if (call > 1 && totals.costUsd + estimate > settings.turnCostCapUsd) break
    if (JSON.stringify(request.items).length > config.maxRequestChars) {
      if (call === 1) { await store.closeConversation(a.conversationId); throw new Error('turn_too_large') }
      break
    }
    let result: GenerateResult
    try {
      result = await deps.provider.generate(request)
    } catch (error) {
      // 시간 초과·연결 끊김은 저쪽에서 끝까지 처리돼 과금됐을 수 있다. 예상 비용만큼 쓴 것으로 적는다.
      if (error instanceof ProviderError && (error.kind === 'timeout' || error.kind === 'unavailable')) { totals.calls++; totals.costUsd += estimate }
      throw error
    }
    newChars = 0
    totals.calls++
    totals.inputTokens += result.usage.inputTokens; totals.outputTokens += result.usage.outputTokens
    totals.cacheReadTokens += result.usage.cacheReadTokens; totals.cacheWriteTokens += result.usage.cacheWriteTokens
    totals.costUsd += costOf(a.model, result.usage)
    lastInput = result.usage.inputTokens + result.usage.cacheReadTokens + result.usage.cacheWriteTokens

    if (result.stop === 'refusal') return { text: await say(TEXT.refusal), proposal }
    const item: AssistantItem = result.item
    if (!item.text && !item.toolCalls.length) break
    await append(item)

    if (result.stop !== 'tool' || !item.toolCalls.length) {
      // 길이 한도에서 끊기며 도구 호출이 남았으면 실패 결과를 붙여 기록을 온전하게 둔다.
      if (item.toolCalls.length) await append({ role: 'tool', results: item.toolCalls.map(c => ({ id: c.id, content: INTERRUPTED, isError: true })) })
      if (result.stop === 'max_tokens') return { text: item.text ? `${item.text}\n\n${await say(TEXT.cutOff)}` : await say(TEXT.cutOff), proposal }
      if (item.text && !item.toolCalls.length) return { text: item.text, proposal }
      break
    }

    const results: ToolResult[] = []
    for (const [index, toolCall] of item.toolCalls.entries()) {
      results.push(index < MAX_TOOL_CALLS_PER_STEP ? await runTool(toolCall) : { id: toolCall.id, isError: true, content: '한 번에 너무 많은 도구를 불렀습니다.' })
    }
    await append({ role: 'tool', results })
  }
  // 여기까지 왔다면 모델의 마지막 말이 없다(호출 횟수·비용 한도, 빈 답). 정해 둔 말로 마무리한다.
  return { text: await say(proposal ? TEXT.proposalOnly : TEXT.empty), proposal }
}
