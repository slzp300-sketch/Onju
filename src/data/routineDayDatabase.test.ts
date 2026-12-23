// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import initial from '../../supabase/migrations/0001_init.sql?raw';
import shares from '../../supabase/migrations/0005_routine_share_proofs.sql?raw';
import weekly from '../../supabase/migrations/0006_weekly_goal_targets.sql?raw';
import safety from '../../supabase/migrations/202610270001_mobile_community_safety.sql?raw';
import history from '../../supabase/migrations/202610270003_history_and_group_progress.sql?raw';
import connections from '../../supabase/migrations/202610270009_goal_connections.sql?raw';
import validation from '../../supabase/migrations/202610270010_goal_edit_validation.sql?raw';
import conflicts from '../../supabase/migrations/202610270011_goal_edit_conflicts.sql?raw';
import deletion from '../../supabase/migrations/202610270012_goal_delete_conflicts.sql?raw';
import practices from '../../supabase/migrations/202610270013_practice_conflicts.sql?raw';
import reviewHabits from '../../supabase/migrations/202610270004_review_habits.sql?raw';
import reviewSteps from '../../supabase/migrations/202610280001_review_submission_steps.sql?raw';
import plans from '../../supabase/migrations/202610280002_plan_conflicts.sql?raw';
import records from '../../supabase/migrations/202610280003_record_conflicts.sql?raw';
import routineDay from '../../supabase/migrations/202612230001_routine_day_sync.sql?raw';
import rollback from '../../supabase/rollbacks/202612230001_routine_day_sync.down.sql?raw';

