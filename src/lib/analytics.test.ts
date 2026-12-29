import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_KEY,
  buildPayload,
  readConsent,
  routeTemplate,
  setConsent,
  track,
  trackingRefused,
  type AnalyticsConfig,
} from "./analytics";

const cfg: AnalyticsConfig = { key: "phc_test", host: "https://eu.i.posthog.com", build: "abc123" };

function stubBrowser(nav: Record<string, unknown> = {}) {
  const values = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => void values.set(k, v),
      removeItem: (k: string) => void values.delete(k),
    },
    location: { host: "doroboty.example", origin: "https://doroboty.example" },
  });
  vi.stubGlobal("navigator", nav);
  const fetchMock = vi.fn(() => Promise.resolve(new Response("{}")));
  vi.stubGlobal("fetch", fetchMock);
  return { values, fetchMock };
}

afterEach(() => vi.unstubAllGlobals());

describe("analytics consent and delivery", () => {
  let env: ReturnType<typeof stubBrowser>;
  beforeEach(() => {
    env = stubBrowser();
  });

  it("sends nothing before a choice or after a refusal", () => {
    track({ name: "$pageview", route: "/oferty" }, cfg);
    setConsent("denied");
    track({ name: "$pageview", route: "/oferty" }, cfg);
    expect(env.fetchMock).not.toHaveBeenCalled();
    expect(readConsent()).toBe("denied");
  });

  it("sends nothing without a configured project key", () => {
    setConsent("granted");
    track({ name: "$pageview", route: "/oferty" }, { ...cfg, key: undefined });
    expect(env.fetchMock).not.toHaveBeenCalled();
  });

  it("sends an anonymous event to the EU host after consent", async () => {
    stubBrowser();
    const fetchMock = vi.fn(() => Promise.resolve(new Response("{}")));
    vi.stubGlobal("fetch", fetchMock);
    setConsent("granted");
    track({ name: "application_submitted", slug: "ux-designer" }, cfg);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://eu.i.posthog.com/i/v0/e/");
    expect(init.credentials).toBe("omit");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      api_key: "phc_test",
      event: "application_submitted",
      properties: {
        $process_person_profile: false,
        $host: "doroboty.example",
        slug: "ux-designer",
        build: "abc123",
      },
    });
    expect(body.distinct_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("removes the anonymous id when consent is withdrawn", () => {
    setConsent("granted");
    track({ name: "$pageview", route: "/" }, cfg);
    expect(env.values.has("doroboty.analytics-id")).toBe(true);
    setConsent("denied");
    expect(env.values.has("doroboty.analytics-id")).toBe(false);
    expect(env.values.get(CONSENT_KEY)).toBe("denied");
  });

  it("never throws when delivery fails", () => {
    setConsent("granted");
    env.fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));
    expect(() => track({ name: "$pageview", route: "/" }, cfg)).not.toThrow();
  });
});

describe("analytics privacy rules", () => {
  it("honors Do Not Track and Global Privacy Control", () => {
    expect(trackingRefused({ doNotTrack: "1" } as Navigator)).toBe(true);
    expect(trackingRefused({ globalPrivacyControl: true } as unknown as Navigator)).toBe(true);
    expect(trackingRefused({ doNotTrack: "0" } as Navigator)).toBe(false);
  });

  it("keeps generated ids and query strings out of routes", () => {
    expect(routeTemplate("#/app/aplikacje/9f3c-secret-id")).toBe("/app/aplikacje/:id");
    expect(routeTemplate("/app/kandydaci/abc")).toBe("/app/kandydaci/:id");
    expect(routeTemplate("/oferty?q=moje+nazwisko")).toBe("/oferty");
    expect(routeTemplate("/oferty/ux-designer")).toBe("/oferty/ux-designer");
    expect(routeTemplate("")).toBe("/");
  });

  it("builds render errors from type and code locations only", () => {
    stubBrowser();
    const payload = buildPayload(
      {
        name: "render_error",
        route: "#/app/aplikacje/x1?q=a",
        errorType: "TypeError",
        frames: ["at a (b.js:1:2)"],
      },
      cfg,
      "id",
    );
    expect(payload.properties).toMatchObject({
      error_type: "TypeError",
      frames: ["at a (b.js:1:2)"],
      $pathname: "/app/aplikacje/:id",
    });
    expect(JSON.stringify(payload)).not.toContain("x1");
    expect(JSON.stringify(payload)).not.toContain("message");
  });
});
