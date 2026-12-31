import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CaptureResult } from "posthog-js";

const sdk = {
  init: vi.fn(),
  capture: vi.fn(),
  opt_out_capturing: vi.fn(),
  opt_in_capturing: vi.fn(),
  reset: vi.fn(),
  set_config: vi.fn(),
};
vi.mock("posthog-js", () => ({ default: sdk }));
vi.mock("posthog-js/dist/web-vitals.js", () => ({ default: {} }));

const cfg = { key: "phc_test", host: "https://eu.i.posthog.com", build: "abc123" };
const ORIGIN = "https://doroboty.example";

function stubBrowser(nav: Record<string, unknown> = {}) {
  const values = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => void values.set(k, v),
    removeItem: (k: string) => void values.delete(k),
    key: (i: number) => [...values.keys()][i] ?? null,
    get length() {
      return values.size;
    },
  };
  // Object.keys(localStorage) must list stored keys, as in a browser.
  const proxy = new Proxy(localStorage, {
    ownKeys: () => [...values.keys()],
    getOwnPropertyDescriptor: (_t, key) =>
      values.has(String(key))
        ? { enumerable: true, configurable: true, value: values.get(String(key)) }
        : undefined,
  });
  vi.stubGlobal("window", {
    localStorage: proxy,
    location: { host: "doroboty.example", origin: ORIGIN, hash: "#/oferty" },
  });
  vi.stubGlobal("navigator", nav);
  return values;
}

async function load() {
  vi.resetModules();
  return import("./analytics");
}

function event(name: string, properties: Record<string, unknown> = {}): CaptureResult {
  return { uuid: "u", event: name, properties } as CaptureResult;
}

