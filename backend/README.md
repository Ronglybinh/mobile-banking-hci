# Supabase research collection

The project has two explicit modes:

- **Demo/local-only (default):** no centralized service is contacted. Browser storage is not a research dataset.
- **Centralized:** the browser posts consented, allowlisted events to the `research-collector` Edge Function. The service uses a server-side service-role key to call restricted database RPCs. Researchers read data only after Supabase Auth and a database role check.

Do not deploy this for participant research until the approved Ethics Form values are configured, consent wording and retention policy are confirmed by the responsible researcher, and origin/access provisioning are reviewed.

## 1. Connect the existing Supabase project

The live project was inspected after a questionnaire save failed: `questionnaire_responses` had only the original seven columns, and `public.ingest_questionnaire` expected top-level `satisfaction_response` and `confidence_response`. The current collector sends answers inside `answers`, so the old RPC inserted NULL into the required satisfaction column. After explicit approval, `supabase/migrations/20261111000000_questionnaire_schema_alignment.sql` was applied to the existing project. It adds the survey columns without rewriting existing rows, maps Q17/Q12 to the legacy required columns, and replaces the unsafe response upsert with an identical-retry check. The remote project still has no migration history entries; do not run `supabase db push`, replay old migrations, or reset the database until its migration baseline is reconciled.

1. The repository has older migration files that are not recorded in the remote migration history. Do not run `npx supabase db push`, `db reset`, or replay those files against production. For reference, inspect the applied schema-alignment migration:

```powershell
Get-Content .\supabase\migrations\20261111000000_questionnaire_schema_alignment.sql -Raw
```

This migration has already been applied to the linked production project. Before any future migration deployment, reconcile the remote migration history with the live schema; do not use `db push` as a shortcut.

2. In Supabase, open the existing project and go to **Project Settings → API Keys** (older Dashboard layouts may show **Project Settings → API**). Copy the **Project URL**, a **Publishable key** beginning with `sb_publishable_`, and the legacy **anon/public JWT** from the Legacy API Keys section. The legacy anon key is public; do not copy the `service_role` or Secret key. The URL looks like `https://YOUR_PROJECT_REF.supabase.co`.
3. In **Edge Function Secrets**, set only these custom values:

   - `RESEARCH_SESSION_HMAC_SECRET`: a randomly generated value of at least 32 characters.
   - `ALLOWED_ORIGINS`: the comma-separated, exact origins `http://localhost:8001,https://almanac-dividable-extending.ngrok-free.dev` (scheme and host only; no trailing slash or path). The localhost origin is for controlled local testing; keep the official HTTPS origin for public use. No wildcard origins are accepted.

Do **not** create secrets named `SUPABASE_*`: Supabase reserves that prefix and injects its own URL, Publishable/anon keys, and Secret/service-role keys into Edge Functions. The collector uses those injected values; Publishable keys are accepted from the injected `SUPABASE_PUBLISHABLE_KEYS` list, and database writes use the injected server-only Secret/service-role key. Do not copy any Secret/service-role key, database password, or HMAC value into website files, chat, or source control. Secret values can be entered in the Dashboard or set locally with `npx supabase secrets set NAME=value`; they do not belong in `research-config.js`.

From the project root, configure the exact CORS origins using PowerShell (this updates only the origin allowlist; keep the existing HMAC secret unchanged):

```powershell
npx supabase secrets set "ALLOWED_ORIGINS=http://localhost:8001,https://almanac-dividable-extending.ngrok-free.dev"
```

The function only answers preflight for an allowlisted `Origin`, `POST`, and the `authorization`, `apikey`, and `content-type` request headers. A missing or unlisted origin receives no `Access-Control-Allow-Origin` header.

4. From the project root, deploy only the existing Edge Function:

```powershell
npx supabase functions deploy research-collector
```

`YOUR_PROJECT_REF` is the hostname prefix of the Project URL. The function URL is `https://YOUR_PROJECT_REF.supabase.co/functions/v1/research-collector`. Its Dashboard location is **Edge Functions → research-collector → Details**.

`supabase/config.toml` sets `verify_jwt = true`. Keep **Verify JWT with legacy secret** ON in the `research-collector` Dashboard settings. The Supabase gateway checks the `Authorization` bearer token before the request reaches the function; a Publishable key (`sb_publishable_...`) is not a JWT and cannot satisfy this check. The browser therefore sends the Publishable key in `apikey` and the public legacy anon JWT as `Authorization: Bearer <legacy-anon-jwt>`. The function separately checks the `apikey` against Supabase's injected public keys. Its HMAC-signed session token is sent in the JSON body for later event/questionnaire requests; the gateway does not use that body token for JWT verification.

