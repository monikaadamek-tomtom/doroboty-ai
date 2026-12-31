import { test, expect, type Page } from "@playwright/test";
import { gunzipSync } from "node:zlib";

type Captured = { event: string; distinct_id: string; properties: Record<string, unknown> };

// The SDK drops events from browsers that look automated. This makes the test browser look like
// a regular one; it changes nothing in the product.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    Object.defineProperty(navigator, "userAgentData", {
      get: () => ({
        brands: [{ brand: "Chromium", version: "130" }],
        mobile: false,
        platform: "Windows",
        getHighEntropyValues: async () => ({}),
      }),
    });
  });
});

// Intercepts every PostHog request so nothing leaves the test. The SDK sends batches of events.
async function capture(page: Page) {
  const events: Captured[] = [];
  const hosts: string[] = [];
  await page.route(/^https:\/\/[^/]*posthog\.com\//, async (route) => {
    const request = route.request();
    hosts.push(new URL(request.url()).host);
    // The SDK gzips request bodies when the browser supports it.
    const raw = request.postDataBuffer();
    const text = raw ? (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString() : "";
    const body = text.startsWith("{") ? JSON.parse(text) : {};
    for (const item of body.batch ?? (body.event ? [body] : []))
      events.push({
        event: item.event,
        distinct_id: item.properties?.distinct_id ?? item.distinct_id,
        properties: item.properties ?? {},
      });
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"status":1}' });
  });
  return {
    events,
    hosts,
    names: () => events.map((e) => e.event),
    named: (name: string) => events.filter((e) => e.event === name),
  };
}
const poll = { timeout: 15_000 };
const BANNER = "Anonimowe statystyki?";

test("analytics stay off until the visitor accepts, then send anonymous events", async ({
  page,
}) => {
  const sent = await capture(page);
  await page.goto("/#/oferty");
  const banner = page.getByRole("region", { name: BANNER });
  await expect(banner).toBeVisible();
  await page.waitForTimeout(500);
  expect(sent.events).toEqual([]);

  await banner.getByRole("button", { name: "Zgadzam się" }).click();
  await expect(banner).toBeHidden();
  await expect.poll(() => sent.names(), poll).toContain("$pageview");
  expect(sent.named("$pageview")[0].properties).toMatchObject({
    $process_person_profile: false,
    $host: "127.0.0.1:3108",
    $pathname: "/oferty",
    $current_url: "http://127.0.0.1:3108/#/oferty",
    app: "doroboty-ai",
  });
  expect(sent.hosts.every((host) => host === "eu.i.posthog.com")).toBe(true);
  // No cookies and no session recording, heatmaps or exception events.
  expect(await page.context().cookies()).toEqual([]);

  await page.goto("/#/oferty/definitely-missing?q=moje-nazwisko");
  await expect.poll(() => sent.named("$pageview").length, poll).toBeGreaterThan(1);
  await page.waitForTimeout(500);
  expect(JSON.stringify(sent.events)).not.toContain("moje-nazwisko");
  // Entry page fields agree with the sanitized entry URL on every page view.
  for (const view of sent.named("$pageview"))
    expect(view.properties.$session_entry_pathname).toBe("/oferty");
  expect(sent.events.some((e) => "$prev_pageview_pathname" in e.properties)).toBe(false);
  expect(sent.names().filter((name) => name.startsWith("$") && name !== "$pageview")).not.toEqual(
    expect.arrayContaining(["$exception", "$snapshot", "$rageclick"]),
  );
  await page.reload();
  await expect(banner).toBeHidden();
});

test("leaving a page and web vitals are reported, nothing is loaded from a CDN", async ({
  page,
}) => {
  const sent = await capture(page);
  await page.addInitScript(() => localStorage.setItem("doroboty.analytics-consent", "granted"));
  await page.goto("/#/oferty");
  await expect.poll(() => sent.named("$pageview").length, poll).toBeGreaterThan(0);
  // A route change inside the app reports the page that was left, with its sanitized URL.
  await page
    .getByRole("link", { name: /Metodologia/ })
    .first()
    .click();
  await expect.poll(() => sent.named("$pageleave").length, poll).toBeGreaterThan(0);
  expect(sent.named("$pageleave")[0].properties).toMatchObject({
    $pathname: "/oferty",
    $current_url: "http://127.0.0.1:3108/#/oferty",
  });
  // Closing the tab reports the page view and the web vitals buffered by the browser.
  await page.goto("about:blank");
  await expect.poll(() => sent.named("$web_vitals").length, poll).toBeGreaterThan(0);
  const vitals = sent.named("$web_vitals")[0].properties;
  expect(Object.keys(vitals).filter((k) => k.startsWith("$web_vitals_"))).not.toEqual([]);
  expect(Object.keys(vitals).filter((k) => /^\$web_vitals_.*_event$/.test(k))).toEqual([]);
  expect(sent.hosts.every((host) => host === "eu.i.posthog.com")).toBe(true);
});

