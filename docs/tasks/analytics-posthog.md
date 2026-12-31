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

## Follow-up: official SDK with Autocapture (2026-12-30)

### Intent

The course task for this part asks for the PostHog library with Autocapture and a visible click event ("Pageview and Autocapture from the production address"). Part B first used a plain `fetch` client with custom events. Owner decision 2026-12-30: switch to `posthog-js` and add Autocapture, keeping the privacy scope as narrow as possible.

### Design

- `src/lib/analytics.ts` now loads `posthog-js` lazily (separate ~360 KB chunk) only after consent, with a key, and without DNT/GPC. The same `track()` API and event names are kept.
- Autocapture: clicks only, `a` and `button` elements only, no copied text. Allowed only on public routes (home, offers, offer detail, application form, methodology, privacy); never on `/auth` or `/app` (persona names, candidate records).
- `before_send` is the last filter: only `$pageview`, `$pageleave`, `$web_vitals`, `$autocapture` and the three custom events pass; URLs become the hash route template; referrers are removed; `$el_text` is cut to 100 characters; person properties are dropped.
- Off: session recording, heatmaps, dead/rage clicks, exception autocapture, request timings, surveys, conversations, web experiments, remote flags and external scripts, person profiles, cookies (persistence is localStorage). (Both PostHog Health notes are handled in "Health warnings" below.)
- Withdrawal: opt out, reset, and removal of every `ph_*` localStorage key.
- Banner and Privacy page text describe the automatic clicks and the standard SDK properties.

### Evidence

- Unit tests (SDK mocked): consent gate, init options, withdrawal and re-consent, route gating for Autocapture, URL/referrer/text sanitizing, event allowlist.
- Browser tests on a build with a fake key (requests intercepted, bodies gunzipped): events only to `eu.i.posthog.com`, no cookies, clicks captured on public pages and not on sign-in or workspace pages, inputs never captured, refusal/DNT/withdrawal behaviors, apply click, render error and submitted application. Removing the route filter makes the workspace test fail.
- Size: the main bundle is unchanged (about 227 KB gzip); the SDK chunk is about 123 KB gzip and is downloaded only after consent.
- Found by the browser tests and fixed: after withdrawal the SDK kept capturing (clearing its storage also deleted its own opt-out flag) and re-saved its ids. Consent is now checked again in `before_send` for every event, persistence is disabled on withdrawal and enabled again on a new grant, and the consent buttons carry `ph-no-capture`. Events captured shortly before withdrawal can still be delivered within about three seconds (the SDK batches).
- The browser tests mask automation signals (`navigator.webdriver`, `userAgentData`) because the SDK drops events from browsers that look automated; the playwright `analytics` project runs after the main journeys, because both together made timing-sensitive journeys flaky.
- Production check and the owner's own click in PostHog Activity are recorded below once deployed.

### Production check of the SDK build (2026-12-31)

- Deployed build `c4e416ce9429` (PR #12). In a clean session on `https://doroboty-ai-brown-zeta.vercel.app`: before a choice the banner shows and there are 0 PostHog requests and the SDK chunk is not downloaded; after a refusal 0 requests, no SDK, no cookies.
- The owner's own test at 2026-12-31 09:03:07 UTC (10:03 CET): consent accepted, click on "Zobacz oferty" on the home page. PostHog Activity shows `$autocapture` (`$el_text` "Zobacz oferty", `$current_url` the production address, `$event_type` click, build `c4e416ce9429`) and `$pageview` of `/#/oferty` 70 ms later (same session and device id), both `$process_person_profile: false`. The owner pasted both events from the PostHog project.
- Defect found in the pasted `$pageview` and fixed in the next change: `$session_entry_pathname` and `$prev_pageview_pathname` carried the current route (`/oferty`) while the entry URL was `/`, because the sanitizer rewrote every field whose name contains "pathname". Now only `$pathname` is rewritten, the entry pathname is derived from the sanitized entry URL and the other fields are dropped.

### Health warnings (2026-12-31)

PostHog Health still listed two warnings after the SDK change:

- "Without `$pageleave` events, bounce rate and session duration might be inaccurate": the SDK only reports `$pageleave` when the tab closes, and this app navigates with hash routes, so a visit that moves between pages never reported one. The Shell effect now sends `$pageleave` for the route that is left (cleanup of the pageview effect); the SDK adds its own on tab close.
- "`$web_vitals`": enabled in a privacy-preserving form. The SDK's measuring script is normally fetched from PostHog's asset CDN; the app imports `posthog-js/dist/web-vitals.js` itself instead, so `disable_external_dependency_loading` stays on. Attribution is off (`web_vitals_attribution: false`), and `before_send` drops every `$web_vitals_*` property that is not a plain `_value`. A sent event carries FCP/LCP/CLS/INP numbers, the sanitized route and the usual SDK properties. The consent banner and Privacy page mention load times.
- Both items disappear from Health only after new events have arrived from the deployed build; the check looks at recent events, so it can take a visit and some time to clear.
- Tests: `src/lib/analytics.test.ts` (sanitizer keeps only values), `tests/e2e/analytics.spec.ts` (page leave on route change, `$web_vitals` after leaving, no request outside `eu.i.posthog.com`).