5. In VS Code, open `backend/research-config.js` and set the public configuration:

   ```js
   window.RESEARCH_BACKEND_CONFIG = {
     enabled: true,
     supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
     publishableKey: 'sb_publishable_...',
     anonKey: 'YOUR_LEGACY_ANON_PUBLIC_JWT',
     collectorUrl: 'https://YOUR-PROJECT.supabase.co/functions/v1/research-collector'
   };
   ```

Use values copied from the **same** project. `publishableKey` is sent as `apikey`; `anonKey` is sent as the bearer `Authorization` token and must be the legacy anon JWT, not the Publishable key. Both values are public client credentials and neither authenticates a participant. Never use a Secret/service-role key here. Keep `enabled: false` until the function is deployed, its custom secrets are set, and the URL/key/origin match. The existing PowerShell server and ngrok URL remain the public hosting path.

The request body is JSON: session creation sends `type: "session_start"` with consent, participant/session IDs, version, task, age group, and timestamp; later event submissions send `type: "event"` with the returned `session_token` and one event; questionnaire submission sends `type: "questionnaire"` with the session token, response/session metadata, and validated answers. The session token is not an identity credential.

## 2. Provision researchers

1. In the dashboard, open **Authentication → Users → Add user** (or **Add user → Create new user**). Enter the researcher's email and set a temporary password. Do not enable public registration for the dashboard.
2. In the Users table, copy the new user's UUID. Open **SQL Editor → New query**, replace the UUID below, select role `researcher`, and click **Run**. For an administrator, explicitly use `admin` instead:

   ```sql
   insert into public.researcher_access (user_id, role)
   values ('PASTE_AUTH_USER_UUID_HERE', 'researcher')
   on conflict (user_id) do update set role = excluded.role;
   ```
3. Open the deployed `research-logs.html` page, sign in using the researcher account, and confirm the signed-in role and rows. The dashboard checks the role; PostgreSQL RLS independently restricts database reads.
4. To remove access, open SQL Editor and run `delete from public.researcher_access where user_id = 'PASTE_AUTH_USER_UUID_HERE';`. Have the user sign out.

## Password recovery for researchers

The Research Logs sign-in uses Supabase Auth for the existing account; it does not register or duplicate users. If a confirmed researcher sees “Invalid login credentials,” verify that they are using the same project as `backend/research-config.js` and request a password reset if the password is unknown. A confirmed email only verifies ownership; it does not confirm that the entered password is correct.

The dashboard requests recovery email through `supabase.auth.resetPasswordForEmail()` and updates the password through `supabase.auth.updateUser()`. It never handles a service-role/Secret key, and changing a password does not grant dashboard access: the existing `researcher_access` role check and database RLS remain required.

In Supabase **Authentication → URL Configuration → Redirect URLs**, allow the exact local callback `http://localhost:8001/research-logs.html` before testing locally. The app supplies that current page URL as `redirectTo`; the older `localhost:3000` invitation link is not changed retroactively. For the hosted site, separately allow its exact HTTPS `research-logs.html` URL before requesting hosted reset emails. If a custom invite or reset email template hardcodes `localhost:3000`, update it to use Supabase's `{{ .ConfirmationURL }}` rather than a fixed URL. Do not change the production Site URL or deploy anything just to test localhost. After opening a valid link from the mailbox, enter and confirm a new password on Research Logs. An expired or previously used link must be replaced with a fresh reset request.

The dashboard offers filtered event logs and database-derived session comparisons. Its **Survey Responses** tab is restricted to authenticated researcher/admin accounts and filters on version, participant ID, task ID, and submission date. CSV and genuine XLSX survey exports contain one row per response/session, separate Q02–Q20 columns, and 0/1 columns for each Q07 selection. Q09–Q18 remain numeric; XLSX export loads the SheetJS browser module from its CDN, so allow that resource in the deployment's network/CSP policy or the export will report a visible error.

## Data and privacy boundaries

