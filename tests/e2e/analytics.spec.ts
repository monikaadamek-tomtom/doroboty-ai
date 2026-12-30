import { test, expect, type Page } from "@playwright/test";

type Captured = { event: string; distinct_id: string; properties: Record<string, unknown> };

// Intercepts the PostHog capture endpoint so no real request leaves the test.
async function capture(page: Page) {
  const events: Captured[] = [];
  const hosts: string[] = [];
  await page.route("https://eu.i.posthog.com/**", async (route) => {
    const request = route.request();
    hosts.push(new URL(request.url()).host);
    events.push(JSON.parse(request.postData() ?? "{}"));
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"status":1}' });
  });
  return { events, hosts };
}

test("analytics stay off until the visitor accepts, then send anonymous events", async ({
  page,
}) => {
  const sent = await capture(page);
  await page.goto("/#/oferty");
  const banner = page.getByRole("region", { name: "Anonimowe statystyki?" });
  await expect(banner).toBeVisible();
  await page.waitForTimeout(300);
  expect(sent.events).toEqual([]);

  await banner.getByRole("button", { name: "Zgadzam się" }).click();
  await expect(banner).toBeHidden();
  await expect.poll(() => sent.events.map((e) => e.event)).toContain("$pageview");
  const view = sent.events[0];
  expect(view.properties).toMatchObject({
    $process_person_profile: false,
    $host: "127.0.0.1:3108",
    $pathname: "/oferty",
    app: "doroboty-ai",
  });
  expect(sent.hosts.every((host) => host === "eu.i.posthog.com")).toBe(true);

  await page
    .getByRole("link", { name: /Oferty/ })
    .first()
    .click();
  await page.goto("/#/oferty/definitely-missing?q=moje-nazwisko");
  await expect.poll(() => sent.events.length).toBeGreaterThan(1);
  expect(JSON.stringify(sent.events)).not.toContain("moje-nazwisko");
  await page.reload();
  await expect(banner).toBeHidden();
});

test("a refusal sends nothing and is remembered", async ({ page }) => {
  const sent = await capture(page);
  await page.goto("/#/oferty");
  await page
    .getByRole("region", { name: "Anonimowe statystyki?" })
    .getByRole("button", { name: "Nie, dziękuję" })
    .click();
  await page.goto("/#/metodologia");
  await page.reload();
  await expect(page.getByRole("region", { name: "Anonimowe statystyki?" })).toBeHidden();
  await page.waitForTimeout(300);
  expect(sent.events).toEqual([]);
});

test("consent can be withdrawn on the privacy page and the id is removed", async ({ page }) => {
  const sent = await capture(page);
  await page.goto("/#/polityka-prywatnosci");
  await page.getByRole("button", { name: "Zgadzam się na statystyki" }).click();
  await expect.poll(() => sent.events.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => localStorage.getItem("doroboty.analytics-id"))).not.toBeNull();
  await page.getByRole("button", { name: "Wycofaj zgodę" }).click();
  expect(await page.evaluate(() => localStorage.getItem("doroboty.analytics-id"))).toBeNull();
  const before = sent.events.length;
  await page.goto("/#/metodologia");
  await page.waitForTimeout(300);
  expect(sent.events.length).toBe(before);
});

test("Do Not Track disables analytics even after a stored consent", async ({ page }) => {
  const sent = await capture(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "doNotTrack", { value: "1" });
    localStorage.setItem("doroboty.analytics-consent", "granted");
  });
  await page.goto("/#/oferty");
  await expect(page.getByRole("region", { name: "Anonimowe statystyki?" })).toBeHidden();
  await page.waitForTimeout(300);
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
    .poll(() => sent.events.find((e) => e.event === "offer_apply_clicked")?.properties.slug)
    .toMatch(/\S+/);

  await page.evaluate(() => sessionStorage.setItem("break-render", "1"));
  await page.goto("/#/oferty");
  await expect(page.getByRole("heading", { name: "Coś poszło nie tak" })).toBeVisible();
  const failure = sent.events.find((e) => e.event === "render_error");
  expect(failure?.properties.error_type).toBe("Error");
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
  const submits = () => sent.events.filter((e) => e.event === "application_submitted");

  // An invalid attempt (empty fields) is not a success.
  await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
  await page.waitForTimeout(300);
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
  await expect.poll(() => submits().length).toBe(1);
  expect(submits()[0].properties).toMatchObject({
    slug: "ai-product-manager",
    $host: "127.0.0.1:3108",
  });
  // Nothing typed in the form leaves the browser.
  expect(JSON.stringify(sent.events)).not.toContain("Zaprojektowałam");
  expect(JSON.stringify(sent.events)).not.toContain("Anna");
  await page.waitForTimeout(300);
  expect(submits()).toHaveLength(1);
});
