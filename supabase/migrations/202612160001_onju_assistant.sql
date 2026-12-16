-- ============================================================
-- 온주 AI 비서(본 앱 대화형 홈) 1단계 — 서버 장부
--
-- 새 테이블과 함수만 추가한다. 기존 테이블·권한·함수는 건드리지 않으므로
-- 설치된 예전 앱(오프라인 쓰기 대기열 포함)은 그대로 동작한다.
--
-- 원칙
-- - AI 비서는 사용자 기록(습관·루틴·목표 등)을 직접 쓰지 않는다. 변경은 "제안"으로만 저장하고,
--   사용자가 확인 버튼을 누르면 앱이 기존 저장 경로(save_* RPC)로 반영한다.
-- - 아래 장부 테이블(대화·제안·사용량)은 에지 함수(service_role)만 쓴다. 로그인 사용자는 직접 읽거나 쓸 수 없다
--   (하루 한도와 비용 기록을 사용자가 고칠 수 없게). 동의 기록만 본인이 읽고 철회할 수 있다.
-- - 모든 행은 auth.users를 따라 지워진다(계정 삭제 시 대화·제안·사용량도 함께 삭제).
--
-- 되돌리기: 이 파일 맨 아래의 주석(DROP 문)을 실행하면 추가한 것만 사라진다.
-- ============================================================

-- AI 사용 동의(신앙 기록 등 대화에 필요한 기록이 해외 AI 회사로 전송된다는 안내에 대한 동의).
create table public.assistant_consents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version text not null check (char_length(version) between 1 and 40),
  agreed_at timestamptz not null default now()
);
alter table public.assistant_consents enable row level security;
revoke all on table public.assistant_consents from anon, authenticated;
grant select, delete on table public.assistant_consents to authenticated;
create policy "assistant_consents_select" on public.assistant_consents
  for select to authenticated using (user_id = auth.uid());
create policy "assistant_consents_delete" on public.assistant_consents
  for delete to authenticated using (user_id = auth.uid());

-- 동의 시각은 서버가 적는다(직접 insert/update 권한은 주지 않는다).
create function public.assistant_set_consent(p_version text)
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_version is null or char_length(p_version) not between 1 and 40 then raise exception 'invalid consent version'; end if;
  insert into public.assistant_consents(user_id, version) values (auth.uid(), p_version)
  on conflict (user_id) do update set version = excluded.version, agreed_at = now();
end;
$$;
revoke execute on function public.assistant_set_consent(text) from public, anon;
grant execute on function public.assistant_set_consent(text) to authenticated;

create table public.assistant_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('chat', 'deep')),
  provider text not null,
  model text not null,
  prompt_version text not null,
  item_count int not null default 0,
  last_input_tokens int not null default 0,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index assistant_conversations_user_idx on public.assistant_conversations (user_id, updated_at);

-- 대화 기록. 뒤에 덧붙이기만 한다(수정·중간 삭제 없음).
create table public.assistant_items (
  conversation_id uuid not null references public.assistant_conversations(id) on delete cascade,
  seq int not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  item jsonb not null check (jsonb_typeof(item) = 'object'),
  created_at timestamptz not null default now(),
  primary key (conversation_id, seq)
);

-- 하루 한도와 비용 장부. 대화 한 번(사용자의 말 한 번)이 한 줄.
create table public.assistant_turns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  conversation_id uuid,
  mode text not null check (mode in ('chat', 'deep')),
  model text,
  day date not null,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  calls int not null default 0,
  input_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  output_tokens int not null default 0,
  reserved_usd numeric(12,6) not null default 0,
  cost_usd numeric(12,6) not null default 0,
  response jsonb,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (user_id, request_id)
);
create index assistant_turns_user_day_idx on public.assistant_turns (user_id, day);
create index assistant_turns_day_idx on public.assistant_turns (day);

create table public.assistant_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.assistant_conversations(id) on delete cascade,
  turn_id uuid,
  actions jsonb not null check (jsonb_typeof(actions) = 'array'),
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  status text not null default 'pending'
    check (status in ('pending', 'superseded', 'expired', 'declined', 'accepted', 'applied', 'failed', 'undone')),
  -- 다음 대화 차례에 모델에게 알려 줄 사실(승인·거절·되돌리기 등). 전달하면 비운다.
  pending_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index assistant_proposals_user_idx on public.assistant_proposals (user_id, status);
create index assistant_proposals_conversation_idx on public.assistant_proposals (conversation_id);

