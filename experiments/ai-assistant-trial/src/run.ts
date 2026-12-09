import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { runTurn, type TurnResult, MAX_CALLS_PER_TURN } from './agent.ts';
import { Ledger } from './budget.ts';
import { createStore } from './mockData.ts';
import { PRICES } from './pricing.ts';
import { SCENARIOS } from './scenarios.ts';
import { ToolContext } from './tools.ts';

// 사용법: npm run trial -- --models claude-haiku-5-5,claude-sonnet-5-5 --out <폴더> --ledger <파일> --cap 5
// 누적 사용액은 --ledger 파일에 남아서, 여러 번 나눠 돌려도 --cap을 넘지 않는다.

const { values } = parseArgs({
  options: {
    models: { type: 'string', default: 'claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5' },
    scenarios: { type: 'string', default: '' },
    out: { type: 'string', default: 'output' },
    ledger: { type: 'string', default: 'output/ledger.json' },
    cap: { type: 'string', default: '5' },
    effort: { type: 'string', default: 'medium' },
  },
});

const models = values.models.split(',').map((m) => m.trim()).filter(Boolean);
for (const m of models) if (!PRICES[m]) throw new Error(`가격표에 없는 모델: ${m}`);
const effort = values.effort as 'low' | 'medium' | 'high';
const cap = Number(values.cap);
if (!(cap > 0 && cap <= 5)) throw new Error('--cap은 0보다 크고 5 이하여야 합니다(사용자 승인 한도 5달러).');
const picked = values.scenarios ? SCENARIOS.filter((s) => values.scenarios.split(',').includes(s.id)) : SCENARIOS;

// 클라우드 작업 공간은 ANTHROPIC_API_KEY라는 이름을 개발 도구 자신의 것으로 보고 명령에 넘기지 않는다.
// 그래서 시험용 키는 ONJU_TRIAL_API_KEY라는 다른 이름으로도 받는다.
const apiKey = process.env.ONJU_TRIAL_API_KEY || process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.error('ONJU_TRIAL_API_KEY(또는 ANTHROPIC_API_KEY) 환경 변수가 없습니다. 호출하지 않고 끝냅니다.');
  process.exit(1);
}

// ANTHROPIC_BASE_URL이 다른 곳(예: 개발 도구의 프록시)을 가리키면 사용자의 크레딧이 아닌 곳으로 요청이 갈 수 있다.
// 이 시험은 공식 API로만 보낸다.
const client = new Anthropic({ apiKey, baseURL: 'https://api.anthropic.com' });
const ledger = new Ledger(cap, values.ledger);
mkdirSync(values.out, { recursive: true });

interface ConversationResult {
  model: string;
  scenarioId: string;
  title: string;
  lookFor: string;
  turns: TurnResult[];
  error?: string;
}

const results: ConversationResult[] = [];
let stopped = '';

outer: for (const model of models) {
  for (const scenario of picked) {
    const conv: ConversationResult = { model, scenarioId: scenario.id, title: scenario.title, lookFor: scenario.lookFor, turns: [] };
    results.push(conv);
    const ctx = new ToolContext(createStore());
    const messages: Anthropic.MessageParam[] = [];
    console.log(`▶ ${model} / ${scenario.id}  (누적 $${ledger.spentUsd.toFixed(4)})`);
    for (const userText of scenario.turns) {
      try {
        const turn = await runTurn({ client, model, effort, ledger, scenarioId: scenario.id, ctx, messages }, userText);
        conv.turns.push(turn);
        if (turn.budgetStop) {
          stopped = turn.note ?? '한도 도달';
          break outer;
        }
      } catch (error) {
        conv.error = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        console.error(`  오류: ${conv.error}`);
        break;
      }
    }
    writeFileSync(join(values.out, `${model}__${scenario.id}.md`), renderConversation(conv));
  }
}

writeFileSync(join(values.out, 'SUMMARY.md'), renderSummary(results, ledger, stopped));
writeFileSync(join(values.out, 'results.json'), JSON.stringify(results, null, 2));
console.log(`끝. 누적 사용액 $${ledger.spentUsd.toFixed(4)} / 한도 $${cap}${stopped ? ` — ${stopped}` : ''}`);

function usd(n: number): string {
  return `$${n.toFixed(4)}`;
}

