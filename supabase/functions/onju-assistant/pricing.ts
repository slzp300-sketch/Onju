// 모델별 가격(USD / 100만 토큰). 출처: https://platform.claude.com/docs/en/about-claude/pricing (2026-12-16 확인)
// cacheWrite는 5분 캐시 쓰기 가격(이 함수는 5분 캐시만 쓴다).
// 가격표에 없는 모델은 쓸 수 없다(비용을 셀 수 없는 모델은 부르지 않는다).
import type { Usage } from './provider.ts'

interface Price { input: number; cacheWrite: number; cacheRead: number; output: number }

const PRICES: Record<string, Price> = {
  'claude-sonnet-5-5': { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  'claude-opus-5-5': { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
}

export const hasPrice = (model: string) => Object.hasOwn(PRICES, model)

/** 다음 호출의 예상 비용: 앞에서 보낸 부분은 캐시 읽기, 새로 붙은 부분은 캐시 쓰기, 출력은 최대치로 본다. */
export function estimateCall(model: string, cachedTokens: number, newTokens: number, maxOutputTokens: number): number {
  return costOf(model, { inputTokens: 0, cacheReadTokens: cachedTokens, cacheWriteTokens: newTokens, outputTokens: maxOutputTokens })
}

export function costOf(model: string, usage: Usage): number {
  const p = PRICES[model]
  if (!p) throw new Error('assistant_price_unavailable')
  return (usage.inputTokens * p.input + usage.cacheWriteTokens * p.cacheWrite + usage.cacheReadTokens * p.cacheRead + usage.outputTokens * p.output) / 1_000_000
}