const db = new PGlite();
const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222';
const h1='33333333-3333-4333-8333-333333333333', faith='44444444-4444-4444-8444-444444444444', t1='55555555-5555-4555-8555-555555555555';
const r0='66666666-6666-4666-8666-666666666666', r1='77777777-7777-4777-8777-777777777777', r2='88888888-8888-4888-8888-888888888888';
const day='2026-12-20';
async function asUser(user:string,sql:string,args:unknown[]=[]) {
  await db.exec('begin; set local role authenticated;');
  try { await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user]); const result=await db.query<Record<string,unknown>>(sql,args); await db.exec('commit'); return result.rows; }
  catch(error){await db.exec('rollback');throw error;}
}
interface Synced { slots:{kind:string;id:string;slot:string}[]; moves:{kind:string;id:string;day:string;slot:string}[]; dayStart:number|null }
async function sync(owner:string,slots:unknown[]=[],moves:unknown[]=[],dayStart:unknown=null,since:string|null=null) {
  return (await asUser(owner,'select sync_routine_day($1,$2,$3,$4) as result',[JSON.stringify(slots),JSON.stringify(moves),dayStart===null?null:JSON.stringify(dayStart),since]))[0].result as Synced;
}
async function check(request:string,values:Record<string,unknown>,owner=a) {
  return (await asUser(owner,'select save_record($1,$2,$3,$4,$5,$6) as result',[request,'check',`${faith}:${day}`,null,'complete',JSON.stringify(values)]))[0].result;
}
beforeAll(async()=>{
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table storage.buckets(id text primary key,name text,public boolean);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql immutable as $$ select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
    grant usage on schema public,auth,storage to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to authenticated,service_role;
    grant all on storage.objects to authenticated;`);
  for(const sql of [initial,shares,weekly,safety,history,connections,validation,conflicts,deletion,practices,reviewHabits,reviewSteps,plans,records]) await db.exec(sql);
  // 운영처럼 기존 기록이 있는 상태에서 새 변경을 적용한다.
  await db.query('insert into auth.users(id,email) values($1,$2)',[a,'a@example.test']);
  await db.query("insert into daily_routines(id,user_id,type,title,frequency) values($1,$2,'faith','기도','\"daily\"')",[faith,a]);
  await db.query("insert into routine_logs(user_id,routine_id,date,completed) values($1,$2,'2026-12-01',true)",[a,faith]);
  await db.query("insert into user_settings(user_id,settings) values($1,$2)",[a,JSON.stringify({weekStartDay:0})]);
  await db.exec(routineDay);
  expect((await db.query("select substitute from routine_logs where date='2026-12-01'")).rows).toEqual([{substitute:false}]);
  expect((await db.query('select settings,day_start_hour from user_settings')).rows).toEqual([{settings:{weekStartDay:0},day_start_hour:null}]);
},30000);
afterAll(async()=>db.close());
beforeEach(async()=>{
  await db.exec('truncate auth.users cascade');
  for(const id of [a,b])await db.query('insert into auth.users(id,email) values($1,$2)',[id,`${id[0]}@example.test`]);
  await db.query("insert into daily_routines(id,user_id,type,title,frequency) values($1,$2,'faith','기도','\"daily\"')",[faith,a]);
});

test('시간대는 더 늦게 바꾼 것이 남고, 시각을 모르는 옮김(기기의 예전 값)은 서버 값을 덮지 않는다',async()=>{
  expect(await sync(a,[{kind:'habit',id:h1,slot:'ev'},{kind:'todo',id:t1,slot:'noon',at:'2026-12-20T01:00:00Z'}])).toMatchObject({dayStart:null,moves:[]});
  // 다른 기기가 나중에 바꿈
  await sync(a,[{kind:'habit',id:h1,slot:'night',at:'2026-12-20T03:00:00Z'}]);
  // 예전 값(시각 없음)과 더 이른 변경은 무시된다. 같은 요청을 다시 보내도 같다.
  for(let i=0;i<2;i++){
    const result=await sync(a,[{kind:'habit',id:h1,slot:'am'},{kind:'habit',id:h1,slot:'noon',at:'2026-12-20T02:00:00Z'}]);
    expect([...result.slots].sort((x,y)=>x.kind.localeCompare(y.kind))).toEqual([{kind:'habit',id:h1,slot:'night'},{kind:'todo',id:t1,slot:'noon'}]);
  }
  // 미래 시각은 서버 시각으로 눌러, 고장 난 시계가 이후 변경을 영영 막지 못한다.
  await sync(a,[{kind:'habit',id:h1,slot:'am',at:'2999-01-01T00:00:00Z'}]);
  expect((await db.query('select time_slot,changed_at<=now() as sane from item_time_slots where item_id=$1',[h1])).rows).toEqual([{time_slot:'am',sane:true}]);
});

test('그날만 옮긴 것은 날짜별로 따로 남고 요청한 날짜부터만 돌려준다',async()=>{
  await sync(a,[],[{kind:'habit',id:h1,day:'2026-12-19',slot:'ev',at:'2026-12-19T10:00:00Z'},{kind:'habit',id:h1,day,slot:'night',at:'2026-12-20T10:00:00Z'}]);
  expect((await sync(a,[],[],null,day)).moves).toEqual([{kind:'habit',id:h1,day,slot:'night'}]);
  expect((await sync(a,[],[],null,'2026-12-01')).moves).toHaveLength(2);
});

test('하루가 바뀌는 시각은 예전 앱이 설정을 통째로 다시 써도 남는다',async()=>{
  expect((await sync(a,[],[],{hour:3,at:'2026-12-20T01:00:00Z'})).dayStart).toBe(3);
  // 예전 앱의 설정 저장(settings jsonb 통째 upsert)
  await asUser(a,"insert into user_settings(user_id,settings,updated_at) values($1,$2,now()) on conflict(user_id) do update set settings=excluded.settings,updated_at=excluded.updated_at",[a,JSON.stringify({weekStartDay:1,graceEndHour:6})]);
  expect((await sync(a)).dayStart).toBe(3);
  expect((await sync(a,[],[],{hour:5,at:'2026-12-20T00:30:00Z'})).dayStart).toBe(3);
  expect((await sync(a,[],[],{hour:0,at:'2026-12-20T02:00:00Z'})).dayStart).toBe(0);
  expect((await db.query('select settings from user_settings where user_id=$1',[a])).rows).toEqual([{settings:{weekStartDay:1,graceEndHour:6}}]);
  await expect(sync(a,[],[],{hour:7})).rejects.toThrow('하루가 바뀌는 시각');
  await expect(sync(a,[],[],{hour:'3'})).rejects.toThrow('하루가 바뀌는 시각');
});

test('잘못된 요청·다른 계정·익명·직접 쓰기를 막는다',async()=>{
  await sync(a,[{kind:'habit',id:h1,slot:'ev'}],[{kind:'habit',id:h1,day,slot:'ev'}],{hour:2});
  expect(await sync(b,[],[],null,'2026-01-01')).toEqual({slots:[],moves:[],dayStart:null});
  await expect(sync('')).rejects.toThrow('로그인');
  for(const bad of [[{kind:'goal',id:h1,slot:'ev'}],[{kind:'habit',id:h1,slot:'dawn'}],[{kind:'habit',slot:'ev'}],['habit']])
    await expect(sync(a,bad)).rejects.toThrow('시간대 저장 요청');
  await expect(sync(a,[],[{kind:'habit',id:h1,slot:'ev'}])).rejects.toThrow('시간대 저장 요청');
  for(const table of ['item_time_slots','item_day_moves']){
    await expect(asUser(a,`delete from ${table}`)).rejects.toThrow('permission denied');
    await expect(asUser(a,`insert into ${table}(item_kind,item_id,time_slot${table==='item_day_moves'?',day':''}) values('habit',$1,'am'${table==='item_day_moves'?",'2026-12-20'":''})`,[h1])).rejects.toThrow('permission denied');
    expect(await asUser(b,`select * from ${table}`)).toEqual([]);
    expect(await asUser(a,`select * from ${table}`)).toHaveLength(1);
  }
  expect((await db.query("select has_function_privilege('anon','public.sync_routine_day(jsonb,jsonb,jsonb,date)','execute') as allowed")).rows).toEqual([{allowed:false}]);
  // 계정을 지우면 함께 지워진다.
  await db.query('delete from auth.users where id=$1',[a]);
  expect((await db.query('select count(*)::int as n from item_time_slots')).rows).toEqual([{n:0}]);
});

test('오래된 그날만 옮김과 없는 할 일·두 달 지난 할 일의 시간대를 정리하되 아직 올라오지 않은 새 할 일은 남긴다',async()=>{
  await db.query("insert into todos(id,user_id,title,date) values($1,$2,'지난 할 일',current_date-90),($3,$2,'오늘 할 일',current_date)",[r1,a,r2]);
  await sync(a,[{kind:'todo',id:t1,slot:'ev'},{kind:'todo',id:h1,slot:'ev'},{kind:'habit',id:r0,slot:'ev'},{kind:'todo',id:r1,slot:'ev'},{kind:'todo',id:r2,slot:'ev'}],[{kind:'habit',id:h1,day:'2020-01-01',slot:'ev'}]);
  await db.query("update item_time_slots set created_at=now()-interval '40 days' where item_id in ($1,$2,$3)",[t1,r0,r2]);
  const result=await sync(a,[],[],null,'2000-01-01');
  expect(result.moves).toEqual([]);
  expect(result.slots.map(s=>s.id).sort()).toEqual([h1,r0,r2].sort());
});

test('한 계정이 행을 끝없이 늘리지 못하고, 넘친 요청은 통째로 되돌려진다',async()=>{
  await db.query("insert into item_time_slots(user_id,item_kind,item_id,time_slot) select $1,'habit',gen_random_uuid(),'am' from generate_series(1,5000)",[a]);
  await expect(sync(a,[{kind:'habit',id:h1,slot:'ev'}],[],{hour:4,at:'2026-12-20T01:00:00Z'})).rejects.toThrow('시간대 수를 넘었어요');
  expect((await db.query('select count(*)::int as n from item_time_slots where user_id=$1',[a])).rows).toEqual([{n:5000}]);
  expect((await db.query('select day_start_hour from user_settings where user_id=$1',[a])).rows).toEqual([]);
  // 이미 있는 값을 바꾸는 것은 된다.
  const existing=(await db.query<{item_id:string}>('select item_id from item_time_slots limit 1')).rows[0].item_id;
  expect((await sync(a,[{kind:'habit',id:existing,slot:'night',at:new Date().toISOString()}])).slots).toHaveLength(5000);
});

test('신앙 루틴 대체는 한 것으로 저장되고 예전 앱의 체크는 대체를 푼다',async()=>{
  expect(await check(r0,{completed:true,skipped:false,substitute:true,completed_at:'2026-12-20T01:00:00Z'})).toMatchObject({status:'saved',current:{completed:true,skipped:false,substitute:true}});
  // 응답을 못 받아 다시 보내도 같은 결과
  expect(await check(r0,{completed:true,skipped:false,substitute:true,completed_at:'2026-12-20T01:00:00Z'})).toMatchObject({status:'saved',current:{substitute:true}});
  // 예전 앱: substitute 를 모르는 체크 → 완료로 바뀌고 대체는 풀린다
  expect(await check(r1,{completed:true,skipped:false})).toMatchObject({status:'saved',current:{completed:true,substitute:false}});
  await check(r2,{completed:true,skipped:false,substitute:true});
  expect(await check(a,{completed:false,skipped:true})).toMatchObject({status:'saved',current:{completed:false,skipped:true,substitute:false}});
  await expect(check(b,{completed:false,skipped:false,substitute:true})).rejects.toThrow('수행 상태');
  await expect(check(b,{completed:true,skipped:false,substitute:'yes'})).rejects.toThrow('수행 상태');
  expect(await check(h1,{completed:false,skipped:false,substitute:null})).toMatchObject({status:'saved',current:{completed:false,substitute:false}});
});

test('대체한 날에 메모를 저장해도 대체 표시는 그대로다',async()=>{
  await check(r0,{completed:true,skipped:false,substitute:true});
  const memo=(await asUser(a,'select save_record($1,$2,$3,$4,$5,$6) as result',[r1,'memo',`${faith}:${day}`,r0,'edit',JSON.stringify({memo:'짧게 기도함'})]))[0].result;
  expect(memo).toMatchObject({status:'saved',current:{memo:'짧게 기도함',completed:true,substitute:true}});
});

test('되돌리는 SQL을 실행하면 예전 수행 체크가 그대로 저장되고, 다시 적용할 수 있다',async()=>{
  await check(r0,{completed:true,skipped:false,substitute:true});
  await sync(a,[{kind:'habit',id:h1,slot:'ev'}],[],{hour:3});
  await db.exec(rollback);
  expect((await db.query("select count(*)::int as n from information_schema.columns where table_schema='public' and table_name in ('routine_logs','user_settings') and column_name in ('substitute','day_start_hour','day_start_changed_at')")).rows).toEqual([{n:0}]);
  // 대체한 날은 완료로 남고, 새 앱이 substitute 를 보내도 예전 함수는 무시한다.
  expect((await db.query('select completed from routine_logs where routine_id=$1 and date=$2',[faith,day])).rows).toEqual([{completed:true}]);
  expect(await check(r1,{completed:true,skipped:false,substitute:true})).toMatchObject({status:'saved',current:{completed:true}});
  await expect(sync(a)).rejects.toThrow();
  await db.exec(routineDay);
  expect(await sync(a)).toEqual({slots:[],moves:[],dayStart:null});
  expect(await check(r2,{completed:true,skipped:false,substitute:true})).toMatchObject({status:'saved',current:{substitute:true}});
});
