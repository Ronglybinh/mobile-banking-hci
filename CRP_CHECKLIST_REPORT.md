# Questionnaire implementation verification

## Current result

**NOT VERIFIED for real participant research.** The questionnaire flow and failure-safe behavior were exercised in the integrated browser against the local allowlisted site. Centralized collection cannot be verified because `backend/research-config.js` remains disabled, no Supabase project is configured, and the current ngrok URL returned `ERR_NGROK_3200` (offline). No real responses or synthetic survey rows were created.

## Verification checks

| Requirement | Status | Evidence / limitation |
|---|---|---|
| Local allowlisted site loads | PASS | `http://127.0.0.1:8000/` returned HTTP 200 and rendered the updated participant app. |
| Participant app JavaScript loads without runtime parse errors | PASS | Integrated browser loaded the welcome screen and consent/profile screens with no `pageerror` events. Node.js is unavailable in this environment, so `node --check` could not run. |
| Q01 No stops without a session | PASS | Browser selected No; the declined screen appeared, participant flow remained blocked, and no session ID was initialized. Existing browser-local demo events predated this test. |
| Consent settings are not fabricated | PASS | Blank Ethics Form fields were visibly marked unconfigured and consent cannot advance until the researcher supplies the approved values. |
| Under-18 screening occurs before session creation | PASS | Browser-only test with temporary test strings for the four ethics fields selected Under 18; the ineligible screen appeared with an empty session ID and no event-count increase. Test strings were not saved or sent. |
| Q07 allows multiple answers and excludes None combinations | PASS | Browser selected None then Wrong recipient; None was automatically unchecked. |
| Pre-task answers survive Back navigation | PASS | Browser proceeded to version choice then returned; the selected age group and Q07 choice remained selected. |
| Post-test items are identical for V1/V2 | PASS | The active post-survey form contains the same Q09–Q18 groups independent of condition; Q19/Q20 are separate optional textareas. |
| Failed survey submission is retryable and not reported as success | PASS | With centralized backend disabled, submission remained on the page with an explicit error; two attempts retained the same response ID, did not show Thank You, and did not add local events. |
| Research Logs survey view is present | PASS | Local page contains the Survey Responses tab and response table; it shows the explicit unconfigured-backend status and no sample records. |
| Responsive survey form and touch target sizing | PASS | At a 390×844 browser viewport, the post-survey form had no horizontal overflow and Likert labels measured at least 46 px high. This is emulation, not a physical-phone check. |
| Supabase schema/function execute correctly | NOT VERIFIED | SQL client, Supabase CLI, and Deno are unavailable; migrations and Edge Function were not applied to a live project. |
| Server-side response idempotency and cross-device persistence | NOT VERIFIED | Source now rejects conflicting session retries and accepts identical retries, but this needs a deployed Supabase integration test. |
| Researcher-only access/RLS and actual data display | NOT VERIFIED | No Supabase Auth account/project is configured; only the dashboard's unconfigured state was tested. |
| Survey CSV/XLSX data parity and Excel calculations | NOT VERIFIED | No authenticated database responses exist. XLSX is generated through SheetJS in code, but no real export was downloaded or opened in Excel. |
| Public ngrok deployment | FAIL | The integrated browser reported `ERR_NGROK_3200`; restart the local server and ngrok agent before sharing the URL. |
| Physical-phone usability | NOT VERIFIED | Browser checks used the integrated local browser, not a physical phone. |

## Required before recruitment

1. Copy the approved participation duration, retention, storage, and withdrawal contact values into `STUDY_DATA.ethics` in `js/data.js`.
2. Apply both Supabase migrations, deploy `research-collector`, configure server-side secrets and the exact ngrok origin, and enable the public Supabase URL/anon key/collector URL in `backend/research-config.js`.
3. Provision a researcher/admin account and verify RLS for anonymous, non-researcher, and authorized researcher identities.
4. Repeat consent, age-screening, retry/idempotency, V1/V2, event-linkage, response-row, CSV/XLSX, and Excel `AVERAGE` checks using an explicitly labeled test session and compare IDs/counts with the database.
5. Restart the allowlisted site and ngrok agent, verify the HTTPS tunnel is online, and test the public flow on the target phone.

Do not treat browser-local events, demo runs, or this source-level report as a centralized research dataset or ethics approval.
