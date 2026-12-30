# Production readiness audit (Live 7, part A)

## Intent

Run the course `production-readiness` skill (Superhero Skills, `plugins/product-discovery/skills/engineering/production-readiness`) in audit mode for the preparation stage, keep the baseline result, apply a small agreed repair package and re-audit the same scope. Analytics (part B) and publication (part C) are out of scope; nothing is deployed.

Durable checklist: `docs/production-readiness.html` (offline, Polish, renderer-managed history; local only, Git-ignored). The baseline HTML is kept in the completed-audit history of that file.

## Context recorded in the audit

- Hosting: planned static hosting on Vercel (owner decision 2026-12-27); no deployment exists yet. The GitHub repository is public; no Pages or deployments.
- Audience: AIPH3 participants and individual test persons; tens of people at most.
- Data: synthetic only, plus tester voice recordings in the browser's IndexedDB; Chrome speech recognition may send audio to the browser vendor.
- Outage impact: low; a test session is interrupted.
- Incident owner and support contact: not decided by the owner; left open.

## Agreed repair package (owner approval 2026-12-27)

1. `npm audit fix` without `--force`: lockfile-only update removing 14 dev-tooling advisories (2 critical: vite dev server, cross-spawn on Windows). Runtime dependencies had none.
2. Render error boundary: a render exception currently leaves a blank page with no path to the user's data. Add a route-level boundary inside the Shell (header stays usable, navigation resets it) and an app-level boundary around the provider. The fallback composes the existing C17 unavailable-page recipe (`prototype-section`, H1, reason, `buttonVariants` actions): reload and download the raw local save. It must not log private free text or add analytics.
3. `docs/release.md`: repeatable release of a specific commit on static hosting, post-release smoke test, rollback and its effect on browser-local data, and a recovery plan.

Not in the package: two-tab overwrite warning (left as an open finding), incident owner/support contact (owner decision pending).

## Acceptance criteria

- A render error on one route shows a Polish recovery screen inside the Shell; the header navigation works and another route renders normally; the download action saves the current raw save without changing it.
- `npm audit` reports 0 vulnerabilities; `./scripts/verify` passes.
- The re-audit is a new audit (`refresh`) with fresh evidence; both results and the changed items are recorded below.

## Affected UI

Routes: every Shell route (fallback only when a render error happens). Families: C17 empty/recovery composition, existing Button variants. Shared consumers: Shell outlet wrapper, `main.tsx`. No tokens or primitives change.

## Results (2026-12-27, Europe/Warsaw)

| Audit                    | ID         | Source fingerprint | Preparation result | Verdict                    |
| ------------------------ | ---------- | ------------------ | ------------------ | -------------------------- |
| Baseline, before fixes   | `ea32aaa8` | `257aa875…`        | 10/20 (50%)        | Ocena nieukończona (scope) |
| Re-audit after the fixes | `8b143528` | `ac1f5890…`        | 14/20 (70%)        | Przygotowanie zablokowane  |

Both audits are in the report's renderer-managed history. Same baseline template, same 20 mandatory preparation items; no criteria were changed or excluded between runs. Deployment (6) and observation (2) checks wait for the Vercel deployment and are not counted.

Changed items:

- `dependencies` fail → pass: `npm audit fix` (lockfile only); `npm audit` reports 0 vulnerabilities (vite 7.3.8, cross-spawn 7.1.2).
- `smoke-plan` fail → pass, `repeatable-release` fail → pass: [docs/release.md](../release.md).
- `environment` unverified → pass: owner chose Vercel; audience, data and outage impact come from BRIEF.md/SECURITY.md.
- `observability-preparation` stays fail: handling is fixed (render error boundary), but errors are still not recorded anywhere except the tester's console. Needs an owner decision (exception capture with the part B analytics tool, without form content, or accepted risk).
- `rollback`, `recovery-plan` fail → unverified: procedures are written; a rollback trial needs a real deployment and the plan needs an owner.

Still open: `concurrent-writes` (two-tab overwrite, not in the package), `capacity` (budget not confirmed), `incident-owner` (owner decision deferred). Recommendation `support-info` deferred.

Evidence:

- `./scripts/verify` before the changes: exit 0, 71 unit tests, 50 browser tests. After: exit 0, formatting, 67-file kit, lint, types, 71 unit tests, packet, build, 51 browser tests including the new render-error journey.
- Visual/keyboard check of the error screen with Playwright at 1280/390/320 px (ignored `artifacts/production-readiness/checks.json` and `error-*.png`): no horizontal overflow, Geist Serif 400 H1 (52px desktop, 38px mobile), primary/outline actions 49px high with r18, both reachable with Tab, header navigation present. Composition matches the existing NotFound (C17) recipe.
- Report HTML opened in Chromium at 1280/390 px: no external requests, no horizontal overflow (`report-*.png`).
- `.prettierignore` excludes the generated report, which the skill forbids editing by hand.

