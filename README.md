# Mobile Banking HCI Research

This project is a mobile-first research website for studying how autofill and intelligent input correction affect data-entry errors in a simulated mobile banking transfer task.

## Research scope

This study compares two simulated interfaces:
- V1: manual recipient, account, amount, and note entry with basic format validation.
- V2: contact autofill, accepted/rejected correction suggestions, live validation, suggested amounts, and smart transfer review.

Both conditions use the same fictional task configuration. The app scores the transfer only after confirmation and records duration, success, validation errors, support usage, optional task-matching warnings, and condition-appropriate questionnaire answers.

## Study assignment and configuration

`js/data.js` contains the study configuration. The checked-in configuration is set to demo mode so participants can choose V1 or V2:

```js
assignmentMode: 'demo-choice',
researcherVersion: 'V1',
taskMatchingAssistanceEnabled: false,
currency: 'USD',
currencyLocale: 'en-US',
maxAmount: 10000000,
amountDecimalPlaces: 2
```

- For formal, researcher-controlled sessions, change `assignmentMode` to `'researcher'` and set `researcherVersion` to `'V1'` or `'V2'`. Participants will not choose or switch conditions during the session.
- `demo-choice` displays the V1/V2 chooser for demonstrations and teacher testing. Participant self-selection can bias an official study sample; do not use this mode for formal comparative data collection.
- Set `taskMatchingAssistanceEnabled` to `true` to enable V2-only, non-answer-revealing task-matching warnings. This assistance may affect fairness/comparability and is recorded in each result.
- Change `currency`, `currencyLocale`, `amountDecimalPlaces`, and `maxAmount` together for another currency. Target values and the configured maximum must use the same currency.

`taskId`, `targetTransfer`, and the fictional `recipientList` are in the same configuration object. The task prompt, review, scoring, and autofill all read from that source.

Before any participant can agree, populate the four `ethics` values in `js/data.js` exactly from the approved Ethics Approval Form:

- `expectedDuration`: approved estimated time to complete the study.
- `retentionPeriod`: approved period for retaining research data.
- `dataStorageLocation`: the actual location/system where study data will be stored.
- `withdrawalContact`: the official channel participants must use to request data withdrawal.

These values intentionally default to blank. The consent screen lists missing details and blocks Yes/Continue until all four are configured. Do not infer approval, invent retention/contact details, or publish until the responsible researcher has verified every value against the approved form and the actual storage setup.

## Questionnaire and response storage

The study information and Q01 consent gate precede Q02–Q08 screening, which appears before the transfer task. Q01 starts unselected; declining consent or being under 18 ends the flow without creating a research session. Participants selecting “Prefer not to say” must confirm they are at least 18; the response stores only `age_18_confirmed`, not an exact age or date of birth. Q09–Q20 appear only after task completion. Q09–Q18 are identical for V1 and V2; Q19/Q20 are optional.

Questionnaire answers are held in page memory while the participant navigates and are sent with one stable response ID only after task completion. They are never saved as a local questionnaire result. Supabase stores one immutable response per `session_id`, so one participant can complete V1 and V2 without results overwriting each other. Q07 is a choice array; “None” is exclusive, and a selected “Other” answer is stored separately in `q07_other` and exported as `Q07_Other`. Q08 remains numeric: 1 = Never, 2 = Rarely, 3 = Sometimes, 4 = Often, 5 = Very often. Q09–Q18 are numeric 1–5 values. Q15 measures cognitive load and is interpreted separately; no total score or SUS score is calculated.

The researcher dashboard's **Survey Responses** tab is protected by Supabase Auth and researcher/admin role checks plus RLS. It provides version, participant, task, and submitted-date filters, descriptive counts/distributions, CSV export, and a genuine `.xlsx` export. Exports are generated from the same authenticated database rows shown in the dashboard and escape formula-leading text. Centralized submission success is shown only after the collector confirms the response ID. If the server is unreachable, the form remains on screen for an idempotent retry.

## What this website does not do

