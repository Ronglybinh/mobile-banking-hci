# NGROK_SETUP.md

## Current status (2026-11-06)

- Local site URL when the allowlisted PowerShell server is running: `http://localhost:8001/`.
- Public URL: https://almanac-dividable-extending.ngrok-free.dev/
- The active ngrok tunnel forwards to `http://localhost:8001`; the allowlisted server and public app endpoint returned HTTP 200 in the latest check. The free ngrok first-visit warning may appear once per browser.
- Important: centralized research collection is **not configured** (`enabled: false`, missing legacy anon JWT, and the collector's CORS preflight returned HTTP 403). Do not recruit participants or treat browser-local demo events as a centralized dataset until Supabase is configured and verified. Failed survey submission stays on the page and cannot report success.

## Start the website

1. Open `D:\mobile-banking-hci` in VS Code.
2. Open Terminal 1 at the project root and run:

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-ResearchServer.ps1 -Port 8001
   ```

   The script serves only the allowlisted HTML, CSS, and JavaScript files required by the site. Internal reports, `.git`, `.env`, Supabase source, and other project files return 404.

3. Keep Terminal 1 open for the entire session. Confirm `http://localhost:8001/index.html` returns HTTP 200. Do not start a second server if this one is already listening.
4. Open Terminal 2 in the same project folder and run:

   ```powershell
   & (Get-Command ngrok -ErrorAction Stop).Source http --url=https://almanac-dividable-extending.ngrok-free.dev 8001
   ```

5. Wait for `Session Status online` and a `Forwarding` line for the HTTPS URL. The URL currently assigned to the account is:

   ```text
   https://almanac-dividable-extending.ngrok-free.dev/
   ```

   If ngrok rejects the reserved domain, do not invent a URL: use the HTTPS address actually printed by ngrok and check the domain assignment in the ngrok account dashboard.

6. On a browser's first visit, ngrok may show its free-tier warning (`ERR_NGROK_6024`); tap **Visit Site** to continue. This is separate from an upstream failure. Then verify the welcome screen, consent, task, and questionnaire on the phone. The project was browser-tested at 390 x 844; this is emulation, not a physical-phone test.

## Research data and dashboard

Open `/research-logs.html` on the same public origin to access the Research Logs dashboard. Currently it explicitly reports that centralized logging is not configured and shows no dashboard data. Survey CSV/XLSX exports cannot be verified without authenticated database rows.

The database migrations are already applied to the user's existing Supabase project; do not create a new project or rerun them. To finish connecting this site, follow [backend/README.md](backend/README.md): fill the consent settings in `js/data.js` only from the approved Ethics Form, deploy `research-collector`, set its two custom secrets in Supabase, and copy the project's URL and Publishable key plus the function URL into `backend/research-config.js`. Provision a researcher account and verify collector writes and RLS. Set `ALLOWED_ORIGINS` to the exact origin `https://almanac-dividable-extending.ngrok-free.dev` (scheme and hostname only); update it if the ngrok domain changes. Never place the service-role/Secret key, HMAC secret, database password, or ngrok authtoken in frontend files or chat. A local demo event log is not evidence that survey or task data reached a central server.

## ERR_NGROK_3200

`ERR_NGROK_3200` means the ngrok endpoint has no active online agent/tunnel. Keep both the website-server terminal and ngrok terminal open. If either process exits, restart it using the commands above and use the actual `Forwarding` URL printed by ngrok.

## ERR_NGROK_8012

`ERR_NGROK_8012` means ngrok cannot connect to its local upstream. If the tunnel is already online, **do not start another ngrok process**. Check the one expected listener and its response:

```powershell
Get-NetTCPConnection -LocalPort 8001 -State Listen
Invoke-WebRequest http://127.0.0.1:8001/index.html
```

If there is no listener, start the website once in Terminal 1 using the command above and leave that terminal open. If port 8001 is occupied, identify the owning process before taking action; do not kill an unknown process or start a replacement server. Do not use `python -m http.server`, which exposes the project directory instead of the allowlisted site. Once localhost returns HTTP 200, confirm the existing ngrok forwarding target is still `http://localhost:8001` and retry the public URL. Do not use an automatic restart loop: read the server terminal's error and resolve it before a deliberate retry.

Other checks:

- If `http://localhost:8001/index.html` fails, check Terminal 1 for an error and confirm the server process is still running.
- If ngrok cannot authenticate, run `& (Get-Command ngrok -ErrorAction Stop).Source config add-authtoken YOUR_AUTHTOKEN` in Terminal 2, replace the placeholder locally, and never paste the token into AI Chat or a project file.
- Keep this study on port 8001. Do not switch to port 8000 or a random port; identify the port 8001 listener and resolve the conflict without terminating an unrelated process.
- The pre-existing VS Code Live Server on port 5500 serves the project root, including internal documentation. It is not the ngrok target. Stop it from VS Code's Live Server status control before sharing on an untrusted local network; do not use port 5500 for ngrok.

## After closing VS Code

Reopen the project folder, start the allowlisted server in Terminal 1, and start ngrok in Terminal 2. A tunnel does not remain online after its agent stops. Keep the computer awake, connected to the Internet, and both terminal processes running for the whole participant session. Do not close the lid or shut down Windows.

## Verification report

The table below records a previous browser verification of the earlier app build on 2026-10-28; it is historical evidence, not validation of the updated questionnaire.

| Test | Result | Evidence / limitation |
|---|---|---|
| 01. Localhost responds successfully | PASS | `http://localhost:8000/` rendered the app; HTML, CSS, and JS requests returned 200. |
| 02. Ngrok endpoint is online | PASS | Agent status `online`; reserved domain forwards to `http://localhost:8000`. |
| 03. Public HTTPS responds | PASS | Public URL returned HTTP 200 and rendered the participant app. |
| 04. CSS and JavaScript load publicly | PASS | Participant and Research Logs CSS/JS requests returned HTTP 200 through HTTPS. |
| 05. Complete V1 task | PASS | V1 review, successful simulated transfer, questionnaire, and Thank You completed through ngrok. |
| 06. Complete V2 task | PASS | V2 autofill, correction, suggested amounts, review, successful transfer, questionnaire, and Thank You completed through ngrok. |
| 07. Consent checkbox behavior | PASS | Initially unchecked; Continue disabled until consent was checked. |
| 08. Questionnaire sends results | FAIL | UI reached Thank You, but it explicitly reported browser-only storage; centralized delivery is disabled and no results were sent to a database. |
| 09. Log appears in centralized storage | FAIL | `backend/research-config.js` has `enabled: false`; no Supabase project/collector is configured. |
| 10. Independent devices/sessions do not overwrite centrally | FAIL | There is no central store. Current fallback is per-browser localStorage and cannot provide cross-device collection. |
| 11. Research Logs access control | NOT VERIFIED | Dashboard shows no data while unconfigured. Auth and researcher-role/RLS logic exist in source but were not tested against a deployed project. |
| 12. CSV/Excel exports real data | NOT VERIFIED | No authenticated database rows exist to export or compare. |
| 13. Refresh does not duplicate task-start logs | PASS | Re-entering Transfer and refreshing produced one `transaction_started` for the tested session; refresh recorded one expected abandonment event. |
| 14. Public results do not depend on another device's localStorage | FAIL | The public app is local-only; another device cannot receive this browser's localStorage records. |

Additional security check: the port 8000 allowlist returned 404 for README, Supabase function/migration files, `.git/HEAD`, and `.env`. The old Live Server on port 5500 is separate and still needs to be stopped manually as noted above. No real bank account, password, OTP, service-role key, or ngrok token is collected by or embedded in the participant frontend.