test("clicks on public pages are captured automatically, without referrers or inputs", async ({
  page,
}) => {
  const sent = await capture(page);
  await page.addInitScript(() => localStorage.setItem("doroboty.analytics-consent", "granted"));
  await page.goto("/#/oferty");
  await page
    .getByRole("link", { name: /Metodologia/ })
    .first()
    .click();
  await expect.poll(() => sent.named("$autocapture").length, poll).toBeGreaterThan(0);
  const click = sent.named("$autocapture")[0];
  expect(click.properties).toMatchObject({
    $event_type: "click",
    $el_text: "Metodologia",
    $pathname: "/oferty",
    $current_url: "http://127.0.0.1:3108/#/oferty",
    app: "doroboty-ai",
  });
  expect(Object.keys(click.properties).filter((key) => /referr/i.test(key))).toEqual([]);

  // Typing in a field is never captured, only clicks on buttons and links.
  await page.goto("/#/oferty");
  await page.getByRole("textbox").first().fill("moje-nazwisko-w-wyszukiwarce");
  await page.getByRole("textbox").first().click();
  await page.waitForTimeout(1000);
  expect(JSON.stringify(sent.events)).not.toContain("moje-nazwisko");
});

test("clicks in the signed-in workspace and on the sign-in page are never captured", async ({
  page,
}) => {
  const sent = await capture(page);
  await page.addInitScript(() => localStorage.setItem("doroboty.analytics-consent", "granted"));
  await page.goto("/#/auth/sign-in");
  await page.getByRole("button", { name: "Wejdź jako Anna Kowalska", exact: true }).click();
  await page.goto("/#/app/profil");
  await page.getByRole("link", { name: "Zapisane oferty" }).click();
  await page.getByRole("link", { name: "Moje aplikacje" }).click();
  await expect.poll(() => sent.named("$pageview").length, poll).toBeGreaterThan(2);
  await page.waitForTimeout(1000);
  expect(sent.named("$autocapture")).toEqual([]);
  expect(JSON.stringify(sent.events)).not.toContain("Anna");
});

test("a refusal sends nothing and is remembered", async ({ page }) => {
  const sent = await capture(page);
  await page.goto("/#/oferty");
  await page
    .getByRole("region", { name: BANNER })
    .getByRole("button", { name: "Nie, dziękuję" })
    .click();
  await page.goto("/#/metodologia");
  await page.reload();
  await expect(page.getByRole("region", { name: BANNER })).toBeHidden();
  await page.waitForTimeout(1000);
  expect(sent.events).toEqual([]);
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((k) => /^_?_?ph/.test(k))),
  ).toEqual([]);
});

test("consent can be withdrawn on the privacy page and the SDK data is removed", async ({
  page,
}) => {
  const sent = await capture(page);
  await page.goto("/#/polityka-prywatnosci");
  await page.getByRole("button", { name: "Zgadzam się na statystyki" }).click();
  await expect.poll(() => sent.events.length, poll).toBeGreaterThan(0);
  const stored = () =>
    page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("ph_")));
  expect(await stored()).not.toEqual([]);
  await page.getByRole("button", { name: "Wycofaj zgodę" }).click();
  await expect.poll(stored).toEqual([]);
  // Events captured while consent was granted may still be in flight (the SDK batches for ~3 s).
  await page.waitForTimeout(4500);
  const before = sent.events.length;
  // The clicks on the consent buttons themselves are never recorded.
  expect(sent.named("$autocapture").map((e) => e.properties.$el_text)).not.toContain(
    "Wycofaj zgodę",
  );
  await page.goto("/#/metodologia");
  await page
    .getByRole("link", { name: /Oferty/ })
    .first()
    .click();
  await page.waitForTimeout(4500);
  expect(sent.events.length).toBe(before);
  expect(await stored()).toEqual([]);

  // Granting again resumes capture with a fresh identifier.
  await page.goto("/#/polityka-prywatnosci");
  await page.getByRole("button", { name: "Zgadzam się na statystyki" }).click();
  await expect.poll(() => sent.events.length, poll).toBeGreaterThan(before);
  expect(await stored()).not.toEqual([]);
});

