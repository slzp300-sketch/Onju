-- 새 루틴 화면 값을 서버에 저장한다: 항목의 시간대(아침·점심·저녁·밤), 그날만 옮긴 시간대,
-- 하루가 바뀌는 시각, 신앙 루틴의 '대체'.
--
-- 추가만 하는 변경이다. 기존 칸·권한·함수 서명을 바꾸거나 없애지 않으므로 예전 앱(설치된 PWA의
-- 오프라인 쓰기 대기열 포함)이 그대로 동작한다. 그래서 "막는 단계"가 따로 없다.
--  - 시간대는 habits·todos 등에 칸을 더하지 않고 별도 표에 둔다. 기존 표를 고치면 save_practice·save_plan·
--    save_record 의 기준 버전(revision)이 바뀌어, 시간대만 옮겨도 편집 중인 내용과 충돌로 잡히기 때문이다.
--  - user_settings 의 새 칸은 예전 앱이 settings jsonb 를 통째로 다시 써도 지워지지 않는다.
--  - routine_logs.substitute 는 completed=true 와 함께만 저장한다. 예전 앱·소모임 진척 함수는 '한 것'으로 본다.
-- 적용 전 확인: 202610280003(record_conflicts)까지 운영에 적용돼 있어야 한다.

-- ── 항목의 기본 시간대 ─────────────────────────────────
create table public.item_time_slots (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_kind text not null check (item_kind in ('habit','bundle','faith','todo')),
  item_id uuid not null,
  time_slot text not null check (time_slot in ('am','noon','ev','night')),
  -- 기기에서 바꾼 시각. 여러 기기의 변경 중 더 늦게 바꾼 것을 남긴다.
  changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, item_kind, item_id)
);
alter table public.item_time_slots enable row level security;
create policy "own_rows_select" on public.item_time_slots for select using (user_id = auth.uid());
revoke all on public.item_time_slots from public, anon, authenticated;
grant select on public.item_time_slots to authenticated;

-- ── 그날만 옮긴 시간대 ─────────────────────────────────
create table public.item_day_moves (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_kind text not null check (item_kind in ('habit','bundle','faith','todo')),
  item_id uuid not null,
  day date not null,
  time_slot text not null check (time_slot in ('am','noon','ev','night')),
  changed_at timestamptz not null default now(),
  primary key (user_id, item_kind, item_id, day)
);
alter table public.item_day_moves enable row level security;
create policy "own_rows_select" on public.item_day_moves for select using (user_id = auth.uid());
revoke all on public.item_day_moves from public, anon, authenticated;
grant select on public.item_day_moves to authenticated;

-- ── 하루가 바뀌는 시각 (0~6시, 없으면 0시) ──────────────
alter table public.user_settings
  add column day_start_hour smallint check (day_start_hour between 0 and 6),
  add column day_start_changed_at timestamptz;

-- ── 신앙 루틴의 '대체' ─────────────────────────────────
alter table public.routine_logs add column substitute boolean not null default false;
alter table public.routine_logs add constraint routine_logs_substitute_done check (not substitute or (completed and not skipped));

