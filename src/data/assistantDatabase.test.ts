// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import assistant from '../../supabase/migrations/202612160001_onju_assistant.sql?raw';

const db = new PGlite();
const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

async function as(role: 'authenticated' | 'service_role' | 'anon', user: string | null, sql: string, args: unknown[] = []) {
  await db.exec(`begin; set local role ${role};`);
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [user ?? '']);
    const result = await db.query<Record<string, unknown>>(sql, args);
    await db.exec('commit');
    return result.rows;
  } catch (error) { await db.exec('rollback'); throw error; }
}
const service = (sql: string, args: unknown[] = []) => as('service_role', null, sql, args);
const begin = async (user: string, request: string, mode = 'chat', limit = 3, deepLimit = 1, cap = 5, reserve = 0.15) =>
  (await service('select assistant_begin_turn($1,$2,$3,$4,$5,$6,$7,30) as r', [user, request, mode, limit, deepLimit, cap, reserve]))[0].r as Record<string, unknown>;
const finish = (user: string, turn: unknown, status = 'done', cost = 0.01, response: unknown = { text: '답' }) =>
  service('select assistant_finish_turn($1,$2,$3,null,$4,1,10,0,0,5,$5,$6,null)', [user, turn, status, 'claude-sonnet-5-5', cost, JSON.stringify(response)]);
const open = async (user: string, conversation: string | null, mode = 'chat', version = 'v1', maxItems = 100) =>
  (await service("select assistant_open_conversation($1,$2,$3,'anthropic','sonnet','opus',$4,$5,30000,'취소 알림') as r", [user, conversation, mode, version, maxItems]))[0].r as Record<string, unknown>;
const append = (user: string, conversation: unknown, items: unknown[], delivered = false) =>
  service('select assistant_append_items($1,$2,$3,null,$4)', [user, conversation, JSON.stringify(items), delivered]);
const propose = async (user: string, conversation: unknown) =>
  (await service("select assistant_create_proposal($1,$2,null,$3,$4) as r", [user, conversation, JSON.stringify([{ type: 'archive_practice' }]), JSON.stringify(['보관'])]))[0].r as string;
