# Live 7, part B: opt-in analytics (PostHog Cloud EU)

## Intent

Make the public app record events in a PostHog project, so a controlled test can show an event from the public version with time, domain and receipt. This also closes the audit item `error-observability` (automatic capture was deferred from part A to this part). Initial state: no analytics at all (`FEATURES.md` SYS-03 "Removed").

## Owner decisions (2026-12-29)

- Provider and host: PostHog Cloud EU, free plan (0 PLN). The owner creates the project and enters the public key in Vercel; the key is never pasted into the conversation.
- Consent: opt-in banner, off by default; choice stored in localStorage; changeable on the Privacy page.
- Events: page view (traffic), apply click (attempt), application submitted (success, after the local save). Plus `render_error` for automatic error capture. No form content, names, CV or saved data.

## Design

- `src/lib/analytics.ts`: plain `fetch` to `/i/v0/e/` instead of the SDK. No cookies, autocapture, session recording or person profiles; no new dependency (`npm audit` unchanged). Everything is a no-op without `VITE_POSTHOG_KEY`, without a stored "granted" choice, or with Do Not Track / Global Privacy Control.
- Event vocabulary is closed (`AnalyticsEvent`); routes are normalized (`routeTemplate`: no query, no generated record ids). Common properties: `$host`, `$pathname`, `$current_url`, `app`, `build`, `$process_person_profile: false`.
- `src/features/prototype/analytics-consent.tsx`: banner (Shell) and settings block (Privacy page). Styling is one `.analytics-banner` rule in `poster-people.css` composed from the existing Button and outlined-surface recipe.
- Wiring: Shell effect (page view per route and on consent), marketplace apply links, `workspace.tsx` submit success, `RenderErrorBoundary.componentDidCatch` (error type and code locations only, same fields as the manual report).
- Tests: `src/lib/analytics.test.ts` (consent, DNT/GPC, payload privacy, id removal); `tests/e2e/analytics.spec.ts` runs against a separate build with a fake key (`scripts/serve-analytics-e2e.mjs`, port 3108) and intercepts PostHog requests.

## Acceptance criteria

1. Without a key (default build, CI): no banner, no PostHog request; all 53 existing journeys still pass.
2. With a key: no request before consent; refusal sends nothing and is remembered; withdrawal removes the anonymous id; DNT disables.
3. Payloads contain no message, name, query string or record id (unit and e2e).
4. `./scripts/verify` passes; the banner works at desktop and 390 px and by keyboard.
5. Receipt: an event from the public Vercel domain is visible in the PostHog project with time, domain and event name. This needs the owner's key in Vercel and a dashboard check; it is not claimed until done.

## Results (2026-12-29, Europe/Warsaw)

- PR #8 merged (`5940631adb4f`). The first production build had no key: the Vercel variable was not yet applied to Production. After the owner fixed it and redeployed, the public bundle (`index-DRD3fnwp.js`) contains the public project key (one `phc_` occurrence); no secret patterns.
- Controlled test on `https://doroboty-ai-brown-zeta.vercel.app`, clean browser session, synthetic person (Anna Kowalska, offer `ai-product-manager`), 2026-12-29 16:24 UTC (17:24 CET): 0 PostHog requests before the banner choice; after consent 6 `$pageview`, 1 `offer_apply_clicked`, 1 `application_submitted`, every request answered 200 by `eu.i.posthog.com`, `$host` = `doroboty-ai-brown-zeta.vercel.app`, `build` = `5940631adb4f`. An aborted earlier run of the same script sent 1–2 extra `$pageview`.
- Error capture: 2026-12-29 16:30:03 UTC a test fault produced the recovery screen and one `render_error` (HTTP 200). The owner confirmed receipt of the event in the PostHog project (same timestamp, `distinct_id` and build; properties `error_type`, `frames`, no message). The owner also confirmed the traffic, attempt and success events appeared.
- Receipt is therefore confirmed by the owner's view of the PostHog project, not by an API call from this session.
- Observations: PostHog adds `$geoip_*` properties (city, postal code, time zone) from the client IP on the server side; this is a project setting in PostHog, not something the app sends, and it is described on the Privacy page only in general terms. There is no separate PostHog project for tests, so these synthetic test events are in the production project. Only visitors who accept the banner are measured; the banner also covers the bottom edge of the page until a choice is made.
- Not done: no alert on `render_error` in PostHog; the `application_submitted` browser test was added afterwards (2026-12-30, `tests/e2e/analytics.spec.ts`): no event for an invalid attempt, exactly one after the saved submission, no form text or name in any payload. Removing the `track` call makes it fail.