test("Do Not Track disables analytics even after a stored consent", async ({ page }) => {
  const sent = await capture(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "doNotTrack", { value: "1" });
    localStorage.setItem("doroboty.analytics-consent", "granted");
  });
  await page.goto("/#/oferty");
  await expect(page.getByRole("region", { name: BANNER })).toBeHidden();
  await page.waitForTimeout(1000);
  expect(sent.events).toEqual([]);
});

test("the apply click and a render error are sent without message or saved content", async ({
  page,
}) => {
  const sent = await capture(page);
  await page.addInitScript(() => {
    localStorage.setItem("doroboty.analytics-consent", "granted");
    const proto = Intl.DateTimeFormat.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, "format")!.get!;
    Object.defineProperty(proto, "format", {
      configurable: true,
      get() {
        if (sessionStorage.getItem("break-render") === "1")
          throw new Error("Secret message with Anna Kowalska");
        return original.call(this);
      },
    });
  });
  await page.goto("/#/auth/sign-in");
  await page.getByRole("button", { name: "Wejdź jako Anna Kowalska", exact: true }).click();
  await page.goto("/#/oferty");
  await page.locator("a[href*='#/oferty/']").first().click();
  await page.getByRole("link", { name: "Aplikuj" }).click();
  await expect
    .poll(() => sent.named("offer_apply_clicked")[0]?.properties.slug, poll)
    .toMatch(/\S+/);
  // The click belongs to the offer page it was made on, not the form it opened.
  expect(sent.named("offer_apply_clicked")[0].properties.$pathname).toMatch(/^\/oferty\//);

  await page.evaluate(() => sessionStorage.setItem("break-render", "1"));
  await page.goto("/#/oferty");
  await expect(page.getByRole("heading", { name: "Coś poszło nie tak" })).toBeVisible();
  await expect.poll(() => sent.named("render_error").length, poll).toBe(1);
  expect(sent.named("render_error")[0].properties.error_type).toBe("Error");
  expect(JSON.stringify(sent.events)).not.toContain("Secret message");
  expect(JSON.stringify(sent.events)).not.toContain("Anna");
});

test("application_submitted is sent once, only after the application is saved", async ({
  page,
}) => {
  const sent = await capture(page);
  await page.addInitScript(() => {
    localStorage.setItem("doroboty.analytics-consent", "granted");
    // No speech recognition: the follow-up is marked unavailable and the application can be sent.
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  });
  await page.goto("/#/auth/sign-in");
  await page.getByRole("button", { name: "Wejdź jako Anna Kowalska", exact: true }).click();
  await page.goto("/#/aplikuj/ai-product-manager");
  const submits = () => sent.named("application_submitted");

  // An invalid attempt (empty fields) is not a success.
  await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
  await page.waitForTimeout(500);
  expect(submits()).toHaveLength(0);

  const values = {
    "Co zrobiłem/am sam/a":
      "Zaprojektowałam proces automatyzacji i sama przeprowadziłam badania z użytkownikami.",
    "Co robili inni": "Zespół inżynierów zbudował integrację, a klient dostarczył dane do testów.",
    "Co zmieniła moja część": "Nie mierzyliśmy, bo wdrożenie ruszyło dopiero w grudniu.",
  };
  for (const [label, value] of Object.entries(values))
    await page.getByRole("textbox", { name: label, exact: true }).fill(value);
  const follow = page.locator("#voice-followup");
  await follow.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await follow.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await expect(follow.getByRole("alert")).toContainText("Skontaktuj się z prowadzącym sesję");
  await page.getByRole("checkbox", { name: "Zatwierdzam treść i przesłanie aplikacji" }).check();
  expect(submits()).toHaveLength(0);

  await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
  await expect(page.getByText("Aplikacja została wysłana.", { exact: false })).toBeVisible();
  await expect.poll(() => submits().length, poll).toBe(1);
  expect(submits()[0].properties).toMatchObject({
    slug: "ai-product-manager",
    $host: "127.0.0.1:3108",
  });
  // Nothing typed in the form leaves the browser, and clicks on the form page carry no field content.
  expect(JSON.stringify(sent.events)).not.toContain("Zaprojektowałam");
  expect(JSON.stringify(sent.events)).not.toContain("Anna");
  await page.waitForTimeout(1000);
  expect(submits()).toHaveLength(1);
});