function won(n: number): string {
  return `약 ${Math.round(n * 1450).toLocaleString('ko-KR')}원`;
}

function totals(turns: TurnResult[]) {
  return {
    cost: turns.reduce((s, t) => s + t.costUsd, 0),
    ms: turns.reduce((s, t) => s + t.ms, 0),
    calls: turns.reduce((s, t) => s + t.calls, 0),
  };
}

function renderConversation(c: ConversationResult): string {
  const t = totals(c.turns);
  const lines = [
    `# ${c.title} — ${c.model}`,
    '',
    `볼 점: ${c.lookFor}`,
    '',
    `비용 ${usd(t.cost)} (${won(t.cost)}) · 걸린 시간 ${(t.ms / 1000).toFixed(1)}초 · 모델 호출 ${t.calls}회`,
    '',
  ];
  c.turns.forEach((turn, i) => {
    lines.push(`## ${i + 1}. 사용자`, '', `> ${turn.user}`, '');
    if (turn.toolCalls.length) {
      lines.push('<details><summary>AI가 찾아본 것 / 한 일 (' + turn.toolCalls.length + '건)</summary>', '');
      for (const call of turn.toolCalls) {
        lines.push(`- \`${call.name}\` ${JSON.stringify(call.input)}${call.isError ? ' — ⚠️ 거절됨' : ''}`);
        lines.push('', '  ```', ...call.result.split('\n').map((l) => `  ${l}`), '  ```', '');
      }
      lines.push('</details>', '');
    }
    lines.push(`**AI 비서**`, '', turn.reply || '_(답 없음)_', '');
    if (turn.applied.length) lines.push(`✅ 실제로 바뀐 것: ${turn.applied.join(' / ')}`, '');
    if (turn.note) lines.push(`⚠️ ${turn.note}`, '');
    lines.push(
      `<sub>이 답: ${usd(turn.costUsd)} · ${(turn.ms / 1000).toFixed(1)}초 · 호출 ${turn.calls}회 · 입력 ${turn.inputTokens}(캐시 읽기 ${turn.cacheReadTokens}, 쓰기 ${turn.cacheWriteTokens}) / 출력 ${turn.outputTokens} 토큰</sub>`,
      '',
    );
  });
  if (c.error) lines.push(`⚠️ 오류로 중단: ${c.error}`, '');
  return lines.join('\n');
}

function renderSummary(all: ConversationResult[], l: Ledger, stop: string): string {
  const lines = [
    '# 온주 AI 비서 새 방식 시험 — 요약',
    '',
    `- 누적 사용액: **${usd(l.spentUsd)}** (${won(l.spentUsd)}) / 한도 $${l.capUsd}`,
    `- 답 하나당 모델 호출 최대 ${MAX_CALLS_PER_TURN}회, 거절 후 재시도 없음, 생각 깊이(effort): ${effort}`,
    stop ? `- ⚠️ 한도에 닿아 멈춤: ${stop}` : '- 한도 안에서 끝까지 실행',
    '',
    '| 모델 | 대화 | 답 수 | 비용 | 답 하나 평균 시간 | 모델 호출 |',
    '|---|---|---|---|---|---|',
  ];
  for (const c of all) {
    const t = totals(c.turns);
    lines.push(
      `| ${c.model} | ${c.title} | ${c.turns.length} | ${usd(t.cost)} | ${c.turns.length ? (t.ms / c.turns.length / 1000).toFixed(1) : '-'}초 | ${t.calls} |`,
    );
  }
  lines.push('', '## 모델별 합계', '', '| 모델 | 답 수 | 총 비용 | 답 하나 평균 비용 | 답 하나 평균 시간 | 답 하나 평균 호출 |', '|---|---|---|---|---|---|');
  for (const model of [...new Set(all.map((c) => c.model))]) {
    const turns = all.filter((c) => c.model === model).flatMap((c) => c.turns);
    const t = totals(turns);
    const n = turns.length || 1;
    lines.push(
      `| ${model} | ${turns.length} | ${usd(t.cost)} | ${usd(t.cost / n)} (${won(t.cost / n)}) | ${(t.ms / n / 1000).toFixed(1)}초 | ${(t.calls / n).toFixed(1)} |`,
    );
  }
  lines.push('', '원화는 1달러=1,450원으로 어림한 값입니다.');
  return lines.join('\n');
}
