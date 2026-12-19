# CRP test evidence

## Browser run

- Environment: local static test server at `http://127.0.0.1:8765/`; research backend configuration remained disabled.
- Dashboard: opened `research-logs.html`. It displayed an explicit not-configured message and no fabricated sample records or metrics.
- Participant flow: completed one V1 session using the configured fictional task. Consent was required; the first Transfer opening started the task timer.
- Validation: attempted review with empty fields. The local event log contained categorized `input_error` records and a `validation_failed` record.
- Completion: entered the target recipient, account, amount, and note, reviewed the transfer, and confirmed. The local event log contained a 31,146 ms task duration and `transaction_completed` with `task_success: true`.
- Questionnaire: submitted the required V1 numeric answers. Satisfaction, confidence, and response-type events were present. The app clearly reported `demo-local-only` and stated that this was not a centralized research dataset.
- Data boundary observed: inspected event objects contained event context, categories, and timing; they did not contain the entered recipient/account/amount/note values.
- Browser interaction was checked through the accessibility snapshot and page localStorage. No screenshot artifact was captured.
- A separate in-memory browser test override selected V2 and enabled task-matching assistance without changing project configuration. It emitted `autofill_suggested`, `autofill_accepted`, `correction_suggested`, `correction_rejected`, `correction_time`, `task_matching_warning`, `suggested_amounts_shown`, and `suggested_amount_selected`. This checked client-side local event wiring only; no collector was configured.
- In a second local V1 run, opening Transfer, going Back to the account screen, and re-entering Transfer left exactly one `transaction_started` event for that session. Two identical invalid reviews left four `input_error` events (one per invalid field) and recorded two `validation_failed` events (one per explicit review attempt).
- The same run emitted `back_navigation` with `transferScreen` → `homeScreen`; navigating away from the active task triggered the `pagehide` handler and added `task_abandoned` with reason `page_closed_or_reloaded`.

## Not executed

- No configured Supabase instance, migration apply, Edge Function deploy, or live event write/read.
- No Auth/RLS positive or negative test and no provisioned researcher account.
- Participant ID filter is implemented in the dashboard code, but no live query was possible to verify matching rows.
- No live dashboard filter/statistics comparison.
- No CSV/XLSX file generation from live filtered rows or event-ID/row-count parity check.
- No V2 event delivery to a real collector (the V2 event check used local browser storage only).
- No Back-navigation count or unload/abandonment delivery test.
- No production URL or physical-phone check.
- Node.js, npm, Deno, and Supabase CLI were not available in the shell for command-line validation.

These observations are local prototype evidence only. They do not establish centralized data storage or production security.
