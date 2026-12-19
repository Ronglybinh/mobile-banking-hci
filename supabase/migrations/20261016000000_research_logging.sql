create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.participants (
  participant_id text primary key,
  created_at timestamptz not null default now(),
  constraint participants_id_format check (participant_id ~ '^P-[A-Z0-9]{6,20}$')
);

create table if not exists public.study_sessions (
  session_id uuid primary key,
  participant_id text not null references public.participants(participant_id),
  version text not null check (version in ('V1', 'V2')),
  task_id text not null check (length(task_id) between 1 and 64),
  started_at timestamptz,
  completed_at timestamptz,
  task_success boolean,
  task_completion_time_ms bigint check (task_completion_time_ms is null or task_completion_time_ms >= 0),
  created_at timestamptz not null default now(),
  constraint completed_session_has_start check (completed_at is null or started_at is not null)
);

create table if not exists public.research_events (
  event_id uuid primary key,
  session_id uuid not null references public.study_sessions(session_id),
  participant_id text not null references public.participants(participant_id),
  version text not null check (version in ('V1', 'V2')),
  task_id text not null,
  event_type text not null check (event_type in (
    'consent_given',
    'transaction_started',
    'transaction_completed',
    'input_error',
    'validation_failed',
    'autofill_suggested',
    'autofill_accepted',
    'correction_suggested',
    'correction_accepted',
    'correction_rejected',
    'correction_time',
    'suggested_amounts_shown',
    'suggested_amount_selected',
    'task_matching_warning',
    'task_completion_time',
    'satisfaction_response',
    'confidence_response',
    'questionnaire_submitted',
    'task_instructions_viewed',
    'back_navigation',
    'task_abandoned'
  )),
  timestamp timestamptz not null,
  received_at timestamptz not null default now(),
  event_data jsonb not null default '{}'::jsonb,
  constraint event_data_size check (octet_length(event_data::text) <= 4096)
);

create table if not exists public.questionnaire_responses (
  response_id uuid primary key default extensions.gen_random_uuid(),
  session_id uuid not null unique references public.study_sessions(session_id),
  participant_id text not null references public.participants(participant_id),
  satisfaction_response smallint not null check (satisfaction_response between 1 and 5),
  confidence_response smallint not null check (confidence_response between 1 and 5),
  additional_answers jsonb not null default '{}'::jsonb,
  submitted_at timestamptz not null default now(),
  constraint questionnaire_answers_size check (octet_length(additional_answers::text) <= 4096)
);

create table if not exists public.researcher_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('researcher', 'admin')),
  created_at timestamptz not null default now()
);

create index if not exists study_sessions_participant_idx on public.study_sessions(participant_id);
create index if not exists study_sessions_version_idx on public.study_sessions(version);
create index if not exists study_sessions_task_idx on public.study_sessions(task_id);
create index if not exists research_events_session_idx on public.research_events(session_id);
create index if not exists research_events_participant_idx on public.research_events(participant_id);
create index if not exists research_events_version_idx on public.research_events(version);
create index if not exists research_events_task_idx on public.research_events(task_id);
create index if not exists research_events_timestamp_idx on public.research_events(timestamp desc);
create index if not exists research_events_type_idx on public.research_events(event_type);
create index if not exists questionnaire_responses_participant_idx on public.questionnaire_responses(participant_id);
create index if not exists questionnaire_responses_submitted_idx on public.questionnaire_responses(submitted_at desc);

alter table public.participants enable row level security;
alter table public.study_sessions enable row level security;
alter table public.research_events enable row level security;
alter table public.questionnaire_responses enable row level security;
alter table public.researcher_access enable row level security;

create or replace function public.current_user_is_researcher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.researcher_access access
    where access.user_id = (select auth.uid())
      and access.role in ('researcher', 'admin')
  );
$$;

revoke all on function public.current_user_is_researcher() from public, anon;
grant execute on function public.current_user_is_researcher() to authenticated;

create policy researcher_access_read_self
on public.researcher_access for select to authenticated
using (user_id = (select auth.uid()));

create policy researchers_read_participants
on public.participants for select to authenticated
using ((select public.current_user_is_researcher()));

create policy researchers_read_sessions
on public.study_sessions for select to authenticated
using ((select public.current_user_is_researcher()));

create policy researchers_read_events
on public.research_events for select to authenticated
using ((select public.current_user_is_researcher()));

create policy researchers_read_questionnaires
on public.questionnaire_responses for select to authenticated
using ((select public.current_user_is_researcher()));

revoke all on public.participants, public.study_sessions, public.research_events,
  public.questionnaire_responses, public.researcher_access from anon, authenticated;
grant select on public.participants, public.study_sessions, public.research_events,
  public.questionnaire_responses, public.researcher_access to authenticated;

