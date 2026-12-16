// 앱이 AI 비서 서버의 응답과 오류를 읽는 부분을 검사한다. 실제 서버·유료 API를 부르지 않는다.
import { expect, test, vi } from 'vitest';
const rpc = vi.hoisted(() => ({ rpc: vi.fn(), remove: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: rpc.rpc, from: () => ({ delete: () => ({ eq: rpc.remove }) }), functions: { invoke: vi.fn() } } }));
import { ASSISTANT_CONSENT_VERSION, AssistantError, agreeAssistantConsent, fetchAssistantStatus, reportAssistantProposal, resolveAssistantProposal, sendAssistantMessage, withdrawAssistantConsent } from './assistant';

const ok = (data: unknown) => vi.fn(async (body: Record<string, unknown>) => { void body; return { data, error: null }; });
const httpError = (status: number, body: unknown) => async () => ({ data: null, error: { context: new Response(JSON.stringify(body), { status }) } });

test('상태와 답을 읽고, 보낼 때 요청 ID·시간대를 붙인다', async () => {
  expect(await fetchAssistantStatus(ok({ consent: true, consentVersion: 'v1', dailyLimit: 30, remainingToday: 12, deepRemainingToday: 5 })))
    .toEqual({ consent: true, consentVersion: 'v1', dailyLimit: 30, remainingToday: 12, deepRemainingToday: 5 });
  const invoke = ok({ conversationId: 'c1', mode: 'chat', text: '이렇게 바꿔 드릴까요?', proposal: { id: 'p1', lines: ['습관 추가: 스트레칭'], actions: [] } });
  expect(await sendAssistantMessage({ text: '스트레칭 습관 만들어 줘', conversationId: 'c0' }, invoke))
    .toEqual({ conversationId: 'c1', mode: 'chat', text: '이렇게 바꿔 드릴까요?', proposal: { id: 'p1', lines: ['습관 추가: 스트레칭'] } });
  const sent = invoke.mock.calls[0][0];
  expect(sent).toMatchObject({ type: 'message', text: '스트레칭 습관 만들어 줘', mode: 'chat', conversationId: 'c0' });
  expect(sent.requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(typeof sent.timeZone).toBe('string');
  const retry = ok({ conversationId: 'c1', mode: 'deep', text: '답', proposal: null });
  await sendAssistantMessage({ text: '다시', mode: 'deep', requestId: 'same-id' }, retry);
  expect(retry.mock.calls[0][0]).toMatchObject({ requestId: 'same-id', mode: 'deep' });
  expect(retry.mock.calls[0][0]).not.toHaveProperty('conversationId');
});

test('서버 오류는 코드와 안내문으로, 연결 실패는 network로 알린다', async () => {
  const limit = await sendAssistantMessage({ text: '안녕' }, httpError(429, { error: 'daily_limit', message: '내일 다시 이야기해요' })).catch(e => e);
  expect(limit).toBeInstanceOf(AssistantError);
  expect(limit).toMatchObject({ code: 'daily_limit', status: 429, message: '내일 다시 이야기해요' });
  const consent = await fetchAssistantStatus(httpError(403, { error: 'consent_required', consentVersion: 'v2' })).catch(e => e);
  expect(consent).toMatchObject({ code: 'consent_required', details: { consentVersion: 'v2' } });
  expect(await sendAssistantMessage({ text: '안녕' }, httpError(500, 'boom')).catch(e => e)).toMatchObject({ code: 'server', status: 500 });
  expect(await sendAssistantMessage({ text: '안녕' }, async () => ({ data: null, error: new Error('fetch failed') })).catch(e => e)).toMatchObject({ code: 'network' });
  expect(await sendAssistantMessage({ text: '안녕' }, async () => { throw new Error('offline'); }).catch(e => e)).toMatchObject({ code: 'network' });
  expect(await sendAssistantMessage({ text: '안녕' }, ok({ text: 1 })).catch(e => e)).toMatchObject({ code: 'invalid_response' });
});

test('승인 결과의 변경 목록을 돌려주고, 거절·알림은 내용 없이 끝난다', async () => {
  const actions = [{ type: 'archive_practice', target: 'habit', id: 'h1', title: '물 마시기' }];
  expect(await resolveAssistantProposal('p1', 'accept', ok({ status: 'accepted', actions, lines: ['보관: 물 마시기'] }))).toEqual({ actions, lines: ['보관: 물 마시기'], alreadyAccepted: false });
  // 승인 응답이 끊겨 다시 보냈을 때는 같은 목록이 다시 왔다는 표시가 붙는다.
  expect((await resolveAssistantProposal('p1', 'accept', ok({ status: 'accepted', alreadyAccepted: true, actions, lines: [] }))).alreadyAccepted).toBe(true);
  expect(await resolveAssistantProposal('p1', 'decline', ok({ status: 'declined' }))).toEqual({ actions: [], lines: [], alreadyAccepted: false });
  expect(await resolveAssistantProposal('p1', 'accept', httpError(409, { error: 'proposal_not_pending', status: 'accepted' })).catch(e => e)).toMatchObject({ code: 'proposal_not_pending' });
  const report = ok({ status: 'undone' });
  await reportAssistantProposal('p1', 'undone', report);
  expect(report.mock.calls[0][0]).toEqual({ type: 'report', proposalId: 'p1', result: 'undone' });
});

test('동의와 동의 철회는 로그인한 사용자 본인의 RPC로만 한다', async () => {
  rpc.rpc.mockResolvedValue({ error: null }); rpc.remove.mockResolvedValue({ error: null });
  await agreeAssistantConsent(ASSISTANT_CONSENT_VERSION);
  expect(rpc.rpc).toHaveBeenCalledWith('assistant_set_consent', { p_version: ASSISTANT_CONSENT_VERSION });
  // 서버가 요구하는 안내문 버전이 이 앱이 보여 준 것과 다르면 동의를 기록하지 않는다.
  rpc.rpc.mockClear();
  await expect(agreeAssistantConsent('2099-new')).rejects.toMatchObject({ code: 'consent_outdated' });
  expect(rpc.rpc).not.toHaveBeenCalled();
  await withdrawAssistantConsent('A');
  expect(rpc.remove).toHaveBeenCalledWith('user_id', 'A');
  expect(rpc.rpc).toHaveBeenLastCalledWith('assistant_delete_my_history');
  rpc.rpc.mockResolvedValue({ error: { message: 'x' } });
  await expect(agreeAssistantConsent(ASSISTANT_CONSENT_VERSION)).rejects.toMatchObject({ code: 'consent_failed' });
});