const resolve = async (user: string, proposal: string, decision = 'accepted', maxAge = 30) =>
  (await service('select assistant_resolve_proposal($1,$2,$3,$4,$5) as r', [user, proposal, decision, `${decision} 알림`, maxAge]))[0].r as Record<string, unknown>;

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;`);
  await db.exec(assistant);
}, 20000);
afterAll(async () => db.close());
beforeEach(async () => {
  await db.exec('truncate auth.users cascade');
  for (const user of [a, b]) await db.query('insert into auth.users(id,email) values($1,$2)', [user, `${user[0]}@example.test`]);
});

test('로그인 사용자는 장부 테이블과 서버 전용 함수에 직접 닿을 수 없다', async () => {
  const conversation = (await open(a, null)).conversation_id;
  await append(a, conversation, [{ role: 'user', text: '가짜 대화' }]);
  for (const table of ['assistant_conversations', 'assistant_items', 'assistant_turns', 'assistant_proposals']) {
    await expect(as('authenticated', a, `select * from ${table}`)).rejects.toThrow(/permission denied/);
    await expect(as('anon', null, `select * from ${table}`)).rejects.toThrow(/permission denied/);
  }
  await expect(as('authenticated', a, "insert into assistant_turns(user_id,request_id,mode,day) values($1,$2,'chat',current_date)", [a, id(1)])).rejects.toThrow(/permission denied/);
  await expect(as('authenticated', a, 'select assistant_begin_turn($1,$2,$3,999,999,999,0,30)', [a, id(1), 'chat'])).rejects.toThrow(/permission denied/);
  await expect(as('authenticated', a, 'select assistant_usage_today($1)', [b])).rejects.toThrow(/permission denied/);
  await expect(as('authenticated', a, "select assistant_open_conversation($1,null,'chat','anthropic','s','o','v1',10,10,'')", [b])).rejects.toThrow(/permission denied/);
  await expect(as('authenticated', a, 'select assistant_resolve_proposal($1,$2,$3,$4,30)', [a, id(1), 'accepted', ''])).rejects.toThrow(/permission denied/);
  await expect(as('anon', null, "select assistant_set_consent('v1')")).rejects.toThrow(/permission denied/);
});

test('동의는 본인만 남기고 읽고 철회하며 시각은 서버가 적는다', async () => {
  await as('authenticated', a, "select assistant_set_consent('v1')");
  await expect(as('authenticated', a, "insert into assistant_consents(user_id,version) values($1,'v9')", [b])).rejects.toThrow(/permission denied/);
  await expect(as('authenticated', a, "update assistant_consents set version='v9'")).rejects.toThrow(/permission denied/);
  expect(await as('authenticated', a, 'select version from assistant_consents')).toEqual([{ version: 'v1' }]);
  expect(await as('authenticated', b, 'select version from assistant_consents')).toEqual([]);
  await as('authenticated', a, "select assistant_set_consent('v2')");
  expect(await as('authenticated', a, 'select version from assistant_consents')).toEqual([{ version: 'v2' }]);
  await as('authenticated', b, 'delete from assistant_consents');
  expect(await as('authenticated', a, 'select count(*)::int as n from assistant_consents')).toEqual([{ n: 1 }]);
  await as('authenticated', a, 'delete from assistant_consents');
  expect((await db.query('select count(*)::int as n from assistant_consents')).rows).toEqual([{ n: 0 }]);
});

test('하루 한도, 깊은 대화 한도, 동시 요청, 같은 요청 재전송을 서버가 판정한다', async () => {
  const first = await begin(a, id(1));
  expect(first).toMatchObject({ status: 'ok', used: 1, limit: 3 });
  expect(await begin(a, id(2))).toEqual({ status: 'busy' });
  expect(await begin(a, id(1))).toMatchObject({ status: 'duplicate', turn_status: 'running' });
  await finish(a, first.turn_id);
  expect(await begin(a, id(1))).toMatchObject({ status: 'duplicate', turn_status: 'done', response: { text: '답' } });
  await expect(finish(a, first.turn_id)).rejects.toThrow('turn not running');

  const deep = await begin(a, id(3), 'deep');
  await expect(finish(b, deep.turn_id)).rejects.toThrow('turn not running');
  await finish(a, deep.turn_id);
  expect(await begin(a, id(4), 'deep')).toMatchObject({ status: 'deep_limit' });
  // 모델을 부르기 전에 실패한(비용 0) 차례는 한도에서 빼고, 비용이 든 실패는 센다.
  await finish(a, (await begin(a, id(5))).turn_id, 'failed', 0, null);
  await finish(a, (await begin(a, id(6))).turn_id, 'failed', 0.02, null);
  expect(await begin(a, id(7))).toMatchObject({ status: 'daily_limit', used: 3 });
  expect((await service('select assistant_usage_today($1) as r', [a]))[0].r).toEqual({ used: 3, deep_used: 1 });
  // 다른 사용자의 한도는 따로다.
  expect(await begin(b, id(1))).toMatchObject({ status: 'ok', used: 1 });
});

test('전체 하루 비용 한도는 진행 중인 차례의 예상 비용까지 합쳐 막는다', async () => {
  const first = await begin(a, id(1), 'chat', 30, 5, 0.25, 0.15);
  expect(await begin(b, id(2), 'chat', 30, 5, 0.25, 0.15)).toEqual({ status: 'budget' });
  await finish(a, first.turn_id, 'done', 0.01);
  const second = await begin(b, id(3), 'chat', 30, 5, 0.25, 0.15);
  expect(second.status).toBe('ok');
  await finish(b, second.turn_id, 'done', 0.2);
  expect(await begin(a, id(4), 'chat', 30, 5, 0.25, 0.15)).toEqual({ status: 'budget' });
});

test('멈춘 차례는 시간이 지나면 실패로 정리되고 잡아 둔 비용은 쓴 것으로 남는다', async () => {
  const stuck = await begin(a, id(1));
  await db.query("update assistant_turns set started_at = now() - interval '4 minutes' where id = $1", [stuck.turn_id]);
  expect(await begin(a, id(2))).toMatchObject({ status: 'ok', used: 2 });
  expect((await db.query('select status,error,cost_usd::float as cost from assistant_turns where id=$1', [stuck.turn_id])).rows)
    .toEqual([{ status: 'failed', error: 'timeout', cost: 0.15 }]);
});

test('대화는 덧붙이기만 하고 본인 것만 이어지며 조건이 바뀌면 새 대화가 된다', async () => {
  const first = await open(a, null);
  expect(first).toMatchObject({ created: true, mode: 'chat', model: 'sonnet', items: [], notes: [] });
  await append(a, first.conversation_id, [{ role: 'user', text: '하나' }, { role: 'assistant', text: '둘' }]);
  await append(a, first.conversation_id, [{ role: 'user', text: '셋' }]);
  expect((await open(a, first.conversation_id as string)).items).toEqual([{ role: 'user', text: '하나' }, { role: 'assistant', text: '둘' }, { role: 'user', text: '셋' }]);
  await expect(append(b, first.conversation_id, [{ role: 'user', text: '남의 대화' }])).rejects.toThrow('conversation not open');
  // 다른 사용자가 id를 알아도 그 대화를 이어받지 못하고 자기 새 대화가 생긴다.
  const other = await open(b, first.conversation_id as string);
  expect(other).toMatchObject({ created: true, items: [] });
  expect(other.conversation_id).not.toBe(first.conversation_id);
  // 안내문 버전, 대화 종류, 길이가 달라지면 새 대화.
  for (const next of [await open(a, first.conversation_id as string, 'chat', 'v2'), await open(a, null, 'deep'), ]) expect(next).toMatchObject({ created: true, items: [] });
  const deep = await open(a, null, 'deep');
  expect(deep).toMatchObject({ mode: 'deep', model: 'opus' });
  expect(await open(a, deep.conversation_id as string, 'chat')).toMatchObject({ created: true, mode: 'chat' });
  const long = await open(a, null);
  await append(a, long.conversation_id, [{ role: 'user', text: '1' }, { role: 'user', text: '2' }]);
  expect(await open(a, long.conversation_id as string, 'chat', 'v1', 2)).toMatchObject({ created: true });
  expect((await db.query('select count(*)::int as n from assistant_conversations where user_id=$1 and closed_at is null', [a])).rows).toEqual([{ n: 1 }]);
  await expect(append(a, long.conversation_id, [{ role: 'user', text: '닫힌 대화' }])).rejects.toThrow('conversation not open');
});

test('제안은 대기 중일 때 한 번만 결정되고 본인만 결정할 수 있다', async () => {
  const conversation = (await open(a, null)).conversation_id as string;
  const proposal = await propose(a, conversation);
  expect(await resolve(b, proposal)).toEqual({ status: 'not_found' });
  expect(await resolve(a, proposal)).toMatchObject({ status: 'accepted', changed: true, actions: [{ type: 'archive_practice' }], lines: ['보관'] });
  expect(await resolve(a, proposal)).toEqual({ status: 'accepted', changed: false });
  expect(await resolve(a, proposal, 'declined')).toEqual({ status: 'accepted', changed: false });
  const report = async (user: string, result: string) => (await service('select assistant_report_proposal($1,$2,$3,$4) as r', [user, proposal, result, `${result} 알림`]))[0].r;
  expect(await report(b, 'undone')).toEqual({ status: 'not_found' });
  expect(await report(a, 'undone')).toEqual({ status: 'undone', changed: true });
  expect(await report(a, 'failed')).toEqual({ status: 'undone', changed: false });
  // 다음 차례에 모델에게 전할 알림은 마지막 상태 하나이고, 전달하면 비워진다.
  expect((await open(a, conversation)).notes).toEqual(['undone 알림']);
  await append(a, conversation, [{ role: 'user', text: '다음 말' }], true);
  expect((await open(a, conversation)).notes).toEqual([]);
});

test('새 제안은 앞의 대기 제안을 대신하고, 답하지 않은 제안은 다음 말에서 취소된다', async () => {
  const conversation = (await open(a, null)).conversation_id as string;
  const first = await propose(a, conversation), second = await propose(a, conversation);
  expect(await resolve(a, first)).toEqual({ status: 'superseded', changed: false });
  expect((await open(a, conversation)).notes).toEqual(['취소 알림']);
  expect(await resolve(a, second)).toEqual({ status: 'expired', changed: false });
  const old = await propose(a, conversation);
  await db.query("update assistant_proposals set created_at = now() - interval '31 minutes' where id=$1", [old]);
  expect(await resolve(a, old)).toEqual({ status: 'expired' });
  await expect(service('select assistant_create_proposal($1,$2,null,$3,$4)', [b, conversation, '[]', '[]'])).rejects.toThrow('conversation not open');
});

test('보관 기간이 지난 대화는 지워지고, 사용자는 자기 대화를 지울 수 있으며, 계정 삭제 시 모두 사라진다', async () => {
  const oldConversation = (await open(a, null)).conversation_id;
  await append(a, oldConversation, [{ role: 'user', text: '오래된 대화' }]);
  await db.query("update assistant_conversations set updated_at = now() - interval '31 days' where id=$1", [oldConversation]);
  const turn = await begin(a, id(1));
  await finish(a, turn.turn_id);
  expect((await db.query('select count(*)::int as n from assistant_items')).rows).toEqual([{ n: 0 }]);

  const mine = (await open(a, null)).conversation_id, theirs = (await open(b, null)).conversation_id;
  await append(a, mine, [{ role: 'user', text: '내 대화' }]);
  await append(b, theirs, [{ role: 'user', text: '다른 사람 대화' }]);
  await propose(a, mine);
  await as('authenticated', a, 'select assistant_delete_my_history()');
  expect((await db.query('select user_id from assistant_items')).rows).toEqual([{ user_id: b }]);
  expect((await db.query('select count(*)::int as n from assistant_proposals')).rows).toEqual([{ n: 0 }]);
  expect((await db.query('select response, cost_usd::float as cost from assistant_turns where user_id=$1', [a])).rows).toEqual([{ response: null, cost: 0.01 }]);

  await db.query('delete from auth.users where id=$1', [a]);
  expect((await db.query('select count(*)::int as n from assistant_turns where user_id=$1', [a])).rows).toEqual([{ n: 0 }]);
  expect((await db.query('select count(*)::int as n from assistant_conversations')).rows).toEqual([{ n: 1 }]);
});
