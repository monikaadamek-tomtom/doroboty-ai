// Opt-in product analytics sent to PostHog Cloud (EU) through its public capture endpoint.
//
// Privacy rules enforced here, not by callers:
// - Nothing is sent without a stored "granted" choice, a configured project key, and no
//   Do Not Track / Global Privacy Control signal. A missing key means a no-op (local, CI, forks).
// - Events carry a fixed vocabulary and fixed properties. Free text, names, CV content, query
//   strings and generated record ids never leave the browser.
// - The anonymous id is random, lives only in localStorage after consent and is removed on
//   withdrawal. Events are sent with `$process_person_profile: false` (no person profile).

export const CONSENT_KEY = "doroboty.analytics-consent";
const ANON_KEY = "doroboty.analytics-id";
const DEFAULT_HOST = "https://eu.i.posthog.com";

export type Consent = "granted" | "denied" | null;

export type AnalyticsEvent =
  | { name: "$pageview"; route: string }
  | { name: "offer_apply_clicked"; slug: string }
  | { name: "application_submitted"; slug: string }
  | { name: "render_error"; route: string; errorType: string; frames: string[] };

export interface AnalyticsConfig {
  key: string | undefined;
  host?: string;
  build: string;
}

const config: AnalyticsConfig = {
  key: import.meta.env.VITE_POSTHOG_KEY,
  host: import.meta.env.VITE_POSTHOG_HOST,
  build: typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "local",
};

const listeners = new Set<() => void>();

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Browser signals that mean "do not track"; they win over any stored choice. */
export function trackingRefused(nav: Navigator = navigator) {
  const gpc = (nav as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
  return gpc || nav.doNotTrack === "1";
}

export function analyticsAvailable(cfg: AnalyticsConfig = config) {
  return Boolean(cfg.key) && !trackingRefused();
}

export function readConsent(): Consent {
  const value = storage()?.getItem(CONSENT_KEY);
  return value === "granted" || value === "denied" ? value : null;
}

export function setConsent(choice: "granted" | "denied") {
  const store = storage();
  try {
    store?.setItem(CONSENT_KEY, choice);
    if (choice === "denied") store?.removeItem(ANON_KEY);
  } catch {
    // Storage is unavailable: the choice cannot persist, so nothing is sent.
  }
  listeners.forEach((listener) => listener());
}

export function subscribeConsent(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function anonymousId() {
  const store = storage();
  const existing = store?.getItem(ANON_KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  try {
    store?.setItem(ANON_KEY, id);
  } catch {
    // A new id per page load is acceptable when storage is unavailable.
  }
  return id;
}

/** Normalizes a hash route to a path that holds no personal or generated ids. */
export function routeTemplate(path: string) {
  const clean = (path.replace(/^#/, "").split("?")[0] || "/").slice(0, 120);
  const parts = clean.split("/");
  // /app/aplikacje/<generated id> and /app/kandydaci/<generated id>
  if (parts[1] === "app" && parts.length > 3) return `/app/${parts[2]}/:id`;
  return clean;
}

export function buildPayload(event: AnalyticsEvent, cfg: AnalyticsConfig, distinctId: string) {
  const route = "route" in event ? routeTemplate(event.route) : undefined;
  const properties: Record<string, unknown> = {
    $process_person_profile: false,
    $host: window.location.host,
    $pathname: route,
    $current_url: route ? `${window.location.origin}/#${route}` : undefined,
    app: "doroboty-ai",
    build: cfg.build,
  };
  if (event.name === "offer_apply_clicked" || event.name === "application_submitted")
    properties.slug = event.slug.slice(0, 120);
  if (event.name === "render_error") {
    properties.error_type = event.errorType;
    properties.frames = event.frames;
  }
  return {
    api_key: cfg.key,
    event: event.name,
    distinct_id: distinctId,
    timestamp: new Date().toISOString(),
    properties,
  };
}

/** Sends one event if the visitor consented; never throws and never blocks the UI. */
export function track(event: AnalyticsEvent, cfg: AnalyticsConfig = config) {
  if (!analyticsAvailable(cfg) || readConsent() !== "granted") return;
  try {
    const body = JSON.stringify(buildPayload(event, cfg, anonymousId()));
    void fetch(`${cfg.host || DEFAULT_HOST}/i/v0/e/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
      credentials: "omit",
    }).catch(() => undefined);
  } catch {
    // Analytics must never break the product.
  }
}