- It does not connect to a real bank or financial system.
- It does not require real bank accounts, real credentials, or actual money.
- It does not claim an ethics board approval or provide a storage policy that was not supplied by the researcher.
- It does not request names, phone numbers, email addresses, passwords, OTPs, or real banking details. Participants are instructed not to include identifying or financial details in optional free text; free-text answers are stored as supplied.

## Local run instructions

### Option 1: VS Code Live Server (recommended for quick preview)
1. Open the folder in VS Code.
2. Install the Live Server extension.
3. Right-click on index.html and choose Open with Live Server.
4. The app opens in your browser.

### Option 2: Python HTTP server
From the project root:

```bash
python -m http.server 8000
```

Then open:

```text
http://localhost:8000
```

### Option 3: Using Node if available

```bash
npx serve .
```

## Project structure

```text
mobile-banking-hci/
├── index.html
├── css/
│   ├── research-logs.css
│   └── style.css
├── js/
│   ├── app.js
│   ├── data.js
│   ├── event-logger.js
│   ├── metrics.js
│   └── research-logs.js
├── assets/
├── backend/
│   ├── README.md
│   └── research-config.js
├── research-logs.html
├── supabase/
│   ├── config.toml
│   ├── functions/research-collector/index.ts
│   ├── migrations/20261016000000_research_logging.sql
│   ├── migrations/20261028000000_survey_questionnaire.sql
│   └── migrations/20261106000000_q02_q07_updates.sql
├── CRP_CHECKLIST_REPORT.md
├── evidence/
├── README.md
└── .gitignore
```

## Demo mode and centralized, auditable event collection

By default, `backend/research-config.js` has centralized collection disabled. The app retains a local browser demo log only; localStorage is not a valid centralized research dataset.

The existing Supabase project has the original migrations applied. The additive `20261106000000_q02_q07_updates.sql` migration must be applied once to the existing project before deploying the updated `research-collector` Edge Function; it only adds nullable columns and updates the questionnaire RPC, and does not delete or rewrite existing responses. Do not create a new database or rerun previously applied migrations. See [backend/README.md](backend/README.md) for the deployment sequence and researcher provisioning.

The event log starts timing on the first Transfer entry and records task start/completion, timing, categorized validation failures, correction suggestions/outcomes, autofill actions, amount suggestions, task-matching warnings, navigation, abandonment, and questionnaire response-type events (never open-text answers). Events have stable UUIDs for idempotent retries. The collector validates event-specific data and writes through a server-only RPC; the dashboard requires authenticated researcher/admin access and database RLS.

Open `research-logs.html` to use the database-backed researcher dashboard. It displays no sample/fallback metrics when the backend is missing, allows filtering by version, task, event type, and date, and exports the filtered event rows as CSV or XLSX. XLSX generation uses a SheetJS browser module loaded from its CDN.

**Centralized collection, Supabase authentication/RLS, actual exports, and production phone checks are not verified until a real project is configured and tested.** See [CRP_CHECKLIST_REPORT.md](CRP_CHECKLIST_REPORT.md) for the current evidence-based checklist and [evidence/CRP_TEST_EVIDENCE.md](evidence/CRP_TEST_EVIDENCE.md) for the test record.

## Manual test checklist