create or replace function public.ingest_research_event(p_event jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid := (p_event ->> 'event_id')::uuid;
  v_session_id uuid := (p_event ->> 'session_id')::uuid;
  v_participant_id text := p_event ->> 'participant_id';
  v_version text := p_event ->> 'version';
  v_task_id text := p_event ->> 'task_id';
  v_event_type text := p_event ->> 'event_type';
  v_timestamp timestamptz := (p_event ->> 'timestamp')::timestamptz;
  v_event_data jsonb := coalesce(p_event -> 'event_data', '{}'::jsonb);
  v_inserted integer;
begin
  if v_participant_id !~ '^P-[A-Z0-9]{6,20}$'
    or v_version not in ('V1', 'V2')
    or length(v_task_id) not between 1 and 64 then
    raise exception 'invalid event context';
  end if;

  insert into public.participants (participant_id)
  values (v_participant_id)
  on conflict (participant_id) do nothing;

  insert into public.study_sessions (session_id, participant_id, version, task_id, started_at)
  values (
    v_session_id, v_participant_id, v_version, v_task_id,
    case when v_event_type = 'transaction_started' then v_timestamp else null end
  )
  on conflict (session_id) do nothing;

  if not exists (
    select 1 from public.study_sessions
    where session_id = v_session_id
      and participant_id = v_participant_id
      and version = v_version
      and task_id = v_task_id
  ) then
    raise exception 'session context mismatch';
  end if;

  insert into public.research_events (
    event_id, session_id, participant_id, version, task_id, event_type, timestamp, event_data
  ) values (
    v_event_id, v_session_id, v_participant_id, v_version, v_task_id,
    v_event_type, v_timestamp, v_event_data
  )
  on conflict (event_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    return false;
  end if;

  if v_event_type = 'transaction_started' then
    update public.study_sessions
      set started_at = coalesce(started_at, v_timestamp)
      where session_id = v_session_id;
  elsif v_event_type = 'transaction_completed' then
    update public.study_sessions
      set completed_at = v_timestamp,
          task_success = (v_event_data ->> 'task_success')::boolean
      where session_id = v_session_id;
  elsif v_event_type = 'task_completion_time' then
    update public.study_sessions
      set task_completion_time_ms = (v_event_data ->> 'duration_ms')::bigint
      where session_id = v_session_id;
  end if;

  return true;
end;
$$;

revoke all on function public.ingest_research_event(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_research_event(jsonb) to service_role;

create or replace function public.ingest_questionnaire(p_response jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_response_id uuid;
  v_session_id uuid := (p_response ->> 'session_id')::uuid;
  v_participant_id text := p_response ->> 'participant_id';
begin
  if not exists (
    select 1 from public.study_sessions
    where session_id = v_session_id
      and participant_id = v_participant_id
      and completed_at is not null
  ) then
    raise exception 'completed session not found';
  end if;

  insert into public.questionnaire_responses (
    session_id, participant_id, satisfaction_response, confidence_response, additional_answers
  ) values (
    v_session_id,
    v_participant_id,
    (p_response ->> 'satisfaction_response')::smallint,
    (p_response ->> 'confidence_response')::smallint,
    coalesce(p_response -> 'additional_answers', '{}'::jsonb)
  )
  on conflict (session_id) do update
    set satisfaction_response = excluded.satisfaction_response,
        confidence_response = excluded.confidence_response,
        additional_answers = excluded.additional_answers,
        submitted_at = now()
  returning response_id into v_response_id;

  return v_response_id;
end;
$$;

revoke all on function public.ingest_questionnaire(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_questionnaire(jsonb) to service_role;

create or replace view public.research_dashboard_stats
with (security_invoker = true)
as
with event_totals as (
  select
    count(*) filter (where event_type = 'input_error') as input_errors,
    count(*) filter (where event_type = 'validation_failed') as validation_failures,
    count(*) filter (where event_type = 'correction_suggested') as correction_suggestions,
    count(*) filter (where event_type = 'correction_accepted') as correction_accepted,
    count(*) filter (where event_type = 'autofill_accepted') as autofill_accepted
  from public.research_events
),
session_totals as (
  select
    count(*) as total_sessions,
    count(*) filter (where version = 'V1') as v1_sessions,
    count(*) filter (where version = 'V2') as v2_sessions,
    avg(task_completion_time_ms) as avg_task_completion_time_ms,
    round(100.0 * count(*) filter (where task_success is true)
      / nullif(count(*) filter (where completed_at is not null), 0), 2) as task_success_rate
  from public.study_sessions
),
response_totals as (
  select avg(satisfaction_response) as average_satisfaction,
    avg(confidence_response) as average_confidence
  from public.questionnaire_responses
)
select
  (select count(*) from public.participants) as total_participants,
  session_totals.*,
  event_totals.*,
  response_totals.*
from session_totals cross join event_totals cross join response_totals;

create or replace view public.research_version_comparison
with (security_invoker = true)
as
with error_counts as (
  select session_id, count(*) filter (where event_type = 'input_error') as input_error_count
  from public.research_events group by session_id
),
version_events as (
  select session_id,
    count(*) filter (where event_type = 'autofill_accepted') as autofill_accepted,
    count(*) filter (where event_type = 'correction_accepted') as correction_accepted
  from public.research_events group by session_id
),
session_rows as (
  select sessions.*, coalesce(error_counts.input_error_count, 0) as input_error_count,
    coalesce(version_events.autofill_accepted, 0) as autofill_accepted,
    coalesce(version_events.correction_accepted, 0) as correction_accepted,
    questionnaires.satisfaction_response, questionnaires.confidence_response
  from public.study_sessions sessions
  left join error_counts on error_counts.session_id = sessions.session_id
  left join version_events on version_events.session_id = sessions.session_id
  left join public.questionnaire_responses questionnaires on questionnaires.session_id = sessions.session_id
)
select
  version,
  count(*) as session_count,
  avg(task_completion_time_ms)::numeric(14, 2) as avg_task_completion_time_ms,
  avg(input_error_count)::numeric(14, 2) as avg_input_errors,
  round(100.0 * count(*) filter (where task_success is true)
    / nullif(count(*) filter (where completed_at is not null), 0), 2) as task_success_rate,
  avg(satisfaction_response)::numeric(4, 2) as average_satisfaction,
  avg(confidence_response)::numeric(4, 2) as average_confidence,
  sum(autofill_accepted) as autofill_accepted,
  sum(correction_accepted) as correction_accepted
from session_rows
group by version;

grant select on public.research_dashboard_stats, public.research_version_comparison to authenticated;
