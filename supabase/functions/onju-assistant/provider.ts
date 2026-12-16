// 모델을 부르는 곳은 여기 하나다. 지금은 Claude(Anthropic)만 있고, 다른 회사 모델은
// ChatProvider를 하나 더 구현해 config.ts의 배정만 바꾸면 된다(대화 기록은 회사와 무관한 모양으로 저장한다).

export interface ToolDefinition { name: string; description: string; inputSchema: Record<string, unknown> }
export interface ToolCall { id: string; name: string; input: unknown }
export interface ToolResult { id: string; content: string; isError: boolean }

/** 저장하는 대화 기록 한 칸. 뒤에 덧붙이기만 하고 고치지 않는다(캐시와 모델의 생각 블록이 앞 내용에 묶여 있다). */
export type Item =
  | { role: 'user'; text: string }
  | { role: 'assistant'; provider: string; model: string; text: string; toolCalls: ToolCall[]; raw?: unknown }
  | { role: 'tool'; results: ToolResult[] }
export type AssistantItem = Extract<Item, { role: 'assistant' }>

export interface Usage { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }
export type Effort = 'low' | 'medium' | 'high'
export type StopKind = 'end' | 'tool' | 'max_tokens' | 'refusal' | 'other'

export interface GenerateRequest {
  model: string
  system: string
  tools: ToolDefinition[]
  items: Item[]
  maxTokens: number
  effort: Effort
  /** false면 도구 목록은 그대로 두고 이번 호출에서만 도구를 못 쓰게 한다(마지막 호출용). */
  allowTools: boolean
  /** 이 호출을 기다릴 최대 시간(ms). 답 하나 전체의 시간 예산에서 남은 만큼만 준다. */
  timeoutMs: number
}
export interface GenerateResult { item: AssistantItem; stop: StopKind; usage: Usage }

export interface ChatProvider {
  readonly id: string
  generate(request: GenerateRequest): Promise<GenerateResult>
}

export type ProviderErrorKind = 'bad_request' | 'auth' | 'rate_limited' | 'overloaded' | 'timeout' | 'unavailable'
export class ProviderError extends Error {
  readonly kind: ProviderErrorKind
  constructor(kind: ProviderErrorKind) { super(`provider_${kind}`); this.kind = kind }
}

// ── Anthropic ────────────────────────────────────────────────────────────────
// 공식 SDK(@anthropic-ai/sdk)의 client.messages.create를 그대로 받는다. 이 파일은 Node 테스트에서도
// 읽어야 해서 SDK를 직접 import하지 않고, 쓰는 부분의 모양만 적어 둔다(index.ts가 진짜 SDK를 넘긴다).
type Block = { type: string; text?: string; id?: string; name?: string; input?: unknown }
interface AnthropicMessage {
  content: Block[]
  stop_reason: string | null
  usage: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }
}
export interface AnthropicMessagesClient {
  messages: { create(params: Record<string, unknown>, options?: { timeout?: number; maxRetries?: number }): Promise<AnthropicMessage> }
}

function toMessages(items: Item[]) {
  return items.map(item => {
    if (item.role === 'user') return { role: 'user', content: item.text }
    if (item.role === 'tool') {
      return { role: 'user', content: item.results.map(r => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, ...(r.isError ? { is_error: true } : {}) })) }
    }
    // 같은 회사 모델이 만든 답은 받은 그대로 돌려준다(생각 블록 포함). 다른 회사가 만든 답은 글과 도구 호출만 옮긴다.
    if (item.provider === 'anthropic' && Array.isArray(item.raw)) return { role: 'assistant', content: item.raw }
    return {
      role: 'assistant',
      content: [
        ...(item.text ? [{ type: 'text', text: item.text }] : []),
        ...item.toolCalls.map(c => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input ?? {} })),
      ],
    }
  })
}

const STOP: Record<string, StopKind> = { end_turn: 'end', stop_sequence: 'end', tool_use: 'tool', max_tokens: 'max_tokens', refusal: 'refusal' }

function classify(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined
  if (status === 400 || status === 404 || status === 413 || status === 422) return new ProviderError('bad_request')
  if (status === 401 || status === 403) return new ProviderError('auth')
  if (status === 429) return new ProviderError('rate_limited')
  if (status === 529) return new ProviderError('overloaded')
  const name = typeof error === 'object' && error !== null ? (error as { name?: unknown }).name : undefined
  if (status === undefined && typeof name === 'string' && /timeout/i.test(name)) return new ProviderError('timeout')
  return new ProviderError('unavailable')
}

export function createAnthropicProvider(client: AnthropicMessagesClient): ChatProvider {
  return {
    id: 'anthropic',
    async generate(request) {
      let message: AnthropicMessage
      try {
        message = await client.messages.create({
          model: request.model,
          max_tokens: request.maxTokens,
          system: request.system,
          tools: request.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema })),
          // 강제 도구 호출(any/tool)은 최신 모델에서 400이 난다. auto와 none만 쓴다.
          tool_choice: { type: request.allowTools ? 'auto' : 'none' },
          output_config: { effort: request.effort },
          // 마지막 블록까지 자동 캐시. 안내문·도구 목록은 모든 사용자가 같아서 함께 캐시된다.
          cache_control: { type: 'ephemeral' },
          messages: toMessages(request.items),
          // 재시도는 하지 않는다(끊긴 요청도 과금될 수 있어 장부와 어긋난다).
        }, { timeout: request.timeoutMs, maxRetries: 0 })
      } catch (error) {
        throw classify(error)
      }
      const blocks = Array.isArray(message.content) ? message.content : []
      const stop = STOP[message.stop_reason ?? ''] ?? 'other'
      return {
        stop,
        item: {
          role: 'assistant', provider: 'anthropic', model: request.model,
          text: blocks.filter(b => b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n').trim(),
          toolCalls: blocks.filter(b => b.type === 'tool_use' && typeof b.id === 'string' && typeof b.name === 'string')
            .map(b => ({ id: b.id!, name: b.name!, input: b.input })),
          raw: blocks,
        },
        usage: {
          inputTokens: message.usage?.input_tokens ?? 0,
          outputTokens: message.usage?.output_tokens ?? 0,
          cacheReadTokens: message.usage?.cache_read_input_tokens ?? 0,
          cacheWriteTokens: message.usage?.cache_creation_input_tokens ?? 0,
        },
      }
    },
  }
}