beforeEach(() => {
  Object.values(sdk).forEach((fn) => fn.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

describe("consent gate and SDK lifecycle", () => {
  it("does not load or init the SDK before a choice or after a refusal", async () => {
    stubBrowser();
    const a = await load();
    a.track({ name: "$pageview", route: "/oferty" }, cfg);
    a.setConsent("denied");
    a.track({ name: "$pageview", route: "/oferty" }, cfg);
    await Promise.resolve();
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.capture).not.toHaveBeenCalled();
    expect(a.readConsent()).toBe("denied");
  });

  it("does nothing without a configured project key", async () => {
    stubBrowser();
    const a = await load();
    a.setConsent("granted");
    a.track({ name: "$pageview", route: "/" }, { ...cfg, key: undefined });
    await new Promise((r) => setTimeout(r, 10));
    expect(sdk.init).not.toHaveBeenCalled();
  });

  it("initializes once with the narrow configuration after consent", async () => {
    stubBrowser();
    const a = await load();
    a.setConsent("granted");
    a.track({ name: "application_submitted", slug: "ux-designer" }, cfg);
    a.track({ name: "offer_apply_clicked", slug: "ux-designer" }, cfg);
    await vi.waitFor(() => expect(sdk.capture).toHaveBeenCalledTimes(2));
    expect(sdk.init).toHaveBeenCalledTimes(1);
    const [key, options] = sdk.init.mock.calls[0];
    expect(key).toBe("phc_test");
    expect(options).toMatchObject({
      api_host: "https://eu.i.posthog.com",
      persistence: "localStorage",
      person_profiles: "never",
      capture_pageview: false,
      rageclick: false,
      capture_dead_clicks: false,
      capture_heatmaps: false,
      capture_exceptions: false,
      capture_performance: {
        web_vitals: true,
        web_vitals_attribution: false,
        network_timing: false,
      },
      disable_session_recording: true,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      autocapture: { dom_event_allowlist: ["click"], element_allowlist: ["a", "button"] },
    });
    expect(sdk.capture).toHaveBeenCalledWith("application_submitted", {
      slug: "ux-designer",
      $current_url: `${ORIGIN}/#/oferty`,
    });
  });

  it("opts out, resets and clears stored ids on withdrawal, and opts in again on a new grant", async () => {
    const values = stubBrowser();
    const a = await load();
    a.setConsent("granted");
    a.track({ name: "$pageview", route: "/" }, cfg);
    await vi.waitFor(() => expect(sdk.capture).toHaveBeenCalled());
    values.set("ph_phc_test_posthog", "{}");
    values.set("__ph_opt_in_out_phc_test", "1");
    a.setConsent("denied");
    await vi.waitFor(() => expect(sdk.opt_out_capturing).toHaveBeenCalled());
    expect(sdk.reset).toHaveBeenCalled();
    expect(sdk.set_config).toHaveBeenCalledWith({ disable_persistence: true });
    expect([...values.keys()].filter((k) => k.includes("ph_"))).toEqual([]);
    expect(values.get(a.CONSENT_KEY)).toBe("denied");
    sdk.capture.mockClear();
    a.track({ name: "$pageview", route: "/" }, cfg);
    await new Promise((r) => setTimeout(r, 10));
    expect(sdk.capture).not.toHaveBeenCalled();
    a.setConsent("granted");
    await vi.waitFor(() => expect(sdk.opt_in_capturing).toHaveBeenCalled());
    expect(sdk.set_config).toHaveBeenLastCalledWith({ disable_persistence: false });
  });

  it("drops every event once consent is not granted, whatever the SDK state", async () => {
    const values = stubBrowser();
    const a = await load();
    a.setConsent("granted");
    const options = a.sdkConfig(cfg);
    const send = options.before_send as (e: CaptureResult | null) => CaptureResult | null;
    expect(send(event("$pageview"))).not.toBeNull();
    values.set(a.CONSENT_KEY, "denied");
    expect(send(event("$pageview"))).toBeNull();
    expect(send(event("$autocapture"))).toBeNull();
    values.delete(a.CONSENT_KEY);
    expect(send(event("$pageview"))).toBeNull();
  });

  it("never throws when the SDK fails to load or capture", async () => {
    stubBrowser();
    const a = await load();
    a.setConsent("granted");
    sdk.init.mockImplementation(() => {
      throw new Error("boom");
    });
    expect(() => a.track({ name: "$pageview", route: "/" }, cfg)).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
  });
});

describe("what leaves the browser", () => {
  it("honors Do Not Track and Global Privacy Control", async () => {
    stubBrowser();
    const a = await load();
    expect(a.trackingRefused({ doNotTrack: "1" } as Navigator)).toBe(true);
    expect(a.trackingRefused({ globalPrivacyControl: true } as unknown as Navigator)).toBe(true);
    expect(a.trackingRefused({ doNotTrack: "0" } as Navigator)).toBe(false);
  });

  it("keeps generated ids and query strings out of routes", async () => {
    const a = await load();
    expect(a.routeTemplate("#/app/aplikacje/9f3c-secret-id")).toBe("/app/aplikacje/:id");
    expect(a.routeTemplate("/app/kandydaci/abc")).toBe("/app/kandydaci/:id");
    expect(a.routeTemplate("/oferty?q=moje+nazwisko")).toBe("/oferty");
    expect(a.routeTemplate("/oferty/ux-designer")).toBe("/oferty/ux-designer");
    expect(a.routeTemplate("")).toBe("/");
  });

  it("drops every event outside the fixed list", async () => {
    const a = await load();
    for (const name of [
      "$exception",
      "$identify",
      "$rageclick",
      "$dead_click",
      "$snapshot",
      "$set",
    ])
      expect(a.sanitizeEvent(event(name), "#/oferty", ORIGIN, "b")).toBeNull();
    for (const name of [
      "$pageview",
      "$pageleave",
      "$web_vitals",
      "offer_apply_clicked",
      "application_submitted",
      "render_error",
    ])
      expect(a.sanitizeEvent(event(name), "#/oferty", ORIGIN, "b")).not.toBeNull();
    expect(a.sanitizeEvent(null, "#/oferty", ORIGIN, "b")).toBeNull();
  });

  it("keeps only the measured numbers of a web vitals event", async () => {
    const a = await load();
    const result = a.sanitizeEvent(
      event("$web_vitals", {
        $current_url: `${ORIGIN}/#/oferty?q=moje-nazwisko`,
        $web_vitals_LCP_value: 812,
        $web_vitals_LCP_event: { name: "LCP", attribution: { element: "#kandydat-jan" } },
        $web_vitals_CLS_value: 0.01,
      }),
      "#/oferty?q=moje-nazwisko",
      ORIGIN,
      "b",
    )!;
    expect(result.properties).toMatchObject({
      $web_vitals_LCP_value: 812,
      $web_vitals_CLS_value: 0.01,
      $current_url: `${ORIGIN}/#/oferty`,
    });
    expect(JSON.stringify(result)).not.toContain("kandydat-jan");
    expect(JSON.stringify(result)).not.toContain("moje-nazwisko");
  });

  it("captures automatic clicks only on public pages", async () => {
    const a = await load();
    const click = event("$autocapture", { $el_text: "Aplikuj" });
    for (const hash of [
      "#/oferty",
      "#/oferty/ux-designer",
      "#/aplikuj/ux-designer",
      "#/",
      "",
      "#/metodologia",
      "#/polityka-prywatnosci",
    ])
      expect(a.sanitizeEvent(click, hash, ORIGIN, "b"), hash).not.toBeNull();
    for (const hash of [
      "#/app/aplikacje/abc",
      "#/app/profil",
      "#/auth/sign-in",
      "#/app/kandydaci/x1",
    ])
      expect(a.sanitizeEvent(click, hash, ORIGIN, "b"), hash).toBeNull();
  });

  it("rewrites URLs to the route template, removes referrers and trims element text", async () => {
    const a = await load();
    const result = a.sanitizeEvent(
      event("$autocapture", {
        $current_url: `${ORIGIN}/#/oferty?q=moje-nazwisko`,
        $session_entry_url: `${ORIGIN}/#/aplikuj/ux-designer?next=secret`,
        $pathname: "/",
        $referrer: "https://search.example/?q=x",
        $referring_domain: "search.example",
        $initial_referrer: "https://search.example/",
        $el_text: ` ${"x".repeat(300)} `,
      }),
      "#/oferty?q=moje-nazwisko",
      ORIGIN,
      "abc123",
    )!;
    expect(result.properties).toMatchObject({
      $current_url: `${ORIGIN}/#/oferty`,
      $session_entry_url: `${ORIGIN}/#/aplikuj/ux-designer`,
      $pathname: "/oferty",
      app: "doroboty-ai",
      build: "abc123",
    });
    expect(Object.keys(result.properties).filter((k) => k.includes("referr"))).toEqual([]);
    expect((result.properties.$el_text as string).length).toBe(100);
    expect(JSON.stringify(result)).not.toContain("moje-nazwisko");
    expect(JSON.stringify(result)).not.toContain("secret");
  });

  it("keeps entry and previous page fields consistent with the sanitized URLs", async () => {
    const a = await load();
    const result = a.sanitizeEvent(
      event("$pageview", {
        $current_url: `${ORIGIN}/#/oferty`,
        $session_entry_url: `${ORIGIN}/`,
        $session_entry_pathname: "/",
        $prev_pageview_pathname: "/",
        $pathname: "/",
      }),
      "#/oferty",
      ORIGIN,
      "b",
    )!;
    expect(result.properties).toMatchObject({
      $pathname: "/oferty",
      $session_entry_url: `${ORIGIN}/`,
      $session_entry_pathname: "/",
    });
    expect(result.properties).not.toHaveProperty("$prev_pageview_pathname");
  });

  it("uses the route of an explicit event and keeps render errors free of ids and messages", async () => {
    const a = await load();
    const result = a.sanitizeEvent(
      event("render_error", {
        $current_url: `${ORIGIN}/#/app/aplikacje/x1?q=a`,
        error_type: "TypeError",
        frames: ["a", "b", "c", "d", "e"],
      }),
      "#/oferty",
      ORIGIN,
      "b",
    )!;
    expect(result.properties.$pathname).toBe("/app/aplikacje/:id");
    expect(result.properties.frames).toHaveLength(4);
    expect(JSON.stringify(result)).not.toContain("x1");
  });
});
