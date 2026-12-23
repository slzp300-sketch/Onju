-- 202612230001_routine_day_sync.sql 을 되돌린다. 자동으로 적용되지 않는다(migrations 폴더 밖). 필요할 때 사용자가 직접 실행한다.
-- 한 묶음으로 실행한다. save_record 를 예전 본문으로 되돌린 뒤에 substitute 칸을 지워야 수행 체크 저장이 끊기지 않는다.
-- 되돌리면 서버의 시간대·그날만 옮김·하루가 바뀌는 시각은 사라진다. 각 기기에는 값이 남아 있고, 다시 적용하면 기기가 다시 올린다.
-- 대체한 날은 '완료'로 남는다.
begin;

drop function if exists public.sync_routine_day(jsonb,jsonb,jsonb,date);

-- 아래 함수 본문은 202610280003_record_conflicts.sql 의 save_record 와 같다.
create or replace function public.save_record(request_id uuid, item_kind text, item_key text, expected_revision uuid, mode text, item_values jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); previous jsonb; result jsonb; payload jsonb; receipt public.record_save_receipts;
  rid uuid; day date; target uuid; rev uuid;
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
      -- Check requests never contain a memo mutation. The initial memo revision is known offline too.
      insert into routine_logs(user_id,routine_id,date,completed,skipped,completed_at,memo_revision)
        values(uid,rid,day,(item_values->>'completed')::boolean,(item_values->>'skipped')::boolean,case when (item_values->>'completed')::boolean then coalesce((item_values->>'completed_at')::timestamptz,now()) else null end,request_id)
        on conflict(user_id,routine_id,date) do update set completed=excluded.completed,skipped=excluded.skipped,completed_at=excluded.completed_at
        returning to_jsonb(routine_logs.*) into result;
    end if;
  end if;
  insert into record_save_receipts(user_id,request_id,payload) values(uid,request_id,payload);
  return jsonb_build_object('status','saved','current',result);
end; $$;

alter table public.routine_logs drop constraint if exists routine_logs_substitute_done;
alter table public.routine_logs drop column if exists substitute;
alter table public.user_settings drop column if exists day_start_hour, drop column if exists day_start_changed_at;
drop table if exists public.item_day_moves;
drop table if exists public.item_time_slots;

commit;