-- ── 저장과 조회를 한 번에 ──────────────────────────────
-- 기기의 아직 올리지 못한 변경을 받고, 이 계정의 현재 값을 돌려준다. 같은 요청을 다시 보내도 결과가 같다.
-- 항목이 서버에 있는지는 검사하지 않는다(오프라인에서 만든 항목의 시간대가 먼저 도착할 수 있다).
-- 행은 계정별로만 저장·조회되므로 다른 계정에 영향을 주지 않는다.
create function public.sync_routine_day(p_slots jsonb default '[]', p_moves jsonb default '[]', p_day_start jsonb default null, p_since date default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); hour int; since date:=coalesce(p_since,(now() at time zone 'utc')::date-30);
begin
  if uid is null then raise exception '로그인이 필요해요'; end if;
  if jsonb_typeof(p_slots) is distinct from 'array' or jsonb_typeof(p_moves) is distinct from 'array'
    or jsonb_array_length(p_slots)>500 or jsonb_array_length(p_moves)>500
    or exists(select 1 from jsonb_array_elements(p_slots||p_moves) e where jsonb_typeof(e)<>'object')
    or exists(select 1 from jsonb_to_recordset(p_slots) as x(kind text,id uuid,slot text)
      where kind is null or kind not in ('habit','bundle','faith','todo') or id is null or slot is null or slot not in ('am','noon','ev','night'))
    or exists(select 1 from jsonb_to_recordset(p_moves) as x(kind text,id uuid,day date,slot text)
      where kind is null or kind not in ('habit','bundle','faith','todo') or id is null or day is null or slot is null or slot not in ('am','noon','ev','night'))
    then raise exception '시간대 저장 요청을 확인해주세요'; end if;
  perform pg_advisory_xact_lock(hashtextextended('routine-day:'||uid::text,0));

  insert into item_time_slots(user_id,item_kind,item_id,time_slot,changed_at)
    select distinct on (kind,id) uid,kind,id,slot,least(coalesce(at,'epoch'::timestamptz),now())
    from jsonb_to_recordset(p_slots) as x(kind text,id uuid,slot text,at timestamptz) order by kind,id,at desc nulls last
  on conflict(user_id,item_kind,item_id) do update set time_slot=excluded.time_slot,changed_at=excluded.changed_at
    where excluded.changed_at>item_time_slots.changed_at;

  insert into item_day_moves(user_id,item_kind,item_id,day,time_slot,changed_at)
    select distinct on (kind,id,day) uid,kind,id,day,slot,least(coalesce(at,'epoch'::timestamptz),now())
    from jsonb_to_recordset(p_moves) as x(kind text,id uuid,day date,slot text,at timestamptz) order by kind,id,day,at desc nulls last
  on conflict(user_id,item_kind,item_id,day) do update set time_slot=excluded.time_slot,changed_at=excluded.changed_at
    where excluded.changed_at>item_day_moves.changed_at;

  if p_day_start is not null and p_day_start<>'null'::jsonb then
    if jsonb_typeof(p_day_start) is distinct from 'object' or jsonb_typeof(p_day_start->'hour') is distinct from 'number'
      or (p_day_start->>'hour') !~ '^[0-6]$' then raise exception '하루가 바뀌는 시각을 확인해주세요'; end if;
    hour:=(p_day_start->>'hour')::int;
    insert into user_settings(user_id,day_start_hour,day_start_changed_at)
      values(uid,hour,least(coalesce((p_day_start->>'at')::timestamptz,'epoch'::timestamptz),now()))
    on conflict(user_id) do update set day_start_hour=excluded.day_start_hour,day_start_changed_at=excluded.day_start_changed_at
      where user_settings.day_start_changed_at is null or excluded.day_start_changed_at>user_settings.day_start_changed_at;
  end if;

  -- 오래된 것 정리: 두 달 지난 '그날만 옮김', 한 달 넘게 서버에 없는 할 일의 시간대, 날짜가 두 달 지난 할 일의 시간대.
  delete from item_day_moves m where m.user_id=uid and m.day<(now() at time zone 'utc')::date-60;
  delete from item_time_slots s where s.user_id=uid and s.item_kind='todo' and (
    (s.created_at<now()-interval '30 days' and not exists(select 1 from todos t where t.id=s.item_id and t.user_id=uid))
    or exists(select 1 from todos t where t.id=s.item_id and t.user_id=uid and t.date<(now() at time zone 'utc')::date-60));
  -- 한 계정이 행을 끝없이 늘리지 못하게 한다(넘으면 이 요청 전체를 되돌린다).
  if (select count(*) from item_time_slots s where s.user_id=uid)>5000
    or (select count(*) from item_day_moves m where m.user_id=uid)>5000 then raise exception '저장할 수 있는 시간대 수를 넘었어요'; end if;

  return jsonb_build_object(
    'slots',coalesce((select jsonb_agg(jsonb_build_object('kind',s.item_kind,'id',s.item_id,'slot',s.time_slot)) from item_time_slots s where s.user_id=uid),'[]'::jsonb),
    'moves',coalesce((select jsonb_agg(jsonb_build_object('kind',m.item_kind,'id',m.item_id,'day',m.day,'slot',m.time_slot)) from item_day_moves m where m.user_id=uid and m.day>=since),'[]'::jsonb),
    'dayStart',(select u.day_start_hour from user_settings u where u.user_id=uid));
