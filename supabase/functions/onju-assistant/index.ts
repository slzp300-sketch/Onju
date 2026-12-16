// 온주 AI 비서(본 앱 대화형 홈) — Supabase 에지 함수 진입점.
//
// 권한 경계
// - userDb: 요청한 사용자의 로그인 토큰으로 만든 클라이언트. 사용자 기록(습관·루틴·목표·일기)은 이것으로만 읽는다(RLS 적용).
// - adminDb: service_role. 비서 장부(assistant_* 함수: 대화·제안·사용량)에만 쓴다. createStore 밖으로 내보내지 않는다.
// - 이 함수는 사용자 기록을 쓰지 않는다. 변경은 제안으로만 저장하고, 사용자가 확인하면 앱이 기존 저장 경로로 반영한다.
//
// 필요한 함수 비밀값: ANTHROPIC_API_KEY (그 밖의 설정은 config.ts 참고, 모두 선택).
import Anthropic from 'npm:@anthropic-ai/sdk@1.21.0'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { loadConfig } from './config.ts'
import { handleRequest } from './engine.ts'
import { createAnthropicProvider, type AnthropicMessagesClient } from './provider.ts'
import { createRecordSource, type UserDb } from './records.ts'
import { createStore, type RpcClient } from './store.ts'

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (req: Request) => Response | Promise<Response>): void }

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const MAX_BODY_BYTES = 8192

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })
  try {
    const url = Deno.env.get('SUPABASE_URL'), anonKey = Deno.env.get('SUPABASE_ANON_KEY'), serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
    if (!url || !anonKey || !serviceKey || !apiKey) return json(503, { error: 'assistant_not_configured' })
    const config = loadConfig(name => Deno.env.get(name))

    const authorization = req.headers.get('Authorization') ?? ''
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
    if (!token) return json(401, { error: 'unauthenticated' })
    const quiet = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    const userDb = createClient(url, anonKey, { auth: quiet, global: { headers: { Authorization: `Bearer ${token}` } } })
    const { data: auth, error: authError } = await userDb.auth.getUser(token)
    const userId = auth?.user?.id
    if (authError || !userId) return json(401, { error: 'unauthenticated' })

    const raw = await req.text()
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return json(413, { error: 'request_too_large' })
    let body: unknown
    try { body = JSON.parse(raw) } catch { return json(400, { error: 'invalid_request' }) }

    const adminDb = createClient(url, serviceKey, { auth: quiet })
    const anthropic = new Anthropic({ apiKey, maxRetries: 0, timeout: 60_000 })
    const result = await handleRequest(body, {
      config,
      userId,
      provider: createAnthropicProvider(anthropic as unknown as AnthropicMessagesClient),
      store: createStore(adminDb as unknown as RpcClient, userId),
      records: timeZone => createRecordSource(userDb as unknown as UserDb, userId, timeZone),
      async consentVersion() {
        const { data, error } = await userDb.from('assistant_consents').select('version').eq('user_id', userId).maybeSingle()
        if (error) throw new Error('consent_read_failed')
        return typeof data?.version === 'string' ? data.version : null
      },
      now: () => new Date(),
      log: event => console.log(JSON.stringify(event)),
    })
    return json(result.status, result.body)
  } catch (error) {
    // 예외 내용에는 사용자 글이 섞일 수 있어 그대로 남기지 않는다.
    const code = error instanceof Error && /^[a-z_]+(:[A-Za-z_]+)?$/.test(error.message) ? error.message : 'internal'
    console.error(JSON.stringify({ event: 'assistant_error', error: code }))
    return json(code.startsWith('assistant_config_invalid') ? 503 : 500, { error: code.startsWith('assistant_config_invalid') ? 'assistant_not_configured' : 'internal' })
  }
})
