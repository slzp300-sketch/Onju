import type Anthropic from '@anthropic-ai/sdk';
import { BudgetExceededError, type Ledger } from './budget.ts';
import { costOf, worstCaseCost } from './pricing.ts';
import { SYSTEM_PROMPT } from './prompt.ts';
import { TOOLS, type ToolContext } from './tools.ts';

/** 답 하나(사용자 말 한 번)에 모델을 부르는 최대 횟수. 거절 후 재시도는 없다. */
export const MAX_CALLS_PER_TURN = 3;
export const MAX_TOKENS = 8000;

export interface MessagesClient {
  messages: { create(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> };
}

export interface ToolCallLog {
  name: string;
  input: unknown;
  result: string;
  isError: boolean;
}

export interface TurnResult {
  user: string;
  reply: string;
  toolCalls: ToolCallLog[];
  applied: string[];
  calls: number;
  costUsd: number;
  ms: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  stopReason: string | null;
  note?: string;
  /** 비용 한도에 닿아 멈췄으면 true. 이후 시험은 돌리지 않는다. */
  budgetStop?: boolean;
}

export interface TurnOptions {
  client: MessagesClient;
  model: string;
  effort: 'low' | 'medium' | 'high';
  ledger: Ledger;
  scenarioId: string;
  ctx: ToolContext;
  messages: Anthropic.MessageParam[];
}

/**
 * 사용자 말 한 번에 대한 답을 만든다. 모델이 도구를 부르면 실행해 결과를 돌려주고,
 * 최대 MAX_CALLS_PER_TURN번까지만 부른다. 마지막 호출에서는 도구를 끄고 답만 받는다.
 */
export async function runTurn(opts: TurnOptions, userText: string): Promise<TurnResult> {
  const { client, model, effort, ledger, scenarioId, ctx, messages } = opts;
  ctx.turn += 1;
  messages.push({ role: 'user', content: userText });

  const result: TurnResult = {
    user: userText,
    reply: '',
    toolCalls: [],
    applied: [],
    calls: 0,
    costUsd: 0,
    ms: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    stopReason: null,
  };
  const started = Date.now();

  for (let call = 1; call <= MAX_CALLS_PER_TURN; call++) {
    const last = call === MAX_CALLS_PER_TURN;
    const params: Anthropic.MessageCreateParamsNonStreaming = {
      model,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      tool_choice: last ? { type: 'none' } : { type: 'auto' },
      output_config: { effort },
      cache_control: { type: 'ephemeral' },
      messages,
    };

    const chars = JSON.stringify({ s: params.system, t: params.tools, m: params.messages }).length;
    try {
      ledger.ensureCanSpend(worstCaseCost(model, chars, MAX_TOKENS));
    } catch (error) {
      if (error instanceof BudgetExceededError) {
        result.note = error.message;
        result.budgetStop = true;
        break;
      }
      throw error;
    }

    const response = await client.messages.create(params);
    result.calls++;
    const cost = costOf(model, response.usage);
    ledger.record({ at: new Date().toISOString(), model, scenario: scenarioId, costUsd: cost });
    result.costUsd += cost;
    result.inputTokens += response.usage.input_tokens;
    result.cacheReadTokens += response.usage.cache_read_input_tokens ?? 0;
    result.cacheWriteTokens += response.usage.cache_creation_input_tokens ?? 0;
    result.outputTokens += response.usage.output_tokens;
    result.stopReason = response.stop_reason;

    // 생각 블록까지 그대로 돌려줘야 다음 호출이 이어진다.
    messages.push({ role: 'assistant', content: response.content as Anthropic.ContentBlockParam[] });
    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    if (text) result.reply = result.reply ? `${result.reply}\n\n${text}` : text;

    if (response.stop_reason !== 'tool_use') {
      if (response.stop_reason === 'refusal') result.note = '모델이 답을 거절했습니다(refusal).';
      if (response.stop_reason === 'max_tokens') result.note = '답이 길이 한도에서 잘렸습니다.';
      break;
    }

    const toolUses = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    const toolResults: Anthropic.ToolResultBlockParam[] = toolUses.map((use) => {
      const r = ctx.run(use.name, use.input);
      result.toolCalls.push({ name: use.name, input: use.input, result: r.content, isError: r.isError });
      if (r.applied) result.applied.push(r.applied);
      return { type: 'tool_result', tool_use_id: use.id, content: r.content, ...(r.isError ? { is_error: true } : {}) };
    });
    messages.push({ role: 'user', content: toolResults });
  }

  result.ms = Date.now() - started;
  return result;
}