- [ ] Welcome screen loads and shows study purpose.
- [ ] Q01 starts with neither answer selected; Continue requires an explicit Yes or No. No ends without a session or server submission.
- [ ] Approved Ethics Form duration, retention, storage, and contact values are configured; blank values block consent.
- [ ] Participant ID is generated without real personal identifiers.
- [ ] Under 18 is stopped with the age message; Prefer not to say requires an explicit age-18 confirmation, stores only `age_18_confirmed`, and stops on No.
- [ ] Q02–Q08 appear before the task; Q09–Q20 appear only after task completion.
- [ ] Q07 allows multiple choices and never combines None with another choice; Other requires meaningful text and exports to `Q07_Other`.
- [ ] Q08 uses the updated autofill/input-correction wording and retains the 1–5 Never-to-Very-often mapping.
- [ ] Q09–Q18 have the same questions in V1 and V2 and store integer values 1–5.
- [ ] Q19/Q20 may be blank; Back navigation retains entered answers.
- [ ] Failed submission leaves the form available and retry uses the same response ID.
- [ ] Research instructions explain the task without revealing answers.
- [ ] V1 shows manual entry only; no contact selector, autofill, correction suggestions, or amount suggestions.
- [ ] V2 shows autofill and suggestion-based correction.
- [ ] V2 suggested amounts are powers-of-ten multiples of the current amount, capped at `maxAmount`; participants must tap a suggestion to apply it.
- [ ] Task-matching assistance is separate from input validation and does not reveal the correct task answer.
- [ ] Transfer form validates data correctly.
- [ ] Review screen confirms the actual transfer details before final confirmation.
- [ ] Task result is based on actual transfer data and not just button press.
- [ ] When backend is not configured or a save is unconfirmed, no questionnaire is saved locally or reported as successful.
- [ ] Research Logs Survey Responses is researcher-only and displays database rows.
- [ ] CSV/XLSX exports have one row per response/session, numeric Q09–Q18, and Q07 binary columns; verify an Excel AVERAGE formula.
- [ ] Mobile layout remains readable on phone-sized screens.
- [ ] Console is checked for JavaScript errors.
- [ ] Secure session creation and all event types are verified in a configured Supabase project.
- [ ] Anon, unauthenticated, and non-researcher database reads are denied; authorized researcher access succeeds.
- [ ] Filtered dashboard statistics match direct database queries.
- [ ] CSV and XLSX export IDs and row counts match the filtered database event set.
- [ ] The deployed participant app and dashboard are checked on a phone at the production origin.

## Data collected

The result payload includes these snake_case research fields:
- `participant_id`, `selected_version`, `task_id`
- `task_duration` (seconds from first Transfer entry to confirmation), `task_success`
- `input_error_count` (invalid fields counted for each explicit Review attempt, not per render)
- `incomplete_field_count` (required or incomplete fields counted at those attempts)
- `correction_suggestion_count`, `correction_accepted_count`, `correction_rejected_count`
- `suggested_amounts_shown_count` (suggestion chips rendered as the visible set changes), `suggested_amount_selected_count`
- `autofill_usage_count`, `task_matching_warning_count` (new warning episodes), `task_matching_assistance_enabled`
- `back_navigation_count`, `questionnaire_answers`

Legacy camelCase metrics remain for compatibility. Confirmation finalizes metrics once; Back navigation cannot edit/re-confirm a finalized transfer, and questionnaire submissions are idempotent by response ID and session ID.

The app intentionally does not collect:
- Real account numbers
- Real passwords or OTPs
- Real payment cards
- Real names, email addresses, or phone numbers

## Deployment guidance

### GitHub + Vercel or Netlify
1. Create a GitHub repository.
2. Push the project folder to GitHub.
3. On Vercel or Netlify, import the repository.
4. Use the default static website settings.
5. Set the production URL as the public study link shared to participants.

### Important distinction

- Public website URL: used by participants to complete the study.
- Backend endpoint: separate service used to store the study results.

Deploying the frontend does not mean the backend is already collecting valid data. Both must be configured separately.

## Data privacy and ethics note

This project is for academic demonstration and simulation only. It should be adapted by the researcher to match the study protocol, storage policy, and consent wording required for the actual research context.

## Final note for the researcher

Before running the study with real participants, confirm the following:
- consent language is approved for the actual study context
- storage and retention conditions are defined
- the Supabase migration, Edge Function secrets, and allowed origins are configured securely
- researcher accounts and `researcher_access` roles are provisioned and tested
- event persistence, RLS denials, dashboard filters, and CSV/XLSX exports are verified against database records
- the public study link is tested on a phone
- the centralized collection endpoint is active and verified

## Known limitation

The browser timer measures elapsed time from the first Transfer entry using the page execution environment. This is a valid approximation for a web study but does not replace dedicated experimental timing infrastructure when a more precise measurement is required.