alter table public.assistant_conversations enable row level security;
alter table public.assistant_items enable row level security;
alter table public.assistant_turns enable row level security;
alter table public.assistant_proposals enable row level security;
-- 정책을 만들지 않는다 = 로그인 사용자는 한 줄도 읽거나 쓸 수 없다. 권한도 회수한다.
revoke all on table public.assistant_conversations, public.assistant_items, public.assistant_turns, public.assistant_proposals
  from anon, authenticated;

-- ── 에지 함수(service_role) 전용 함수 ──────────────────────────────────────
-- 모두 p_user(에지 함수가 로그인 토큰에서 확인한 사용자)를 받아 그 사용자의 행만 다룬다.

-- 보관 기간이 지난 대화 내용(모든 사용자)과 하루가 지난 답 사본을 지운다. 비용 숫자는 남긴다.
-- 대화 차례가 시작될 때마다 조금씩 돌고(p_limit), 예약 작업(pg_cron 등)으로 따로 돌릴 수도 있다.
create function public.assistant_purge_expired(p_retention_days int, p_limit int) returns int
language plpgsql
set search_path = public
as $$
declare
  v_count int;
begin
  if p_retention_days is null or p_retention_days < 1 or p_limit is null or p_limit < 1 then raise exception 'invalid purge'; end if;
  delete from public.assistant_conversations where id in (
    select id from public.assistant_conversations
    where updated_at < now() - make_interval(days => p_retention_days)
    order by updated_at limit p_limit);
  get diagnostics v_count = row_count;
  update public.assistant_turns set response = null where id in (
    select id from public.assistant_turns
    where response is not null and started_at < now() - interval '1 day' limit p_limit);
  return v_count;
end;
$$;

