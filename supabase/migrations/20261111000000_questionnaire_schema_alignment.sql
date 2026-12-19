begin;

alter table public.questionnaire_responses
  add column if not exists version text,
  add column if not exists task_id text,
  add column if not exists consent_status boolean,
  add column if not exists eligibility_status text,
  add column if not exists age_18_confirmed boolean,
  add column if not exists q02 text,
  add column if not exists q03 text,
  add column if not exists q04 smallint,
  add column if not exists q05 smallint,
  add column if not exists q06 smallint,
  add column if not exists q07 jsonb,
  add column if not exists q07_other text,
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

do $$
declare
  v_question integer;
begin
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_version_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_version_check check (version is null or version in ('V1', 'V2'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_eligibility_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_eligibility_check
      check (eligibility_status is null or eligibility_status in ('eligible', 'ineligible'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q02_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q02_check
      check (q02 is null or q02 in ('18_24', '25_34', '35_44', '45_or_above', 'prefer_not_to_say'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q03_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q03_check
      check (q03 is null or q03 in ('android', 'iphone', 'other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q07_array_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q07_array_check
      check (q07 is null or jsonb_typeof(q07) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q07_other_length_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q07_other_length_check
      check (q07_other is null or char_length(q07_other) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q19_length_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q19_length_check
      check (q19 is null or char_length(q19) <= 2000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questionnaire_q20_length_check') then
    alter table public.questionnaire_responses
      add constraint questionnaire_q20_length_check
      check (q20 is null or char_length(q20) <= 2000);
  end if;

  foreach v_question in array array[4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
  loop
    if not exists (
      select 1
      from pg_constraint
      where conname = format('questionnaire_q%s_scale_check', lpad(v_question::text, 2, '0'))
    ) then
      execute format(
        'alter table public.questionnaire_responses add constraint %I check (%I is null or %I between 1 and 5)',
        format('questionnaire_q%s_scale_check', lpad(v_question::text, 2, '0')),
        format('q%s', lpad(v_question::text, 2, '0')),
        format('q%s', lpad(v_question::text, 2, '0'))
      );
    end if;
  end loop;
end;
$$;

alter table public.questionnaire_responses
  drop constraint if exists questionnaire_answers_size;
alter table public.questionnaire_responses
  add constraint questionnaire_answers_size
  check (octet_length(additional_answers::text) <= 24000);

create index if not exists questionnaire_responses_version_idx
  on public.questionnaire_responses(version);
create index if not exists questionnaire_responses_task_idx
  on public.questionnaire_responses(task_id);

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
  v_q07 jsonb;
  v_q07_other jsonb;
begin
  if p_response ->> 'consent_status' is distinct from 'true'
    or p_response ->> 'eligibility_status' is distinct from 'eligible'
    or v_participant_id !~ '^P-[A-Z0-9]{6,20}$'
    or v_version not in ('V1', 'V2')
    or length(v_task_id) not between 1 and 64
    or v_response_id is null
    or v_session_id is null
    or jsonb_typeof(v_answers) is distinct from 'object'
    or not (v_answers ?& array[
      'q02', 'q03', 'q04', 'q05', 'q06', 'q07', 'q07_other', 'q08',
      'q09', 'q10', 'q11', 'q12', 'q13', 'q14', 'q15', 'q16', 'q17',
      'q18', 'q19', 'q20', 'age_18_confirmed'
    ]) then
    raise exception 'invalid questionnaire context';
  end if;

  if exists (
    select 1 from jsonb_object_keys(v_answers) as answer_keys(key)
    where key !~ '^(q(0[2-9]|1[0-9]|20)|q07_other|age_18_confirmed)$'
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

  if coalesce(v_answers ->> 'q02', '') not in (
      '18_24', '25_34', '35_44', '45_or_above', 'prefer_not_to_say'
    )
    or v_answers -> 'age_18_confirmed' is distinct from 'true'::jsonb
    or coalesce(v_answers ->> 'q03', '') not in ('android', 'iphone', 'other')
    or coalesce((v_answers ->> 'q04')::integer, 0) not between 1 and 5
    or coalesce((v_answers ->> 'q05')::integer, 0) not between 1 and 5
    or coalesce((v_answers ->> 'q06')::integer, 0) not between 1 and 5
    or coalesce((v_answers ->> 'q08')::integer, 0) not between 1 and 5 then
    raise exception 'ineligible or invalid profile answers';
  end if;

  if exists (
    select 1
    from generate_series(9, 18) as questions(number)
    where coalesce((v_answers ->> ('q' || lpad(number::text, 2, '0')))::integer, 0) not between 1 and 5
  ) then
    raise exception 'invalid Likert answer';
  end if;

  v_q07 := v_answers -> 'q07';
  v_q07_other := v_answers -> 'q07_other';
  if jsonb_typeof(v_q07) is distinct from 'array' then
    raise exception 'invalid Q07 selections';
  end if;
  if jsonb_array_length(v_q07) < 1 then
    raise exception 'invalid Q07 selections';
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(v_q07) as choices(value)
    where value not in (
      'wrong_recipient', 'incorrect_account_number', 'incorrect_amount',
      'missing_information', 'confusing_error_messages', 'none', 'other'
    )
  )
    or (select count(*) from jsonb_array_elements_text(v_q07))
      <> (select count(distinct value) from jsonb_array_elements_text(v_q07) as choices(value))
    or ((v_q07 ? 'none') and jsonb_array_length(v_q07) > 1) then
    raise exception 'invalid Q07 selections';
  end if;

  if v_q07 ? 'other' then
    if jsonb_typeof(v_q07_other) is distinct from 'string'
      or regexp_replace(coalesce(v_answers ->> 'q07_other', ''), '[[:space:]]', '', 'g') = ''
      or char_length(v_answers ->> 'q07_other') > 500 then
      raise exception 'Q07 Other requires a meaningful description';
    end if;
  elsif jsonb_typeof(v_q07_other) is distinct from 'null' then
    raise exception 'Q07 Other text must be empty unless Other is selected';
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
    additional_answers, age_18_confirmed, q02, q03, q04, q05, q06, q07,
    q07_other, q08, q09, q10, q11, q12, q13, q14, q15, q16, q17, q18, q19, q20
  ) values (
    v_response_id, v_session_id, v_participant_id, v_version, v_task_id,
    true, 'eligible', (v_answers ->> 'q17')::smallint, (v_answers ->> 'q12')::smallint,
    v_answers, true, v_answers ->> 'q02', v_answers ->> 'q03',
    (v_answers ->> 'q04')::smallint, (v_answers ->> 'q05')::smallint,
    (v_answers ->> 'q06')::smallint, v_q07, nullif(v_answers ->> 'q07_other', ''),
    (v_answers ->> 'q08')::smallint, (v_answers ->> 'q09')::smallint,
    (v_answers ->> 'q10')::smallint, (v_answers ->> 'q11')::smallint,
    (v_answers ->> 'q12')::smallint, (v_answers ->> 'q13')::smallint,
    (v_answers ->> 'q14')::smallint, (v_answers ->> 'q15')::smallint,
    (v_answers ->> 'q16')::smallint, (v_answers ->> 'q17')::smallint,
    (v_answers ->> 'q18')::smallint,
    nullif(v_answers ->> 'q19', ''), nullif(v_answers ->> 'q20', '')
  )
  on conflict (session_id) do nothing
  returning response_id into v_inserted_response_id;

  if v_inserted_response_id is not null then
    return v_inserted_response_id;
  end if;

  select response_id, additional_answers
  into v_existing_response_id, v_existing_answers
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

commit;