- Q01 consent and age eligibility are required before a session token is issued. The token is HMAC-signed, short-lived, and bound to participant ID, session ID, version, task, and the age-group screening result. Under-18 and unconfirmed participants are not sent to the collector; “Prefer not to say” is allowed only with an affirmative 18+ confirmation.
- This is a public, self-reported survey. Anyone able to call the public endpoint can choose participant/session fields, claim consent and eligibility, and submit events that appear to complete a task. The Publishable key, legacy anon JWT, allowed Origin, and HMAC session token do not prove participant identity, valid consent, or actual task completion. Do not describe those fields or completion metrics as independently verified; if verified enrollment is required, do not use the open-survey flow.
- The browser submits event categories and timing, never transfer field values. The collector validates exact event-data key sets and limits size, timestamp, origin, and request rate.
- The collector's rate limit is an in-memory counter per function instance, not a durable or global quota. Treat it as best-effort abuse throttling, not a guarantee against distributed or repeated submissions.
- The public Publishable key may be present in browser code. The Supabase Secret/service-role key and HMAC secret must remain server-side.
- RLS allows authenticated researchers/admins to read study data. Participant writes are not granted directly; writes go through service-role-only database functions from the Edge Function.
- Each submitted questionnaire stores response ID, participant/session/version/task IDs, submission time, consent and eligibility status, Q02–Q20, `age_18_confirmed`, Q07 as structured choices, and the optional `q07_other` text. Q07 “Other” requires non-whitespace content, and “None” cannot be combined with another choice. Q08 retains the 1–5 scale (Never to Very often); Q09–Q18 are integer values 1–5. Q19/Q20 are stored as supplied (up to 2,000 characters each); participants are told not to include identifying or financial information. The dashboard renders text with `textContent` and spreadsheet exports escape formula-leading text.
- A response is unique by both response ID and session ID. Retries with the same response ID and identical answers return the existing ID; a conflicting submission cannot overwrite an existing response. V1 and V2 sessions for one participant remain separate rows.
- The pre-consent screen reads the duration, retention, storage location, and withdrawal contact from `STUDY_DATA.ethics` in `js/data.js`. Empty settings block consent; populate these values only from the approved Ethics Form.
- This prototype does not provide institutional ethics approval, retention/deletion workflows, or a formal privacy review. Establish those before collecting real participant data.

## Verification before use

1. Run the manual consent, age-screening, Q07, back-navigation, post-test, and retry checks in the root README on both V1 and V2.
2. In Supabase **Table Editor → research_events**, verify a consented test session has rows and record event IDs. Compare this to the matching participant/session in Research Logs; do not treat localStorage as database evidence.
3. In **SQL Editor**, verify unauthenticated reads are denied and the signed-in user without a `researcher_access` row sees no data. Then verify the provisioned researcher/admin can read the test rows. Avoid testing only as the SQL Editor's default `postgres` role. For a SQL-editor RLS check, replace each UUID and run each transaction as a separate query. A non-researcher should see `0`; a researcher should see the real row count:

   ```sql
   begin;
   set local role authenticated;
   set local request.jwt.claim.sub = 'AUTH_USER_UUID_WITHOUT_A_RESEARCHER_ROLE';
   select count(*) from public.research_events;
   rollback;
   ```

   ```sql
   begin;
   set local role authenticated;
   set local request.jwt.claim.sub = 'AUTHORIZED_RESEARCHER_AUTH_USER_UUID';
   select count(*) from public.research_events;
   rollback;
   ```

   A public/anon read must be denied. In the SQL Editor, test separately:

   ```sql
   begin;
   set local role anon;
   select count(*) from public.research_events;
   rollback;
   ```

4. Compare the dashboard's session summaries with the unfiltered/event-filtered equivalents below. Event-type filtering filters displayed/exported events and selects sessions containing that event; V1/V2 metrics count all events for those selected sessions.

   ```sql
   with input_errors as (
     select session_id, count(*) filter (where event_type = 'input_error') as input_error_count
     from public.research_events
     group by session_id
   )
   select
     s.version,
     count(*) as task_sessions,
     count(*) filter (where s.completed_at is not null) as completed,
     round(
       100.0 * count(*) filter (where s.task_success is true)
       / nullif(count(*) filter (where s.completed_at is not null), 0), 1
     ) as success_rate_percent,
     round(avg(s.task_completion_time_ms) filter (where s.completed_at is not null) / 1000.0, 2) as average_time_seconds,
     round(avg(coalesce(e.input_error_count, 0)), 2) as average_input_errors
   from public.study_sessions s
   left join input_errors e on e.session_id = s.session_id
   where s.started_at is not null
   group by s.version
   order by s.version;
   ```

5. Compare `questionnaire_responses` response IDs, session IDs, and row count with the dashboard survey export. Confirm one row per session, numeric Q09–Q18 values, and Q07 binary columns. Open the XLSX in Excel and test `AVERAGE` on a Likert column.
6. Submit the same response ID/answers twice and verify the row count remains one; then try a different response ID or changed answers for the same session and verify no overwrite occurs. Test anonymous and non-researcher reads; both must return no survey data, while an authorized researcher can query and export real rows.
7. Export filtered event and survey lists to CSV and XLSX. Compare event IDs or response/session IDs and data-row counts (excluding CSV headers) against the exact same database filters. Retain the query results and downloaded files as evidence.
8. Open the deployed participant site and Research Logs on the target phone at the production origin. Check the actual device viewport, sign-in, filtering, and scrolling; record device/browser and date.

Until a real project is configured and these checks pass, centralized persistence, authentication/RLS, and exports must be treated as **not verified**. Local browser storage is not evidence of database persistence.