-- 대화 차례 시작: 중복 요청·동시 요청·하루 한도·전체 비용 한도를 한 번에 판정하고 자리를 잡는다.
create function public.assistant_begin_turn(
  p_user uuid, p_request uuid, p_mode text,
  p_daily_limit int, p_deep_daily_limit int,
  p_global_usd_cap numeric, p_user_usd_cap numeric, p_reserve_usd numeric, p_retention_days int
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_day date := (now() at time zone 'Asia/Seoul')::date;
  v_turn public.assistant_turns;
  v_used int;
  v_deep_used int;
  v_spent numeric;
  v_user_spent numeric;
  v_id uuid;
begin
  if p_user is null or p_request is null or p_mode not in ('chat', 'deep') then raise exception 'invalid turn'; end if;
  -- 한도 판정이 동시에 겹치지 않게 짧게 줄을 세운다(이 트랜잭션이 끝나면 풀린다).
  perform pg_advisory_xact_lock(hashtext('onju_assistant_turns'));

  select * into v_turn from public.assistant_turns where user_id = p_user and request_id = p_request;
  if found then
    return jsonb_build_object('status', 'duplicate', 'turn_status', v_turn.status, 'response', v_turn.response);
  end if;

  -- 끝났다고 기록하지 못한 채 멈춘 차례는 실패로 정리한다. 잡아 둔 예상 비용은 쓴 것으로 남긴다(실제로 썼는지 알 수 없어서).
  update public.assistant_turns set status = 'failed', error = 'timeout', finished_at = now(), cost_usd = greatest(cost_usd, reserved_usd)
    where user_id = p_user and status = 'running' and started_at < now() - interval '3 minutes';
  if exists (select 1 from public.assistant_turns where user_id = p_user and status = 'running') then
    return jsonb_build_object('status', 'busy');
  end if;

  -- 비용이 들지 않은 실패(모델을 부르기 전에 실패)는 한도에서 뺀다.
  select count(*), count(*) filter (where mode = 'deep') into v_used, v_deep_used
    from public.assistant_turns where user_id = p_user and day = v_day and (status <> 'failed' or cost_usd > 0);
  if v_used >= p_daily_limit then
    return jsonb_build_object('status', 'daily_limit', 'used', v_used, 'limit', p_daily_limit);
  end if;
  if p_mode = 'deep' and v_deep_used >= p_deep_daily_limit then
    return jsonb_build_object('status', 'deep_limit', 'used', v_deep_used, 'limit', p_deep_daily_limit);
  end if;

  -- 한 사람이 오늘 쓴 금액에도 상한을 둔다(한 계정이 전체 하루 상한을 혼자 쓰지 못하게).
  select coalesce(sum(cost_usd), 0) into v_user_spent
    from public.assistant_turns where user_id = p_user and day = v_day;
  if v_user_spent >= p_user_usd_cap then
    return jsonb_build_object('status', 'daily_limit', 'used', v_used, 'limit', p_daily_limit);
  end if;

  select coalesce(sum(case when status = 'running' then reserved_usd else cost_usd end), 0) into v_spent
    from public.assistant_turns where day = v_day;
  if v_spent + p_reserve_usd > p_global_usd_cap then
    return jsonb_build_object('status', 'budget');
  end if;

  -- 보관 기간이 지난 대화는 누구 것이든 조금씩 지운다(떠난 사용자의 기록도 남지 않게).
  perform public.assistant_purge_expired(p_retention_days, 200);

  insert into public.assistant_turns(user_id, request_id, mode, day, reserved_usd)
    values (p_user, p_request, p_mode, v_day, p_reserve_usd) returning id into v_id;
  return jsonb_build_object('status', 'ok', 'turn_id', v_id, 'used', v_used + 1, 'limit', p_daily_limit);
end;
$$;

create function public.assistant_finish_turn(
  p_user uuid, p_turn uuid, p_status text, p_conversation uuid, p_model text,
  p_calls int, p_input int, p_cache_read int, p_cache_write int, p_output int,
  p_cost numeric, p_response jsonb, p_error text
) returns void
language plpgsql
set search_path = public
as $$
begin
  if p_status not in ('done', 'failed') then raise exception 'invalid turn status'; end if;
  update public.assistant_turns set status = p_status, conversation_id = p_conversation, model = p_model,
      calls = p_calls, input_tokens = p_input, cache_read_tokens = p_cache_read, cache_write_tokens = p_cache_write,
      output_tokens = p_output, cost_usd = p_cost, response = p_response, error = left(p_error, 200), finished_at = now()
    where id = p_turn and user_id = p_user and status = 'running';
  if not found then raise exception 'turn not running'; end if;
end;
$$;

-- 오늘 쓴 횟수(화면 안내용).
create function public.assistant_usage_today(p_user uuid) returns jsonb
language sql stable
set search_path = public
as $$
  select jsonb_build_object('used', count(*), 'deep_used', count(*) filter (where mode = 'deep'))
  from public.assistant_turns
  where user_id = p_user and day = (now() at time zone 'Asia/Seoul')::date and (status <> 'failed' or cost_usd > 0);
$$;

-- 이어 갈 대화를 연다. 조건이 안 맞으면(다른 사람 것, 닫힘, 대화 종류·모델·안내문이 바뀜, 너무 김) 새 대화를 만든다.
-- 답하지 않은 제안은 취소하고, 모델에게 알려 줄 알림을 함께 돌려준다.
create function public.assistant_open_conversation(
  p_user uuid, p_conversation uuid, p_mode text, p_provider text,
  p_chat_model text, p_deep_model text, p_prompt_version text,
  p_max_items int, p_max_input_tokens int, p_expired_note text
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_conv public.assistant_conversations;
  v_created boolean := false;
  v_items jsonb;
  v_notes jsonb;
begin
  if p_mode not in ('chat', 'deep') then raise exception 'invalid mode'; end if;
  if p_conversation is not null then
    select * into v_conv from public.assistant_conversations
      where id = p_conversation and user_id = p_user and closed_at is null for update;
  end if;
  if v_conv.id is not null and (
    v_conv.mode <> p_mode or v_conv.provider <> p_provider or v_conv.prompt_version <> p_prompt_version
    or v_conv.model <> (case v_conv.mode when 'deep' then p_deep_model else p_chat_model end)
    or v_conv.item_count >= p_max_items or v_conv.last_input_tokens >= p_max_input_tokens
  ) then
    v_conv := null;
  end if;
  if v_conv.id is null then
    -- 한 사람에게 열린 대화는 하나만 둔다.
    update public.assistant_conversations set closed_at = now() where user_id = p_user and closed_at is null;
    update public.assistant_proposals set status = 'expired', resolved_at = now(), pending_note = null
      where user_id = p_user and status = 'pending';
    insert into public.assistant_conversations(user_id, mode, provider, model, prompt_version)
      values (p_user, p_mode, p_provider, case p_mode when 'deep' then p_deep_model else p_chat_model end, p_prompt_version)
      returning * into v_conv;
    v_created := true;
  else
    update public.assistant_proposals set status = 'expired', resolved_at = now(), pending_note = p_expired_note
      where conversation_id = v_conv.id and user_id = p_user and status = 'pending';
  end if;
  select coalesce(jsonb_agg(item order by seq), '[]'::jsonb) into v_items
    from public.assistant_items where conversation_id = v_conv.id;
  select coalesce(jsonb_agg(pending_note order by created_at), '[]'::jsonb) into v_notes
    from public.assistant_proposals where conversation_id = v_conv.id and user_id = p_user and pending_note is not null;
  return jsonb_build_object('conversation_id', v_conv.id, 'created', v_created, 'mode', v_conv.mode,
    'model', v_conv.model, 'items', v_items, 'notes', v_notes);
end;
$$;

create function public.assistant_append_items(
  p_user uuid, p_conversation uuid, p_items jsonb, p_last_input_tokens int, p_notes_delivered boolean
) returns void
language plpgsql
set search_path = public
as $$
declare
  v_count int;
begin
  if jsonb_typeof(p_items) <> 'array' then raise exception 'invalid items'; end if;
  select item_count into v_count from public.assistant_conversations
    where id = p_conversation and user_id = p_user and closed_at is null for update;
  if not found then raise exception 'conversation not open'; end if;
  insert into public.assistant_items(conversation_id, seq, user_id, item)
    select p_conversation, v_count + ordinality, p_user, value from jsonb_array_elements(p_items) with ordinality;
  update public.assistant_conversations set item_count = v_count + jsonb_array_length(p_items),
      last_input_tokens = coalesce(p_last_input_tokens, last_input_tokens), updated_at = now()
    where id = p_conversation;
  if p_notes_delivered then
    update public.assistant_proposals set pending_note = null
      where conversation_id = p_conversation and user_id = p_user and pending_note is not null;
  end if;
end;
$$;

-- 문제가 생긴 대화를 닫는다(다음 말부터 새 대화).
create function public.assistant_close_conversation(p_user uuid, p_conversation uuid) returns void
language sql
set search_path = public
as $$
  update public.assistant_conversations set closed_at = now() where id = p_conversation and user_id = p_user and closed_at is null;
  update public.assistant_proposals set status = 'expired', resolved_at = now(), pending_note = null
    where conversation_id = p_conversation and user_id = p_user and status = 'pending';
$$;

-- 검사를 통과한 제안을 저장한다. 같은 대화에서 아직 답하지 않은 앞의 제안은 새 제안으로 바뀐다.
create function public.assistant_create_proposal(
  p_user uuid, p_conversation uuid, p_turn uuid, p_actions jsonb, p_lines jsonb
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.assistant_conversations where id = p_conversation and user_id = p_user and closed_at is null) then
    raise exception 'conversation not open';
  end if;
  update public.assistant_proposals set status = 'superseded', resolved_at = now()
    where conversation_id = p_conversation and user_id = p_user and status = 'pending';
  insert into public.assistant_proposals(user_id, conversation_id, turn_id, actions, lines)
    values (p_user, p_conversation, p_turn, p_actions, p_lines) returning id into v_id;
  return v_id;
end;
$$;

-- 사용자가 확인 카드에서 고른 결과. 대기 중인 제안만, 한 번만 바뀐다.
-- 승인 응답이 사용자에게 닿지 않았을 수 있으므로(연결 끊김), 앱이 반영을 보고하기 전의 승인된 제안은
-- p_replay_minutes 안에 다시 승인을 보내면 같은 내용을 다시 돌려준다(replay). 상태는 바뀌지 않는다.
create function public.assistant_resolve_proposal(
  p_user uuid, p_proposal uuid, p_decision text, p_note text, p_max_age_minutes int, p_replay_minutes int
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_row public.assistant_proposals;
begin
  if p_decision not in ('accepted', 'declined') then raise exception 'invalid decision'; end if;
  select * into v_row from public.assistant_proposals where id = p_proposal and user_id = p_user for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v_row.status = 'pending' and v_row.created_at < now() - make_interval(mins => p_max_age_minutes) then
    update public.assistant_proposals set status = 'expired', resolved_at = now() where id = p_proposal;
    return jsonb_build_object('status', 'expired');
  end if;
  if v_row.status = 'accepted' and p_decision = 'accepted' and v_row.resolved_at >= now() - make_interval(mins => p_replay_minutes) then
    return jsonb_build_object('status', 'accepted', 'changed', false, 'replay', true, 'actions', v_row.actions, 'lines', v_row.lines);
  end if;
  if v_row.status <> 'pending' then return jsonb_build_object('status', v_row.status, 'changed', false); end if;
  update public.assistant_proposals set status = p_decision, resolved_at = now(), pending_note = p_note where id = p_proposal;
  return jsonb_build_object('status', p_decision, 'changed', true, 'actions', v_row.actions, 'lines', v_row.lines);
end;
$$;

-- 승인한 제안을 앱이 반영했거나(applied) 반영하지 못했거나(failed) 사용자가 되돌렸을 때(undone).
-- applied·failed는 승인 직후에만, undone은 승인·반영 뒤에 받는다.
create function public.assistant_report_proposal(
  p_user uuid, p_proposal uuid, p_result text, p_note text
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_status text;
begin
  if p_result not in ('applied', 'failed', 'undone') then raise exception 'invalid result'; end if;
  select status into v_status from public.assistant_proposals where id = p_proposal and user_id = p_user for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v_status <> 'accepted' and not (v_status = 'applied' and p_result = 'undone') then
    return jsonb_build_object('status', v_status, 'changed', false);
  end if;
  update public.assistant_proposals set status = p_result, resolved_at = now(), pending_note = p_note where id = p_proposal;
  return jsonb_build_object('status', p_result, 'changed', true);
end;
$$;

-- 사용자가 자기 대화 내용을 지운다(비용 숫자는 남고, 답 사본은 지운다).
create function public.assistant_delete_my_history()
returns void
language plpgsql
security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from public.assistant_conversations where user_id = auth.uid();
  update public.assistant_turns set response = null where user_id = auth.uid();
end;
$$;
revoke execute on function public.assistant_delete_my_history() from public, anon;
grant execute on function public.assistant_delete_my_history() to authenticated;

-- 동의를 거두면(동의 행 삭제) 남아 있던 대화 내용도 함께 지운다.
create function public.assistant_consent_withdrawn() returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  delete from public.assistant_conversations where user_id = old.user_id;
  update public.assistant_turns set response = null where user_id = old.user_id and response is not null;
  return old;
end;
$$;
revoke execute on function public.assistant_consent_withdrawn() from public, anon, authenticated;
create trigger assistant_consents_withdrawn after delete on public.assistant_consents
  for each row execute function public.assistant_consent_withdrawn();

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'assistant_purge_expired(int, int)',
    'assistant_begin_turn(uuid, uuid, text, int, int, numeric, numeric, numeric, int)',
    'assistant_finish_turn(uuid, uuid, text, uuid, text, int, int, int, int, int, numeric, jsonb, text)',
    'assistant_usage_today(uuid)',
    'assistant_open_conversation(uuid, uuid, text, text, text, text, text, int, int, text)',
    'assistant_append_items(uuid, uuid, jsonb, int, boolean)',
    'assistant_close_conversation(uuid, uuid)',
    'assistant_create_proposal(uuid, uuid, uuid, jsonb, jsonb)',
    'assistant_resolve_proposal(uuid, uuid, text, text, int, int)',
    'assistant_report_proposal(uuid, uuid, text, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', v_fn);
    execute format('grant execute on function public.%s to service_role', v_fn);
  end loop;
end;
$$;

-- ── 되돌리기(이 파일이 추가한 것만 제거) ──────────────────────────────────
-- drop function if exists public.assistant_set_consent(text), public.assistant_delete_my_history(),
--   public.assistant_purge_expired(int, int),
--   public.assistant_begin_turn(uuid, uuid, text, int, int, numeric, numeric, numeric, int),
--   public.assistant_finish_turn(uuid, uuid, text, uuid, text, int, int, int, int, int, numeric, jsonb, text),
--   public.assistant_usage_today(uuid),
--   public.assistant_open_conversation(uuid, uuid, text, text, text, text, text, int, int, text),
--   public.assistant_append_items(uuid, uuid, jsonb, int, boolean),
--   public.assistant_close_conversation(uuid, uuid),
--   public.assistant_create_proposal(uuid, uuid, uuid, jsonb, jsonb),
--   public.assistant_resolve_proposal(uuid, uuid, text, text, int, int),
--   public.assistant_report_proposal(uuid, uuid, text, text);
-- drop table if exists public.assistant_proposals, public.assistant_turns, public.assistant_items,
--   public.assistant_conversations, public.assistant_consents;
-- drop function if exists public.assistant_consent_withdrawn();