FEATURES.md: added SYS-13 (render error recovery). The register was reviewed for the dependency and documentation changes; they do not change product behavior.

Separate review pass: see the final section of this file.

## Review pass

Reviewed the full diff (`git diff` plus new files) separately from implementation:

- Boundary placement: the Shell boundary sits inside the outlet wrapper already keyed by person and route, so navigation resets it without extra state; the app-level boundary only covers provider/Shell failures. Shared consumers unchanged; no token or primitive changes.
- Data safety: the fallback reads localStorage on render only to decide whether to offer the download and never writes, logs or sends it. Known limit: if storage writes were already failing, the download contains the last persisted save, not newer in-memory changes.
- `downloadText` moved to `src/lib/download.ts` to avoid a Shell → settings → Shell import cycle; settings behavior is unchanged and covered by the existing export test.
- The test fault is installed only through `addInitScript` and a session flag; no test hook ships in product code.
- `docs/release.md` matches actual personas, routes and settings labels; Vercel steps are explicitly marked for verification at first deployment.
- The generated `docs/production-readiness.html` contains local paths and audit notes. Owner decision 2026-12-27: keep it local only; it is listed in `.gitignore` and must not be committed to the public repository.

No unresolved finding in the agreed scope.

## Round 2: close the remaining preparation items (2026-12-27)

### Intent

Raise the preparation rating from 14/20 by closing the six open mandatory items with evidence, without weakening any criterion: `concurrent-writes`, `observability-preparation`, `capacity`, `incident-owner`, `rollback`, `recovery-plan`. Deployment and observation items stay waiting for the Vercel deployment. Nothing is deployed.

### Owner decisions (2026-12-27)

