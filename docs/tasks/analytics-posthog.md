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
