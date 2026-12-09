// 모델별 가격 (USD / 100만 토큰). 출처: https://platform.claude.com/docs/en/about-claude/pricing (2026-12-09 확인)
// cacheWrite는 5분 캐시 쓰기 가격이다. 이 도구는 5분 캐시만 쓴다.
export interface Price {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export const PRICES: Record<string, Price> = {
  'claude-opus-5-5': { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
  'claude-sonnet-5-5': { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  // Haiku 5.5는 프롬프트 10만 토큰 이하 가격. 넘으면 아래의 비싼 가격을 쓴다.
  'claude-haiku-5-5': { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 },
};

const HAIKU_LONG: Price = { input: 0.5, cacheWrite: 0.625, cacheRead: 0.05, output: 2.5 };

export interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export function priceFor(model: string, promptTokens = 0): Price {
  const price = PRICES[model];
  if (!price) throw new Error(`가격표에 없는 모델입니다: ${model}`);
  if (model === 'claude-haiku-5-5' && promptTokens > 100_000) return HAIKU_LONG;
  return price;
}

/** 응답 usage로 실제 비용(USD)을 계산한다. */
export function costOf(model: string, usage: UsageLike): number {
  const write = usage.cache_creation_input_tokens ?? 0;
  const read = usage.cache_read_input_tokens ?? 0;
  const prompt = usage.input_tokens + write + read;
  const p = priceFor(model, prompt);
  return (
    (usage.input_tokens * p.input + write * p.cacheWrite + read * p.cacheRead + usage.output_tokens * p.output) /
    1_000_000
  );
}

/**
 * 호출 전에 쓰는 보수적인 최대 비용 추정.
 * 입력은 글자 수를 토큰 수로 보고(한국어·JSON 모두 실제보다 크게 잡힌다) 전부 캐시 쓰기 가격으로,
 * 출력은 max_tokens를 모두 쓴다고 가정한다.
 */
export function worstCaseCost(model: string, requestChars: number, maxTokens: number): number {
  const p = priceFor(model, requestChars);
  return (requestChars * Math.max(p.input, p.cacheWrite) + maxTokens * p.output) / 1_000_000;
}
