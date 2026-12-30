# Release, smoke test, rollback and recovery

This prototype is a static Vite build (`dist/`) with hash routes, no server and no database. Its only build-time setting is the optional public analytics key (step 1.5). Hosting is Vercel on the free Hobby plan (owner decision 2026-12-27; first deployment the same day). Steps that depend on the provider were tried on that deployment; check them against the provider's current documentation when something changes.

All data lives in each visitor's browser (localStorage and, for voice recordings, IndexedDB). A release or rollback changes only the code that is served; it never changes or restores a visitor's data.

## 1. Release a specific version

1. Release only a commit on `main` whose GitHub Actions `CI` run passed. Record the commit SHA.
2. Locally, on that commit with Node 24: `npm ci`, then `./scripts/verify`. Record the result. Browser checks need an already provisioned Playwright Chromium.
3. Provider configuration (Vercel, verify at first deployment): framework preset Vite, install command `npm ci`, build command `npm run build`, output directory `dist`. The Node.js version comes from `engines` in `package.json` (`24.x`, the version of `.nvmrc` and CI): Vercel ignores its own Node.js Version project setting when `engines` is present (its build log warns about it), so change the version in `package.json`, not in the dashboard. Check the first lines of the build log for the Node.js version. No rewrites are needed: hash routes work on plain static hosting, and the only environment variable is the optional analytics key (step 5).
4. Publish that commit. Record the deployment URL, the deployment ID shown by the provider and the commit SHA together, for example in the release report. Do not treat a build that succeeded as a verified release; run the smoke test.
5. Analytics (PostHog Cloud EU, opt-in, SYS-14) is configured with two Vite build-time variables set in the Vercel project (Settings → Environment Variables), never in the repository: `VITE_POSTHOG_KEY` (the project's public `phc_…` key, a client key meant for browsers) and optionally `VITE_POSTHOG_HOST` (default `https://eu.i.posthog.com`). Set them for the environments that should measure (Production; leave Preview empty so previews stay silent) and **redeploy**: Vite inlines them at build time, so a change does nothing until the next build. Without the key the build shows no banner and sends nothing. The SDK (`posthog-js`) is a separate lazy chunk that is downloaded only after consent. Browser tests need the SDK to see a regular browser; `tests/e2e/analytics.spec.ts` masks the automation signals, and manual checks with a headless browser must do the same or the SDK drops the events as bot traffic.

## 2. Smoke test right after publishing

Use a fresh private browser window, a desktop and a narrow (390 px) viewport, and synthetic data only. Expected time: about 10 minutes.

| Step | Action                                                                                                                                       | Expected result                                                                                                                                                                                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Open the public URL.                                                                                                                         | Homepage loads over HTTPS without a certificate warning; no blank page.                                                                                                                                 |
| 2    | Open `/#/oferty`, then one offer.                                                                                                            | Listing, filters and the full offer render; company logos or initials are visible.                                                                                                                      |
| 3    | Choose Anna Kowalska, apply to an offer: three scope fields, voice follow-up (or the unavailable path).                                      | Application is sent; confirmation appears; the record is in "Moje aplikacje".                                                                                                                           |
| 4    | Reload the page.                                                                                                                             | The sent application is still there.                                                                                                                                                                    |
| 5    | Switch to Karolina (employer), open the candidate, change the stage with a note.                                                             | The stage and note are saved and survive reload.                                                                                                                                                        |
| 6    | Settings: export the scenario, reset, import the exported file.                                                                              | Import restores the application; reset asks for confirmation first.                                                                                                                                     |
| 7    | Copy a deep link such as `/#/oferty/<slug>` into a new tab.                                                                                  | The same offer opens; no "Nie znaleziono strony".                                                                                                                                                       |
| 8    | Open the browser console during steps 1–7.                                                                                                   | No uncaught errors; no requests to services other than the host (and analytics, if any).                                                                                                                |
| 9    | With the key configured: reload in a fresh window, check no PostHog request happens before the banner choice, accept, then repeat steps 1–3. | Banner appears first; after "Zgadzam się", requests go only to `eu.i.posthog.com`; `$pageview`, `offer_apply_clicked` and `application_submitted` appear in the PostHog project from the public domain. |

Record the date with time zone, URL, deployment ID, steps passed and any failure.

**Rollback condition:** roll back if step 1, 3, 4 or 7 fails, or if the error screen "Coś poszło nie tak" appears on the main path. Cosmetic defects do not require a rollback; fix them in a new release.

## 3. Roll back to the previous working version

1. Identify the last deployment whose smoke test passed (from the release record).
2. Provider step (Vercel; the steps follow https://vercel.com/docs/instant-rollback as read on 2026-12-27 and are still to be tried at the first deployment): on the project overview use **Instant Rollback** on the Production Deployment tile, pick the deployment and **Confirm Rollback**. Vercel points the production domain back to the chosen earlier deployment and does not change environment variables (this app has none). On the free Hobby plan only the immediately previous production deployment can be chosen, so keep releases small and roll back right after the first failed smoke test, not later.
   After a rollback Vercel stops auto-assigning new pushes to the production domain. Once the fix is ready, re-enable it with **Manage** on the production tile, or promote the fixed deployment (`vercel promote <deployment-id or url>`).
3. Repeat smoke-test steps 1, 3, 4 and 7 on the public URL.
4. Effect on data: visitors keep whatever is stored in their browsers. If the newer version wrote a save format the older version cannot read, the older version will not overwrite it: it shows a notice and offers to download the original save (Settings → "Pobierz poprzedni zapis"). Tell testers to export their scenario before a planned release that changes stored data.
5. Fix forward on a new commit; do not rewrite `main` history to undo a release.

## 4. Recovery plan

**Owner (decision 2026-12-27):** the repository owner, who is also the session facilitator, is responsible for incidents. Contact channel: GitHub Issues in this repository (enabled 2026-12-27) or, for testers without a GitHub account, a direct message to the facilitator. The repository owner has admin permission on the repository and creates the Vercel project, so the same person can roll back a release. Name a deputy before a longer test period. Issues are public: never put personal data, saved scenarios or recordings in them.

Diagnosis:

1. Reproduce in a fresh private window on the public URL. Note the route (the part after `#`), persona and the last action. If the tester saw "Coś poszło nie tak", ask for the diagnostic report ("Skopiuj raport diagnostyczny"): it holds the build ID (commit prefix), the time, the route path, the error type, up to four code locations, the save format version and the browser, never form content or saved data. Match its build ID with the release record. For visitors who accepted analytics, a `render_error` event with the same build, route and error type also appears in the PostHog project (Activity → Events, filter by event name); it carries no message or content. Visitors who refused have only the manual report.
2. Check the browser console for the error and the network tab for failed files (404 on assets usually means a wrong output directory or base path).
3. Compare the served deployment ID and commit with the release record. If the problem started with the latest release and meets the rollback condition, roll back first, then investigate.
4. Reproduce locally on the same commit with `npm run build` and `npm run preview`.

Help for an affected tester (their data is only in their browser):

1. If the error screen appears, use "Pobierz kopię zapisu" to save the raw data, then "Skopiuj raport diagnostyczny" for the report, then reload.
2. If the app opens, Settings → export the scenario. If the save is unreadable, Settings → "Pobierz poprzedni zapis".
3. As a last resort, reset the scenario in Settings and import the exported file.

Communication: tell the session facilitator and active testers what is affected, whether data in their browser is safe, and when to retry. Never ask testers to send real personal data or recordings.

## 5. Capacity and budget

Decision 2026-12-27: free Vercel Hobby plan, budget 0 PLN. Nothing in this prototype may require a paid plan; if a limit makes one necessary, the test period pauses instead of adding cost, and the owner decides.

Expected use: at most a few dozen AIPH3 participants and testers, a handful of sessions each per month. Measured size of the static build (`npm run build`, 2026-12-27): about 15.6 MB, of which 13 MB are company logos, 2.3 MB application code and fonts and 0.1 MB example CVs. Even if every visit downloaded the whole build, the Hobby allowance of 100 GB Fast Data Transfer per month (Vercel fair-use guidelines, read 2026-12-27) covers about 6,000 full visits, far above the expected use. Other Hobby limits that matter for releases: 100 deployments per day, 45 minutes build time, 100 MB of uploaded source files; the build is far below each.

Signal that a limit is reached: Vercel states that it can pause a Hobby team that exceeds its included usage and that a paused team does not resume on its own; the documentation does not promise a warning before that. Therefore check **Usage** in the Vercel dashboard before each larger test session and after the first week. If usage passes 50% of any allowance, tell the owner before the next session. If the site is paused, follow section 4 and tell testers the test is postponed.

## 6. Release record

| Date (Europe/Warsaw) | Commit         | Public address                            | Smoke test                                                                                                                                                                               |
| -------------------- | -------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-27           | `fc4ab2a51021` | https://doroboty-ai-brown-zeta.vercel.app | Passed: HTTPS with HSTS, the build ID in the served bundle equals the commit, 53 of 53 browser journeys pass against the address, no request leaves the host.                            |
| 2026-12-27           | `5e6a9da181ae` | https://doroboty-ai-brown-zeta.vercel.app | Built on Node.js 24.x after pinning `engines`; build ID in the served bundle equals the commit. Rollback trial (to `fc4ab2a51021` and back) passed with 53 of 53 browser journeys.       |
| 2026-12-28           | `ce0e94a3a8a4` | https://doroboty-ai-brown-zeta.vercel.app | Redeploy without cache after setting Install Command to `npm ci`: log shows `npm ci` and `npm run build`; 53 of 53 browser journeys pass against the address; TLS 1.3 and HSTS observed. |
| 2026-12-29           | `0e3b0ee34b97` | https://doroboty-ai-brown-zeta.vercel.app | Adds the `Uptime` check. 53 of 53 browser journeys pass against the address; TLS 1.3 and HSTS observed; the test notification of the uptime check reached the owner.                     |

Notes from the first release:

- The first two deployments were built on Node.js 26.x, because `engines` then allowed `>=24 <27` and overrode the project setting; CI used 24. `engines` was pinned to `24.x` afterwards.
- The per-deployment address (`doroboty-<id>-<team>.vercel.app`) redirects to a Vercel login because Deployment Protection is on. Only the production address is public; use it for the smoke test.
- To prove which commit is served without a dashboard, fetch the main script from the page and look for the 12-character commit prefix (the build ID shown in the diagnostic report).
- The browser journeys can be run against a deployment with a separate Playwright configuration kept outside the repository; tests that treat every `https://` request as external need the host's own origin excluded.
- Confirmed on 2026-12-28: Install Command is `npm ci`, Environment Variables is empty, and the build log shows no `engines` warning.

## 7. Monitoring and alerts

Signals and who receives them (decision 2026-12-27/29, free plans only):

| Signal                             | Source                                                                                                                                                                  | Recipient                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| A release did not build            | Vercel notification "Deployment Failures" (Settings → Account → My Notifications; web and email, confirmed on by the owner)                                             | The owner, by email                                              |
| The public address stops answering | GitHub Actions workflow `Uptime` (`.github/workflows/uptime.yml`), every 15 minutes: the page answers 200 and has the application root, and its main script answers 200 | The owner, through GitHub's failed-workflow notification (email) |

Vercel's error and usage anomaly alerts need a paid plan (Pro or Enterprise) and are not used. The workflow reads one public address and uses no secrets.

Limits to know: GitHub may delay scheduled runs by several minutes, so this is not a precise uptime figure. GitHub disables scheduled workflows in a public repository after 60 days without repository activity; re-enable it from the **Actions** tab. A failed run notifies the person who last edited the schedule line, so the owner's own commit should be the last one to touch it. The owner must have GitHub notifications for Actions enabled (Settings → Notifications → Actions, failed workflows).

Test the notification without a real outage: **Actions → Uptime → Run workflow** with "Fail on purpose" ticked. The run fails at once and the email should arrive within minutes. After the address, the check or the owner changes, repeat the test.