- Incident owner: the repository owner and session facilitator; channel: GitHub Issues (enabled on the public repository on the owner's instruction with `gh repo edit --enable-issues`; it was disabled before) or a direct message to the facilitator.
- Capacity: free Vercel Hobby plan, budget 0 PLN; exceeding a limit pauses the test instead of adding cost.
- Error recording: a manual diagnostic report, no external service. Automatic exception capture is left to part B (analytics) and is not claimed here.

### Changes

1. Two-tab protection (`src/features/prototype/store.tsx`, `shell.tsx`): a `storage` event from another tab puts this tab into a conflict state. It then stops writing the scenario and stops sweeping voice recordings (recordings referenced only by the other tab's save must not be deleted). A notice offers "Wczytaj zmiany z innej karty" or "Zachowaj zmiany z tej karty"; import and reset still overwrite deliberately and clear the conflict.
2. Diagnostic report (`src/lib/diagnostics.ts`, `error-boundary.tsx`, `vite.config.ts`): "Skopiuj raport diagnostyczny" on the error screen. Content: build ID (commit prefix from `VERCEL_GIT_COMMIT_SHA` or `GITHUB_SHA`, else `local`), time, route path without query, error type (validated), up to four stack locations without the message, save format version, browser. Never the error message, form content or saved data. Falls back to a `.txt` download if the clipboard is unavailable.
3. `docs/release.md`: named owner and channel, rollback steps and the Hobby limitation from the vendor documentation, report-based diagnosis, section 5 capacity and budget. `docs/architecture.md` and FEATURES.md (SYS-09, SYS-13) updated.

### Acceptance criteria

- A save from another tab is never overwritten silently; both resolutions work and saving resumes (e2e).
- The report contains no message, name or saved content (unit and e2e); the screen has no horizontal overflow at 1280/390/320 px and its three actions are reachable by keyboard.
- `./scripts/verify` passes; the re-audit is a `refresh` with fresh evidence and every status change is justified below.

### Review pass

Reviewed the diff separately from implementation. Checked: `storageArea` and key filtering, `key === null` (cleared storage), identical-content writes not raising a conflict, no write or recording sweep while conflicted, `blocked` saves excluded from conflict handling, import/reset as explicit overwrite, report fields against the privacy rule, no new logging. A test showed that after "Wczytaj zmiany z innej karty" an open form kept the dropped draft, so loading now rebuilds the current screen (a revision counter in the Shell outlet key) and the e2e test checks the loaded value.

Evidence: `./scripts/verify` exit 0, formatting, 67-file kit, lint, types, 75 unit tests (+4), packet, build, 53 browser tests (+2 two-tab journeys, render-error journey extended with the report). Visual/keyboard check with Playwright at 1280/390/320 px (ignored `artifacts/production-readiness/`).

### Results of round 2 (2026-12-27, Europe/Warsaw)

| Audit                  | ID         | Source fingerprint | Preparation result | Verdict                   |
| ---------------------- | ---------- | ------------------ | ------------------ | ------------------------- |
| Baseline, before fixes | `ea32aaa8` | `257aa875…`        | 10/20 (50%)        | Ocena nieukończona        |
| Re-audit after round 1 | `8b143528` | `ac1f5890…`        | 14/20 (70%)        | Przygotowanie zablokowane |
| Re-audit after round 2 | `e0c61697` | `2737bc26…`        | 18/20 (90%)        | Przygotowanie zablokowane |

Same baseline template and the same 20 mandatory preparation items; no criterion was changed or excluded (the four not-applicable items keep their written reasons). All previous passes were re-evidenced from a fresh `refresh` (`./scripts/verify`, `npm audit`, secret and injection greps re-run). The fingerprint of the last audit covers the tree before this results section was written; only this note differs.

Changed items: `concurrent-writes` fail → pass; `observability-preparation` fail → pass with an owner-recorded risk acceptance (errors reach the owner only through reports; automatic capture is deferred to part B; this is the weakest pass and is stated as such in the report); `capacity` and `incident-owner` unverified → pass with the owner's decisions and vendor limits; `rollback` and `recovery-plan` stay unverified.

Still open (2 of 20): `rollback` and `recovery-plan`. Both need the same one action: a first real Vercel deployment and a rollback trial (on the Hobby plan only the immediately previous deployment can be restored, so it needs two deployments). Vendor documentation describes the mechanism but is not a trial of this project, so it was not counted as a pass. Deployment (7) and observation (2) items wait for that deployment and are not counted. Recommendation `support-info` stays deferred.

## Round 3: first deployment and rollback trial (2026-12-27)

### What happened

1. PR #1 (round 2) merged after CI; the owner imported the repository into Vercel (Hobby, Vite preset). The first production build `fc4ab2a51021` passed the smoke test: HTTPS with HSTS, build ID in the served bundle equal to the commit, and all 53 browser journeys passed against the public address (a copy of the suite outside the repository, because the suite treats every `https://` request as external; the per-deployment address is behind Vercel login and was not tested).
2. PR #2 recorded the release and served as the second production deployment (`0675461d4bd7`). The owner used Instant Rollback to return to `fc4ab2a51021`: the served bundle changed back and 53 of 53 journeys passed. The owner then restored the latest deployment with Manage; production served `0675461d4bd7` again.
3. The Vercel build log showed that `engines` (`>=24 <27`) overrode the project's Node.js 24.x setting, so the first two builds ran on Node 26.x while CI used 24. PR #3 pinned `engines` to `24.x`; the next build log shows Node 24.x, `npm run build`, and a bundle with build ID `5e6a9da181ae`. The log does not print the install command, so `npm ci` stays unconfirmed (setting Install Command to `npm ci` in the dashboard is the recommended close).

### Result

| Audit                  | ID         | Source fingerprint | Preparation result | Verdict                   |
| ---------------------- | ---------- | ------------------ | ------------------ | ------------------------- |
| Baseline               | `ea32aaa8` | `257aa875…`        | 10/20 (50%)        | Ocena nieukończona        |
| Re-audit after round 1 | `8b143528` | `ac1f5890…`        | 14/20 (70%)        | Przygotowanie zablokowane |
| Re-audit after round 2 | `e0c61697` | `2737bc26…`        | 18/20 (90%)        | Przygotowanie zablokowane |
| Re-audit after round 3 | `e9d8f152` | `f08bfb09…`        | 20/20 (100%)       | Gotowe do wdrożenia       |

Same baseline template, same 20 mandatory items, no criterion changed. The fingerprint covers the tree equal to the deployed commit `5e6a9da181ae` plus untracked IDE files that are not deployed; this note was written afterwards, so it is the only difference from the final tree. All passes were re-evidenced (`./scripts/verify` exit 0 with 75 unit and 53 browser tests, CI green on all three pull requests, `npm audit` 0 vulnerabilities, secret and injection greps re-run).

Changed items: `rollback` and `recovery-plan` unverified → pass, bound to the production environment, with the owner's actions in the Vercel panel as human evidence. Limits stated in the report: the rollback trial ran on the two earlier commits with the same host setup; its effect on browser-held data is documented from code and tests, not from the trial; the owner did not confirm that Environment Variables is empty (the code uses only Vite's `BASE_URL`); there is no named deputy.

What 100% means here: the applicable mandatory preparation requirements are evidenced for the recorded version and environments. It does not verify the deployment stage: HTTPS and configuration were observed informally above, but `transport`, `production-config`, `main-journey-production`, `access-production`, `production-backups`, `error-observability` and `alerts` (7 items) are still unverified in the report, and the 2 observation items wait for real use.

## Round 4: host configuration and the deployment stage (2026-12-28)

### Host configuration

The owner set Install Command to `npm ci` in Vercel and confirmed that Environment Variables is empty. The Redeploy log of `ce0e94a` shows `Running "install" command: npm ci` (410 packages, 0 vulnerabilities), `npm run build` and no `engines` warning, so the host now runs the procedure in `docs/release.md`. Production serves build ID `ce0e94a3a8a4`.

### Deployment-stage assessment

A new audit (`007944c7`, source fingerprint `ee6d7594…`, the tree of deployed commit `ce0e94a`) re-evidenced all preparation items (still 20/20) and assessed the deployment stage against `https://doroboty-ai-brown-zeta.vercel.app`:

| Item                      | Result              | Evidence                                                                                                                                |
| ------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `transport`               | pass                | http redirects (308) to https, HSTS, TLS 1.3 with a trusted certificate (valid to 2027-01-29), no cookies                               |
| `main-journey-production` | pass                | 53 of 53 browser journeys against production, rollback condition tried in round 3                                                       |
| `production-config`       | pass                | owner-confirmed empty Environment Variables, build log commands, no key patterns in the published bundle, `.env`/`.git`/`src` paths 404 |
| `access-production`       | not applicable      | no accounts or restricted data                                                                                                          |
| `production-backups`      | not applicable      | no server-side data store                                                                                                               |
| `error-observability`     | fail, risk accepted | recovery screen and report work on production, but no error is recorded anywhere the owner can read                                     |
| `alerts`                  | unverified          | no monitoring or notification evidence                                                                                                  |

Deployment stage: 3 of 5 (60%). The two open items are the owner's: choose how to capture browser exceptions without form content (part B tooling) or keep the accepted risk, and choose an alert signal and recipient (for example Vercel deployment-failure notifications or an uptime monitor) and send a safe test notification. The two observation items wait for real use. Only the production address is public; per-deployment addresses sit behind Vercel login and were not tested.

Evidence: `./scripts/verify` exit 0 (75 unit, 53 browser tests); CI green on `main`; `npm audit` 0 vulnerabilities. The fingerprint covers the tree before this section was written; only this note and the release record differ.

## Round 5: alerts (2026-12-29)

### Intent

Close the deployment item `alerts` (a failure reaches a named person) with what the free plans allow. Vercel's own alerts for errors and anomalies need a paid plan, and Vercel documents no uptime check, so two signals are used: Vercel's "Deployment Failures" notification (the owner confirmed it is on) and a GitHub Actions workflow that checks the public address. Owner decision 2026-12-29: option A, the workflow.

### Acceptance criteria

- The workflow `Uptime` fails with an error when the page does not answer 200, lacks the application root or its main script does not answer 200, and passes on the live site (script body tested locally against production for the passing, simulated and 404 cases).
- A manual run with "Fail on purpose" produces a failed run and a notification that the owner confirms received; a normal manual run passes.
- No secrets, no new permissions (`permissions: {}`), no change to the application; FEATURES.md reviewed, no behavior change.
- `docs/release.md` section 7 states the signals, recipients, limits and the test.

### Results of round 5 (2026-12-29)

The `Uptime` workflow is merged (PR #6, `0e3b0ee34b97`) and deployed. A normal manual run passed on the live site (run `52521462845`). A run with "Fail on purpose" failed as intended (run `52521563124`, 13:33) and the owner confirmed that the notification email arrived. The owner also confirmed that Vercel's "Deployment Failures" notification is on, and that Environment Variables is still empty and Install Command still `npm ci`. The commit that last touched the schedule is authored and committed by the owner's account, which is who GitHub notifies for scheduled runs.

A new audit (`eaa930c9`, source fingerprint `a569f76e…`, the tree of deployed commit `0e3b0ee34b97`) re-evidenced everything from fresh runs: `./scripts/verify` exit 0 (75 unit, 53 browser tests), CI green on `main`, 53 of 53 browser journeys against production, TLS 1.3 with HSTS, `npm audit` 0 vulnerabilities, no key patterns in the published bundle.

| Stage       | Result       | Open                                                                                        |
| ----------- | ------------ | ------------------------------------------------------------------------------------------- |
| Preparation | 20/20 (100%) | none                                                                                        |
| Deployment  | 4/5 (80%)    | `error-observability` (fails; risk accepted by the owner; automatic capture left to part B) |
| Observation | 0/2          | waiting for real use                                                                        |

`alerts` unverified → pass. Limits recorded in the report: GitHub may delay scheduled runs by several minutes, so this is not a precise availability figure; scheduled workflows in a public repository are disabled after 60 days without repository activity; Vercel's error and anomaly alerts need a paid plan; the test proves delivery of a notification, not detection of a real outage. The fingerprint covers the tree before this section was written; only this note and the release record differ.

## Round 6: error observability with part B analytics (2026-12-29)

### Intent

Close the last open deployment item, `error-observability`, with the automatic capture added in part B (`docs/tasks/analytics-posthog.md`), and re-audit everything because the code, the production bundle and the Vercel configuration changed (new optional variable `VITE_POSTHOG_KEY`).

### Result

A new audit (`27c86446`, source fingerprint `258dc65e…`, the tree of deployed commit `5940631adb4f` plus untracked IDE files) re-evidenced the items from fresh runs: `./scripts/verify` exit 0 (83 unit and 58 browser tests, 5 of them for analytics), CI green on `main`, 53 of 53 journeys against production (analytics consent refused up front, because the banner covers the bottom edge), `npm audit` 0 vulnerabilities, axe 0 violations and no horizontal overflow for the banner at 1280/390/320 px, TLS 1.3 with HSTS and a certificate valid to 2027-03-29, no secret patterns in the bundle (the public `phc_` project key is expected there).

| Stage       | Result       | Open                 |
| ----------- | ------------ | -------------------- |
| Preparation | 20/20 (100%) | none                 |
| Deployment  | 5/5 (100%)   | none                 |
| Observation | 0/2          | waiting for real use |

`error-observability` fail → pass. Evidence: a test fault on production at 16:30:03 UTC produced the recovery screen and a `render_error` event (HTTP 200), and the owner confirmed the same event, with timestamp, `distinct_id` and build, in the PostHog project. The earlier owner risk acceptance for manual-only reporting is no longer needed and was not carried over; `observability-preparation` stays pass.

### Limits recorded in the report

- Only visitors who accepted analytics are captured; the manual diagnostic report remains for the others. There is no PostHog alert, so the owner sees an error when opening the panel.
- Production configuration is no longer "empty variables": it has one public key. The build log of the current deployment was not read; Install Command `npm ci` and the Deployment Failures notification are carried over from the owner's confirmation earlier the same day and were not asked again. The same applies to the owner's earlier decisions (budget, incident owner, rollback trial), dated in the evidence as carried over.
- The `Uptime` workflow has not yet produced a scheduled run since it was merged (only the two manual runs at 12:33 UTC), so the schedule itself is unconfirmed. `alerts` still passes on the delivered test notification.
- PostHog stores IP-derived location (city, postal code) for each event; deletion and retention are PostHog project settings. Test events from this audit are in the production project.
- 100% still means the applicable mandatory requirements are evidenced for the recorded version and environments. Observation items wait for real use.

## Observation items: first data point (2026-12-30)

`observed-reliability` and `observed-capacity-cost` stay **unverified**: the sample is one person (the owner), not a test session, and no criteria were approved yet. The owner read the numbers from the panels (this session has no access to PostHog or Vercel Usage) and reported them on 2026-12-30:

- PostHog, events dated 2026-12-30: 15 events, no `render_error`. The 2026-12-29 test events are not counted. This is the owner's own browsing with analytics accepted.
- Vercel Usage, Fast Data Transfer this month: 456.84 MB of the 100 GB included in Hobby (about 0.46%), no cost and no pause reported. Most of it is probably this audit's own production test runs on 2026-12-29 and 2026-12-30 (each browser context downloads the bundle and logos), so it is not a measure of visitor load.
- Availability: 4 scheduled `Uptime` runs (2026-12-29 20:29 to 2026-12-30 16:37 UTC), all successful, at intervals of 4–7 hours because GitHub delays scheduled runs.

Proposed criteria for the real sample (not yet approved by the owner): a first test session with at least 5 people or a week of traffic; zero `render_error` among consenting visitors and no failed `Uptime` run in the window; transfer below 10 GB per month, no cost, no pause. Assess both items after that sample, with numbers read from the panels.
