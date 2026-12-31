// Opt-in product analytics sent to PostHog Cloud (EU) with the official posthog-js SDK.
//
// Privacy rules are enforced here, not by callers:
// - The SDK is not even downloaded until the visitor has chosen "granted", a project key is
//   configured and the browser sends no Do Not Track / Global Privacy Control signal. A missing
//   key means a no-op (local runs, CI, forks, preview deployments).
// - Everything the SDK produces goes through `sanitizeEvent`: only a fixed list of events is
//   sent, URLs are reduced to the hash route template, referrers are removed and automatic click
//   capture is limited to buttons and links on public pages (never the signed-in workspace).
// - Session recording, heatmaps, dead/rage clicks, exception capture, web vitals, surveys, feature
//   flags and person profiles are off; storage is localStorage only (no cookies).

import type { CaptureResult, PostHog, PostHogConfig } from "posthog-js";

export const CONSENT_KEY = "doroboty.analytics-consent";
const DEFAULT_HOST = "https://eu.i.posthog.com";

export type Consent = "granted" | "denied" | null;

export type AnalyticsEvent =
  | { name: "$pageview"; route: string }
  | { name: "$pageleave"; route: string }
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

/** Removes everything the SDK keeps in localStorage (ids, session, opt-in flags). */
function clearSdkStorage() {
  const store = storage();
  if (!store) return;
  for (const key of Object.keys(store))
    if (key.startsWith("ph_") || key.startsWith("__ph_") || key.startsWith("ph-")) {
      try {
        store.removeItem(key);
      } catch {
        // Nothing more can be done when storage refuses the removal.
      }
    }
}

export function setConsent(choice: "granted" | "denied") {
  try {
    storage()?.setItem(CONSENT_KEY, choice);
  } catch {
    // Storage is unavailable: the choice cannot persist, so nothing is sent.
  }
  if (choice === "denied") withdraw();
  else resume();
  listeners.forEach((listener) => listener());
}