end; $$;
revoke all on function public.sync_routine_day(jsonb,jsonb,jsonb,date) from public, anon;
grant execute on function public.sync_routine_day(jsonb,jsonb,jsonb,date) to authenticated;

-- ── 수행 체크 저장에 '대체'를 더한다 ─────────────────────
-- 202610280003 의 save_record 를 그대로 옮기고 수행 체크(check) 부분에만 substitute 를 더했다.
-- 서명·권한·영수증 방식은 같다. 예전 앱의 요청(값에 substitute 없음)은 지금과 똑같이 처리되고 대체만 풀린다.
create or replace function public.save_record(request_id uuid, item_kind text, item_key text, expected_revision uuid, mode text, item_values jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); previous jsonb; result jsonb; payload jsonb; receipt public.record_save_receipts;
  rid uuid; day date; target uuid; rev uuid; sub boolean;
begin
  if uid is null then raise exception '로그인이 필요해요'; end if;
  if request_id is null or item_key is null or item_kind is null or item_kind not in ('todo','diary','memo','check')
    or mode is null or mode not in ('create','edit','complete','delete','resolve') or jsonb_typeof(item_values) is distinct from 'object'
    or (item_kind='diary' and mode in ('complete','resolve')) or (item_kind='memo' and mode not in ('create','edit'))
    or (item_kind='check' and mode<>'complete') then raise exception '기록 요청을 확인해주세요'; end if;
  payload:=jsonb_build_object('kind',item_kind,'key',item_key,'base',expected_revision,'mode',mode,'values',item_values);
  perform pg_advisory_xact_lock(hashtextextended('record-request:'||uid::text||':'||request_id::text,0));
  select * into receipt from record_save_receipts r where r.user_id=uid and r.request_id=save_record.request_id;
  if found and receipt.payload<>payload then raise exception '같은 요청의 내용이 바뀌었어요'; end if;
  perform pg_advisory_xact_lock(hashtextextended('record:'||uid::text||':'||case when item_kind='check' then 'memo' else item_kind end||':'||item_key,0));
  if item_kind='todo' then
    target:=item_key::uuid;
    select to_jsonb(t) into previous from todos t where id=target and user_id=uid for update;
  elsif item_kind='diary' then
    day:=item_key::date;
    select to_jsonb(t) into previous from diary_entries t where date=day and user_id=uid for update;
  else
    rid:=split_part(item_key,':',1)::uuid; day:=split_part(item_key,':',2)::date;
    select to_jsonb(t) into previous from routine_logs t where routine_id=rid and date=day and user_id=uid for update;
  end if;
  -- Receipt replay reports current state without repeating a mutation, even after deletion/recreation.
  if receipt.request_id is not null then return jsonb_build_object('status','saved','current',previous); end if;
  if item_kind<>'check' then
    rev:=(previous->>case when item_kind='memo' then 'memo_revision' else 'revision' end)::uuid;
    if previous is not null and (mode='create' or expected_revision is distinct from rev) then
      return jsonb_build_object('status','conflict','current',previous);
    end if;
    if previous is null and mode not in ('create','delete') then return jsonb_build_object('status','deleted','current',null); end if;
    if mode='create' and expected_revision is not null then raise exception '새 기록의 요청을 확인해주세요'; end if;
  end if;
  if item_kind='todo' then
    if mode in ('create','edit','resolve') and (coalesce(length(trim(item_values->>'title')),0) not between 1 and 120) then raise exception '할 일 이름을 확인해주세요'; end if;
    if mode='delete' then delete from todos where id=target and user_id=uid;
    elsif mode='create' then
      insert into todos(id,user_id,title,emoji,date,revision) values(target,uid,trim(item_values->>'title'),item_values->>'emoji',(item_values->>'date')::date,request_id) returning to_jsonb(todos.*) into result;
    elsif mode in ('edit','resolve') then
      if mode='resolve' and jsonb_typeof(item_values->'completed') is distinct from 'boolean' then raise exception '완료 상태를 확인해주세요'; end if;
      update todos set title=trim(item_values->>'title'),emoji=item_values->>'emoji',revision=request_id,
        completed=case when mode='resolve' then (item_values->>'completed')::boolean else completed end,
        completed_at=case when mode<>'resolve' then completed_at when (item_values->>'completed')::boolean then coalesce((item_values->>'completed_at')::timestamptz,now()) else null end where id=target and user_id=uid returning to_jsonb(todos.*) into result;
    else
      if jsonb_typeof(item_values->'completed') is distinct from 'boolean' then raise exception '완료 상태를 확인해주세요'; end if;
      update todos set completed=(item_values->>'completed')::boolean,completed_at=case when (item_values->>'completed')::boolean then coalesce((item_values->>'completed_at')::timestamptz,now()) else null end,revision=request_id
        where id=target and user_id=uid returning to_jsonb(todos.*) into result;
    end if;
  elsif item_kind='diary' then
    if mode='delete' then delete from diary_entries where date=day and user_id=uid;
    else
      if item_values->>'mood' is not null and item_values->>'mood' not in ('great','good','neutral','down','bad')
        or jsonb_typeof(item_values->'content') is distinct from 'string' then raise exception '일기 내용을 확인해주세요'; end if;
      if mode='create' then
        insert into diary_entries(user_id,date,mood,content,revision) values(uid,day,item_values->>'mood',item_values->>'content',request_id) returning to_jsonb(diary_entries.*) into result;
      else update diary_entries set mood=item_values->>'mood',content=item_values->>'content',updated_at=now(),revision=request_id where user_id=uid and date=day returning to_jsonb(diary_entries.*) into result;
      end if;
    end if;
  else
    if previous is null and not exists(select 1 from daily_routines where id=rid and user_id=uid) then raise exception '기록할 본인의 루틴을 확인해주세요'; end if;
    if item_kind='memo' then
      if item_values->'memo' is not null and item_values->'memo'<>'null'::jsonb and jsonb_typeof(item_values->'memo')<>'string' then raise exception '메모 내용을 확인해주세요'; end if;
      if mode='create' then
        insert into routine_logs(user_id,routine_id,date,memo,memo_revision) values(uid,rid,day,item_values->>'memo',request_id) returning to_jsonb(routine_logs.*) into result;
      else
        -- Do not overwrite completion, skips or their timestamp when saving a memo.
        update routine_logs set memo=item_values->>'memo',memo_revision=request_id where user_id=uid and routine_id=rid and date=day returning to_jsonb(routine_logs.*) into result;
      end if;
    else
      if jsonb_typeof(item_values->'completed') is distinct from 'boolean' or jsonb_typeof(item_values->'skipped') is distinct from 'boolean'
        or ((item_values->>'completed')::boolean and (item_values->>'skipped')::boolean) then raise exception '수행 상태를 확인해주세요'; end if;
      -- 대체(substitute): 새 앱만 보낸다. 예전 앱의 체크는 이 값을 보내지 않으므로 항상 false로 되돌린다.
      -- 대체는 '한 것'으로 세도록 completed=true 와 함께만 저장한다(예전 앱·소모임 진척 계산이 그대로 달성으로 본다).
      if coalesce(jsonb_typeof(item_values->'substitute'),'null') not in ('boolean','null') then raise exception '수행 상태를 확인해주세요'; end if;
      sub:=coalesce((item_values->>'substitute')::boolean,false);
      if sub and not (item_values->>'completed')::boolean then raise exception '수행 상태를 확인해주세요'; end if;
      -- Check requests never contain a memo mutation. The initial memo revision is known offline too.
      insert into routine_logs(user_id,routine_id,date,completed,skipped,substitute,completed_at,memo_revision)
        values(uid,rid,day,(item_values->>'completed')::boolean,(item_values->>'skipped')::boolean,sub,case when (item_values->>'completed')::boolean then coalesce((item_values->>'completed_at')::timestamptz,now()) else null end,request_id)
        on conflict(user_id,routine_id,date) do update set completed=excluded.completed,skipped=excluded.skipped,substitute=excluded.substitute,completed_at=excluded.completed_at
        returning to_jsonb(routine_logs.*) into result;
    end if;
  end if;
  insert into record_save_receipts(user_id,request_id,payload) values(uid,request_id,payload);
  return jsonb_build_object('status','saved','current',result);
end; $$;
