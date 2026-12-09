import assert from 'node:assert/strict';
import { test } from 'node:test';
import type Anthropic from '@anthropic-ai/sdk';
import { MAX_CALLS_PER_TURN, runTurn, type MessagesClient } from '../src/agent.ts';
import { Ledger } from '../src/budget.ts';
import { createStore } from '../src/mockData.ts';
import { costOf } from '../src/pricing.ts';
import { ToolContext, toFrequency } from '../src/tools.ts';

const usage = { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

function message(content: unknown[], stop: Anthropic.Message['stop_reason']): Anthropic.Message {
  return { id: 'msg', type: 'message', role: 'assistant', model: 'x', content, stop_reason: stop, usage } as unknown as Anthropic.Message;
}

/** 정해 둔 응답을 차례로 돌려주는 가짜 클라이언트. 실제 API를 부르지 않는다. */
function fakeClient(responses: Anthropic.Message[]) {
  const calls: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const client: MessagesClient = {
    messages: {
      async create(params) {
        calls.push(structuredClone(params));
        const next = responses.shift();
        if (!next) throw new Error('응답이 더 없습니다');
        return next;
      },
    },
  };
  return { client, calls };
}

test('비용 계산은 공식 가격표를 따른다', () => {
  // Sonnet 5.5: 입력 $2, 캐시쓰기 $2.5, 캐시읽기 $0.1, 출력 $10 (100만 토큰당)
  const c = costOf('claude-sonnet-5-5', {
    input_tokens: 1_000_000,
    output_tokens: 1_000_000,
    cache_creation_input_tokens: 1_000_000,
    cache_read_input_tokens: 1_000_000,
  });
  assert.equal(c.toFixed(4), (2 + 10 + 2.5 + 0.1).toFixed(4));
  assert.throws(() => costOf('claude-unknown', usage));
});

test('한도를 넘을 호출은 보내지 않는다', async () => {
  const ledger = new Ledger(0.001, null);
  const { client, calls } = fakeClient([message([{ type: 'text', text: 'hi' }], 'end_turn')]);
  const ctx = new ToolContext(createStore());
  const turn = await runTurn(
    { client, model: 'claude-opus-5-5', effort: 'medium', ledger, scenarioId: 't', ctx, messages: [] },
    '안녕',
  );
  assert.equal(calls.length, 0);
  assert.equal(turn.budgetStop, true);
  assert.equal(ledger.spentUsd, 0);
});

test('답 하나에 모델 호출은 최대 3번이고 마지막엔 도구를 끈다', async () => {
  const toolUse = (id: string) =>
    message([{ type: 'tool_use', id, name: 'get_summary', input: {} }], 'tool_use');
  const { client, calls } = fakeClient([toolUse('a'), toolUse('b'), message([{ type: 'text', text: '답' }], 'end_turn')]);
  const ledger = new Ledger(5, null);
  const ctx = new ToolContext(createStore());
  const turn = await runTurn(
    { client, model: 'claude-haiku-5-5', effort: 'medium', ledger, scenarioId: 't', ctx, messages: [] },
    '요약해 줘',
  );
  assert.equal(calls.length, MAX_CALLS_PER_TURN);
  assert.deepEqual(calls[0].tool_choice, { type: 'auto' });
  assert.deepEqual(calls[2].tool_choice, { type: 'none' });
  assert.equal(turn.reply, '답');
  assert.equal(turn.toolCalls.length, 2);
  assert.ok(ledger.spentUsd > 0);
});

test('제안은 사용자가 다음 말에서 확인해야 반영된다', () => {
  const ctx = new ToolContext(createStore());
  ctx.turn = 1;
  const before = ctx.store.practices.length;
  const proposed = ctx.run('propose_change', { action: 'create_habit', title: '비타민 먹기', emoji: '💊', days: [], when: '아침' });
  assert.equal(proposed.isError, false);
  assert.equal(ctx.store.practices.length, before);

  const sameTurn = ctx.run('apply_change', { proposal_id: 'p-1' });
  assert.equal(sameTurn.isError, true);
  assert.equal(ctx.store.practices.length, before);

  ctx.turn = 2;
  const applied = ctx.run('apply_change', { proposal_id: 'p-1' });
  assert.equal(applied.isError, false);
  assert.equal(ctx.store.practices.length, before + 1);
  assert.equal(ctx.run('apply_change', { proposal_id: 'p-1' }).isError, true); // 두 번 반영하지 않는다
});

test('삭제는 할 수 없고 보관만 제안할 수 있다', () => {
  const ctx = new ToolContext(createStore());
  assert.equal(ctx.run('propose_change', { action: 'delete_practice', practice_id: 'h-english' }).isError, true);
  ctx.turn = 1;
  assert.equal(ctx.run('propose_change', { action: 'archive_practice', practice_id: 'h-english' }).isError, false);
  ctx.turn = 2;
  ctx.run('apply_change', { proposal_id: 'p-1' });
  const english = ctx.store.practices.find((p) => p.id === 'h-english');
  assert.equal(english?.archived, true);
  assert.ok(ctx.store.logs.some((l) => l.practiceId === 'h-english')); // 지난 기록은 남는다
});

test('조회 도구는 기간을 제한하고 기록을 돌려준다', () => {
  const ctx = new ToolContext(createStore());
  assert.equal(ctx.run('get_records', { from: '2026-10-01', to: '2026-12-08' }).isError, true);
  const r = ctx.run('get_records', { from: '2026-12-01', to: '2026-12-08', practice_ids: ['h-run'] });
  assert.equal(r.isError, false);
  assert.match(r.content, /12-02\(수\)✗/);
  assert.match(ctx.run('get_stats', { from: '2026-11-09', to: '2026-12-09' }).content, /h-english/);
});

test('요일 배열을 앱의 반복 규칙으로 바꾼다', () => {
  assert.equal(toFrequency([1, 2, 3, 4, 5]), 'weekdays');
  assert.equal(toFrequency([0, 6]), 'weekends');
  assert.equal(toFrequency([]), 'daily');
  assert.deepEqual(toFrequency([5, 1, 1]), [1, 5]);
});
