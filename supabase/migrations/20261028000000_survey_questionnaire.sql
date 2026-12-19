alter table public.questionnaire_responses
  add column if not exists version text,
  add column if not exists task_id text,
  add column if not exists consent_status boolean not null default true,
  add column if not exists eligibility_status text not null default 'eligible',
  add column if not exists q02 text,
  add column if not exists q03 text,
  add column if not exists q04 smallint,
  add column if not exists q05 smallint,
  add column if not exists q06 smallint,
  add column if not exists q07 jsonb,
  add column if not exists q08 smallint,
  add column if not exists q09 smallint,
  add column if not exists q10 smallint,
  add column if not exists q11 smallint,
  add column if not exists q12 smallint,
  add column if not exists q13 smallint,
  add column if not exists q14 smallint,
  add column if not exists q15 smallint,
  add column if not exists q16 smallint,
  add column if not exists q17 smallint,
  add column if not exists q18 smallint,
  add column if not exists q19 text,
  add column if not exists q20 text;

update public.questionnaire_responses responses
set version = sessions.version,
    task_id = sessions.task_id
from public.study_sessions sessions
where sessions.session_id = responses.session_id
  and (responses.version is null or responses.task_id is null);

update public.questionnaire_responses
set eligibility_status = 'ineligible'
where q02 is null or q03 is null
  or q04 is null or q05 is null or q06 is null
  or q07 is null or q08 is null
  or q09 is null or q10 is null or q11 is null or q12 is null
  or q13 is null or q14 is null or q15 is null or q16 is null
  or q17 is null or q18 is null
  or version is null or task_id is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_version_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_version_check check (version in ('V1', 'V2'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_eligibility_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_eligibility_check check (eligibility_status in ('eligible', 'ineligible'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q03_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q03_check check (q03 is null or q03 in ('android', 'iphone', 'other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q07_array_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q07_array_check check (q07 is null or jsonb_typeof(q07) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q19_length_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q19_length_check check (q19 is null or char_length(q19) <= 2000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q20_length_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q20_length_check check (q20 is null or char_length(q20) <= 2000);
  end if;
end;
$$;

create index if not exists questionnaire_responses_version_idx
  on public.questionnaire_responses(version);
create index if not exists questionnaire_responses_task_idx
  on public.questionnaire_responses(task_id);

alter table public.questionnaire_responses
  drop constraint if exists questionnaire_answers_size;
alter table public.questionnaire_responses
  add constraint questionnaire_answers_size
  check (octet_length(additional_answers::text) <= 24000);

create or replace function public.ingest_questionnaire(p_response jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_response_id uuid := (p_response ->> 'response_id')::uuid;
  v_session_id uuid := (p_response ->> 'session_id')::uuid;
  v_participant_id text := p_response ->> 'participant_id';
  v_version text := p_response ->> 'version';
  v_task_id text := p_response ->> 'task_id';
  v_answers jsonb := p_response -> 'answers';
  v_existing_response_id uuid;
  v_existing_answers jsonb;
  v_inserted_response_id uuid;
  v_q07 jsonb := v_answers -> 'q07';
begin
  if p_response ->> 'consent_status' is distinct from 'true'
    or p_response ->> 'eligibility_status' is distinct from 'eligible'
    or v_participant_id !~ '^P-[A-Z0-9]{6,20}$'
    or v_version not in ('V1', 'V2')
    or length(v_task_id) not between 1 and 64
    or jsonb_typeof(v_answers) is distinct from 'object'
    or not (v_answers ?& array[
      'q02', 'q03', 'q04', 'q05', 'q06', 'q07', 'q08', 'q09', 'q10',
      'q11', 'q12', 'q13', 'q14', 'q15', 'q16', 'q17', 'q18', 'q19', 'q20'
    ]) then
    raise exception 'invalid questionnaire context';
  end if;

  if exists (
    select 1 from jsonb_object_keys(v_answers) as answer_keys(key)
    where key !~ '^q(0[2-9]|1[0-9]|20)$'
  ) then
    raise exception 'questionnaire contains unsupported answers';
  end if;

  if not exists (
    select 1 from public.study_sessions
    where session_id = v_session_id
      and participant_id = v_participant_id
      and version = v_version
      and task_id = v_task_id
      and completed_at is not null
  ) then
    raise exception 'completed session not found';
  end if;

  if coalesce(v_answers ->> 'q02', '') not in ('18_24', '25_34', '35_44', '45_or_above')
    or coalesce(v_answers ->> 'q03', '') not in ('android', 'iphone', 'other')
    or coalesce((v_answers ->> 'q04')::integer, 0) not between 1 and 5
    or coalesce((v_answers ->> 'q05')::integer, 0) not between 1 and 5
    or coalesce((v_answers ->> 'q06')::integer, 0) not between 1 and 5
    or coalesce((v_answers ->> 'q08')::integer, 0) not between 1 and 5 then
    raise exception 'ineligible or invalid profile answers';
  end if;

  if jsonb_typeof(v_q07) is distinct from 'array'
    or jsonb_array_length(v_q07) < 1
    or exists (
      select 1 from jsonb_array_elements_text(v_q07) as choices(value)
      where value not in (
        'wrong_recipient', 'incorrect_account_number', 'incorrect_amount',
        'missing_information', 'confusing_error_messages', 'none', 'other'
      )
    )
    or ((v_q07 ? 'none') and jsonb_array_length(v_q07) > 1) then
    raise exception 'invalid Q07 selections';
  end if;

  if exists (
    select 1
    from generate_series(9, 18) as questions(number)
    where coalesce((v_answers ->> ('q' || lpad(number::text, 2, '0')))::integer, 0) not between 1 and 5
  ) then
    raise exception 'invalid Likert answer';
  end if;

  if (jsonb_typeof(v_answers -> 'q19') is distinct from 'string'
      and jsonb_typeof(v_answers -> 'q19') is distinct from 'null')
    or (jsonb_typeof(v_answers -> 'q20') is distinct from 'string'
      and jsonb_typeof(v_answers -> 'q20') is distinct from 'null')
    or char_length(coalesce(v_answers ->> 'q19', '')) > 2000
    or char_length(coalesce(v_answers ->> 'q20', '')) > 2000 then
    raise exception 'invalid open-ended answer';
  end if;

  insert into public.questionnaire_responses (
    response_id, session_id, participant_id, version, task_id,
    consent_status, eligibility_status, satisfaction_response, confidence_response,
    additional_answers, q02, q03, q04, q05, q06, q07, q08,
    q09, q10, q11, q12, q13, q14, q15, q16, q17, q18, q19, q20
  ) values (
    v_response_id, v_session_id, v_participant_id, v_version, v_task_id,
    true, 'eligible', (v_answers ->> 'q17')::smallint, (v_answers ->> 'q12')::smallint,
    v_answers, v_answers ->> 'q02', v_answers ->> 'q03',
    (v_answers ->> 'q04')::smallint, (v_answers ->> 'q05')::smallint,
    (v_answers ->> 'q06')::smallint, v_q07, (v_answers ->> 'q08')::smallint,
    (v_answers ->> 'q09')::smallint, (v_answers ->> 'q10')::smallint,
    (v_answers ->> 'q11')::smallint, (v_answers ->> 'q12')::smallint,
    (v_answers ->> 'q13')::smallint, (v_answers ->> 'q14')::smallint,
    (v_answers ->> 'q15')::smallint, (v_answers ->> 'q16')::smallint,
    (v_answers ->> 'q17')::smallint, (v_answers ->> 'q18')::smallint,
    nullif(v_answers ->> 'q19', ''), nullif(v_answers ->> 'q20', '')
  )
  on conflict (session_id) do nothing
  returning response_id into v_inserted_response_id;

  if v_inserted_response_id is not null then
    return v_inserted_response_id;
  end if;

  select response_id, additional_answers into v_existing_response_id, v_existing_answers
  from public.questionnaire_responses
  where session_id = v_session_id
    and participant_id = v_participant_id
    and version = v_version
    and task_id = v_task_id;

  if v_existing_response_id is distinct from v_response_id
    or v_existing_answers is distinct from v_answers then
    raise exception 'a different questionnaire response already exists for this session';
  end if;

  return v_existing_response_id;
end;
$$;

revoke all on function public.ingest_questionnaire(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_questionnaire(jsonb) to service_role;
