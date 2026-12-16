// 설정값. 모두 함수 비밀값(환경 변수)으로 바꿀 수 있다. 여기 적힌 기본값은 "제안값"이다(PR 설명 참고).
import { hasPrice } from './pricing.ts'
import type { Effort } from './provider.ts'

export type Mode = 'chat' | 'deep'
export interface ModeConfig { model: string; effort: Effort; maxTokens: number; turnCostCapUsd: number }
export interface AssistantConfig {
  enabled: boolean
  provider: 'anthropic'
  modes: Record<Mode, ModeConfig>
  /** 한 사람이 하루에 보낼 수 있는 말 수(한국 날짜 기준). */
  dailyTurnLimit: number
  /** 그중 깊은 대화(비싼 모델)로 보낼 수 있는 말 수. */
  deepDailyTurnLimit: number
  /** 모든 사용자를 합친 하루 비용 한도(USD). 넘으면 그날은 모두에게 쉬어 간다고 안내한다. */
  globalDailyUsdCap: number
  /** 한 사람이 하루에 쓸 수 있는 비용 한도(USD). 넘으면 그 사람만 내일 다시. */
  userDailyUsdCap: number
  /** 비어 있지 않으면 여기 적힌 사용자 id만 쓸 수 있다(출시 전 시험용). */
  allowedUsers: string[]
  /** 답 하나에 쓸 수 있는 전체 시간(ms). 에지 함수 응답 제한(150초)보다 짧게 둔다. */
  turnDeadlineMs: number
  /** 사용자가 동의해야 하는 안내 버전. 처리방침이 바뀌면 올린다. */
  consentVersion: string
  /** 대화 내용 보관 기간(일). */
  retentionDays: number
  /** 답 하나에 모델을 부르는 최대 횟수. */
  maxCallsPerTurn: number
  /** 한 대화가 이 길이를 넘으면 새 대화로 넘어간다. */
  maxConversationItems: number
  maxConversationInputTokens: number
  /** 모델에 보내는 대화 기록의 최대 글자 수. 넘으면 부르지 않는다. */
  maxRequestChars: number
  maxUserTextChars: number
}

const EFFORTS: Effort[] = ['low', 'medium', 'high']

export function loadConfig(env: (name: string) => string | undefined): AssistantConfig {
  const text = (name: string, fallback: string) => env(name)?.trim() || fallback
  const number = (name: string, fallback: number, min: number, max: number) => {
    const raw = env(name)?.trim()
    if (!raw) return fallback
    const value = Number(raw)
    if (!Number.isFinite(value) || value < min || value > max) throw new Error(`assistant_config_invalid:${name}`)
    return value
  }
  const whole = (name: string, fallback: number, min: number, max: number) => {
    const value = number(name, fallback, min, max)
    if (!Number.isInteger(value)) throw new Error(`assistant_config_invalid:${name}`)
    return value
  }
  const mode = (prefix: string, model: string, effort: Effort, cap: number): ModeConfig => {
    const config = {
      model: text(`${prefix}_MODEL`, model),
      effort: text(`${prefix}_EFFORT`, effort) as Effort,
      maxTokens: whole(`${prefix}_MAX_TOKENS`, 4000, 500, 16000),
      turnCostCapUsd: number(`${prefix}_TURN_USD_CAP`, cap, 0.01, 5),
    }
    if (!hasPrice(config.model)) throw new Error(`assistant_config_invalid:${prefix}_MODEL`)
    if (!EFFORTS.includes(config.effort)) throw new Error(`assistant_config_invalid:${prefix}_EFFORT`)
    return config
  }
  return {
    // 기본은 꺼짐. 화면과 동의 화면이 나갈 때 사용자가 켠다(켜기 전에는 가입자가 함수를 직접 불러도 유료 API를 쓰지 못한다).
    enabled: text('ONJU_ASSISTANT_ENABLED', 'off') === 'on',
    provider: 'anthropic',
    modes: {
      // 평소 대화: Sonnet 5.5, 깊은 대화(주간 돌아보기·목표 설계): Opus 5.5. 한 대화 중에는 바꾸지 않는다.
      chat: mode('ONJU_ASSISTANT_CHAT', 'claude-sonnet-5-5', 'low', 0.15),
      deep: mode('ONJU_ASSISTANT_DEEP', 'claude-opus-5-5', 'medium', 0.5),
    },
    dailyTurnLimit: whole('ONJU_ASSISTANT_DAILY_LIMIT', 30, 1, 500),
    deepDailyTurnLimit: whole('ONJU_ASSISTANT_DEEP_DAILY_LIMIT', 5, 0, 500),
    globalDailyUsdCap: number('ONJU_ASSISTANT_GLOBAL_DAILY_USD', 5, 0, 10000),
    userDailyUsdCap: number('ONJU_ASSISTANT_USER_DAILY_USD', 1, 0, 10000),
    allowedUsers: text('ONJU_ASSISTANT_ALLOWED_USERS', '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean),
    turnDeadlineMs: 100_000,
    consentVersion: text('ONJU_ASSISTANT_CONSENT_VERSION', '2026-12-draft'),
    retentionDays: whole('ONJU_ASSISTANT_RETENTION_DAYS', 30, 1, 365),
    maxCallsPerTurn: 4,
    maxConversationItems: 160,
    maxConversationInputTokens: 30000,
    maxRequestChars: 120000,
    maxUserTextChars: 1000,
  }
}