export function subscribeConsent(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---- Route handling and sanitizing -------------------------------------------------------

/** Normalizes a hash route to a path that holds no personal or generated ids. */
export function routeTemplate(path: string) {
  const clean = (path.replace(/^#/, "").split("?")[0] || "/").slice(0, 120);
  const parts = clean.split("/");
  // /app/aplikacje/<generated id> and /app/kandydaci/<generated id>
  if (parts[1] === "app" && parts.length > 3) return `/app/${parts[2]}/:id`;
  return clean;
}

const SENT_EVENTS = new Set([
  "$pageview",
  "$pageleave",
  "$web_vitals",
  "$autocapture",
  "offer_apply_clicked",
  "application_submitted",
  "render_error",
]);

/** Routes where clicks may be captured automatically: public pages without personal data. */
const AUTOCAPTURE_ROUTE = /^\/($|oferty(\/|$)|aplikuj\/|metodologia$|polityka-prywatnosci$)/;
const MAX_TEXT = 100;

export function autocaptureAllowed(route: string) {
  return AUTOCAPTURE_ROUTE.test(routeTemplate(route));
}

function urlOf(route: string, origin: string) {
  return route === "/" ? `${origin}/` : `${origin}/#${route}`;
}

function hashOf(value: string) {
  const index = value.indexOf("#");
  return index < 0 ? "" : value.slice(index);
}

/**
 * Last line of defense for everything the SDK produces: drops events outside the fixed list,
 * keeps automatic clicks to public pages, and rewrites URLs to the route template.
 */
export function sanitizeEvent(
  event: CaptureResult | null,
  currentHash: string,
  origin: string,
  build: string,
): CaptureResult | null {
  if (!event || !SENT_EVENTS.has(event.event)) return null;
  const explicit = event.properties?.$current_url;
  const route = routeTemplate(typeof explicit === "string" ? hashOf(explicit) : currentHash);
  if (event.event === "$autocapture" && !autocaptureAllowed(route)) return null;
  const properties: Record<string, unknown> = { ...event.properties };
  for (const key of Object.keys(properties)) {
    const lower = key.toLowerCase();
    if (lower.includes("referr")) delete properties[key];
    else if (lower.includes("pathname")) {
      // The SDK ignores the hash, so its other pathname fields are always "/" and would
      // contradict the sanitized URLs. Only the current page is kept, the entry page is derived.
      if (key === "$pathname") properties[key] = route;
      else delete properties[key];
    } else if (lower.endsWith("url") && typeof properties[key] === "string")
      properties[key] = urlOf(routeTemplate(hashOf(properties[key] as string)), origin);
  }
  if (event.event === "$web_vitals") {
    // Keep the measured numbers; the detail objects can carry element selectors and URLs.
    for (const key of Object.keys(properties)) {
      if (key.startsWith("$web_vitals_") && !key.endsWith("_value")) delete properties[key];
    }
  }
  if (typeof properties.$session_entry_url === "string")
    properties.$session_entry_pathname = routeTemplate(hashOf(properties.$session_entry_url));
  properties.$current_url = urlOf(route, origin);
  properties.$pathname = route;
  properties.app = "doroboty-ai";
  properties.build = build;
  if (typeof properties.$el_text === "string")
    properties.$el_text = properties.$el_text.trim().slice(0, MAX_TEXT);
  if (Array.isArray(properties.frames)) properties.frames = properties.frames.slice(0, 4);
  return { ...event, properties, $set: undefined, $set_once: undefined, $unset: undefined };
}

export function sdkConfig(cfg: AnalyticsConfig): Partial<PostHogConfig> {
  return {
    api_host: cfg.host || DEFAULT_HOST,
    persistence: "localStorage",
    person_profiles: "never",
    capture_pageview: false,
    capture_pageleave: true,
    autocapture: {
      dom_event_allowlist: ["click"],
      element_allowlist: ["a", "button"],
      capture_copied_text: false,
    },
    rageclick: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_exceptions: false,
    // Web vitals only: numbers about load speed and layout shift. No request timings and no
    // attribution (element selectors); the plain measuring script ships with the app.
    capture_performance: { web_vitals: true, web_vitals_attribution: false, network_timing: false },
    disable_session_recording: true,
    disable_surveys: true,
    disable_conversations: true,
    disable_web_experiments: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    advanced_disable_toolbar_metrics: true,
    save_referrer: false,
    // Consent is checked again for every event: withdrawing stops capture at once, whatever state
    // the SDK's own opt-out flag is in (it is removed together with the other SDK storage).
    before_send: (event) =>
      readConsent() === "granted"
        ? sanitizeEvent(event, window.location.hash, window.location.origin, cfg.build)
        : null,
  };
}

// ---- SDK lifecycle -----------------------------------------------------------------------

let client: Promise<PostHog | null> | null = null;

function ready(cfg: AnalyticsConfig) {
  if (!analyticsAvailable(cfg) || readConsent() !== "granted") return null;
  // The web vitals measuring script ships with the app, so the SDK never loads it from a CDN.
  client ??= Promise.all([import("posthog-js"), import("posthog-js/dist/web-vitals.js")])
    .then(([{ default: posthog }]) => {
      posthog.init(cfg.key!, sdkConfig(cfg));
      return posthog;
    })
    .catch(() => null);
  return client;
}

function withdraw() {
  void client?.then((posthog) => {
    posthog?.opt_out_capturing();
    posthog?.reset();
    // A loaded SDK keeps re-saving its ids; this stops it and deletes what it saved.
    posthog?.set_config({ disable_persistence: true });
    clearSdkStorage();
  });
  clearSdkStorage();
}

function resume() {
  // A loaded SDK stays loaded; it only has to be opted in again.
  void client?.then((posthog) => {
    posthog?.set_config({ disable_persistence: false });
    posthog?.opt_in_capturing();
  });
}

/** Sends one event if the visitor consented; never throws and never blocks the UI. */
export function track(event: AnalyticsEvent, cfg: AnalyticsConfig = config) {
  try {
    // The page the event belongs to is fixed now: the SDK may load after navigation has moved on.
    const route = routeTemplate("route" in event ? event.route : window.location.hash);
    void ready(cfg)?.then((posthog) => {
      if (!posthog) return;
      const properties: Record<string, unknown> = {
        $current_url: urlOf(route, window.location.origin),
      };
      if (event.name === "offer_apply_clicked" || event.name === "application_submitted")
        properties.slug = event.slug.slice(0, 120);
      if (event.name === "render_error") {
        properties.error_type = event.errorType;
        properties.frames = event.frames.slice(0, 4);
      }
      posthog.capture(event.name, properties);
    });
  } catch {
    // Analytics must never break the product.
  }
}
