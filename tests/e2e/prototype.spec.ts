import { test, expect, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { initialState } from "../../src/features/prototype/model";
import { STORAGE_KEY } from "../../src/features/prototype/storage";
import { readFile } from "node:fs/promises";
async function choose(page: Page, name: string) {
  await page.goto("/#/auth/sign-in");
  await page.getByRole("button", { name: `Wejdź jako ${name}`, exact: true }).click();
}
const scope = {
  own: "Zaprojektowałam proces automatyzacji i sama przeprowadziłam badania z użytkownikami.",
  others: "Zespół inżynierów zbudował integrację, a klient dostarczył dane do testów.",
  impact: "Nie mierzyliśmy, bo wdrożenie ruszyło dopiero w grudniu.",
};
const scopeLabels = {
  own: "Co zrobiłem/am sam/a",
  others: "Co robili inni",
  impact: "Co zmieniła moja część",
};
async function fillScope(root: Page | Locator, values: Partial<typeof scope> = {}) {
  const merged = { ...scope, ...values };
  for (const field of ["own", "others", "impact"] as const)
    await root.getByRole("textbox", { name: scopeLabels[field], exact: true }).fill(merged[field]);
}
const consentName = "Zatwierdzam treść i przesłanie aplikacji";
// The browser's speech recognizer is replaced by a stub that returns the next queued text.
const SPEECH_ANSWER =
  "W marcu 2025 pracowałem z Anną z zespołu platformy i przekazałem jej konfigurację indeksu po trzech tygodniach testów w Elasticsearch";
test.beforeEach(async ({ page }) => {
  await page.addInitScript((fallback) => {
    const w = window as unknown as Record<string, unknown>;
    w.__speech = [];
    class FakeRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {}
      abort() {}
      stop() {
        const queue = w.__speech as string[];
        const text = queue.length ? queue.shift()! : fallback;
        setTimeout(
          () => {
            if (text)
              this.onresult?.({
                resultIndex: 0,
                results: [{ 0: { transcript: text }, isFinal: true, length: 1 }],
              });
            this.onend?.();
          },
          (w.__stopDelay as number | undefined) ?? 30,
        );
      }
    }
    w.SpeechRecognition = FakeRecognition;
  }, SPEECH_ANSWER);
});
async function queueSpeech(page: Page, answers: string[]) {
  await page.evaluate((list) => {
    (window as unknown as { __speech: string[] }).__speech.push(...list);
  }, answers);
}
async function recordAnswer(page: Page) {
  const section = page.locator("#voice-followup");
  await section.getByRole("button", { name: /^Nagraj odpowiedź/ }).click();
  await page.waitForTimeout(300);
  await section.getByRole("button", { name: "Zatrzymaj nagranie", exact: true }).click();
}
async function completeVoice(page: Page) {
  const section = page.locator("#voice-followup");
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  for (let i = 0; i < 8 && !(await section.locator(".voice-complete").isVisible()); i++) {
    await recordAnswer(page);
    await section.getByRole("button", { name: "Przyjmij tę odpowiedź", exact: true }).click();
    await expect(
      section
        .locator(".voice-complete")
        .or(section.getByRole("button", { name: "Nagraj odpowiedź (próba 1 z 3)" })),
    ).toBeVisible();
  }
  await expect(section.locator(".voice-complete")).toBeVisible();
}
async function application(page: Page) {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  await fillScope(page);
  await completeVoice(page);
  await page.getByRole("checkbox", { name: consentName }).check();
  await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
}

for (const [name, filename] of [
  ["Anna Kowalska", "anna-kowalska-cv-v1.pdf"],
  ["Marek Nowak", "marek-nowak-cv-v1.pdf"],
]) {
  test(`${name} has the same local PDF in profile, application and employer detail`, async ({
    page,
  }) => {
    const external: string[] = [];
    page.on("request", (request) => {
      if (!/^(http:\/\/127\.0\.0\.1:3106|blob:|data:)/.test(request.url()))
        external.push(request.url());
    });
    await choose(page, name);
    await page.goto("/#/app/profil");
    const downloadLink = page.getByRole("link", { name: "Pobierz CV (PDF)", exact: true });
    const href = await downloadLink.getAttribute("href");
    const response = await page.request.get(href!);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("application/pdf");
    const bytes = await response.body();
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const downloaded = page.waitForEvent("download");
    await downloadLink.focus();
    await page.keyboard.press("Enter");
    const download = await downloaded;
    expect(download.suggestedFilename()).toBe(filename);
    expect(await readFile((await download.path())!)).toEqual(bytes);
    await page.getByLabel("Imię i nazwisko").fill(`Zmieniony profil ${name}`);
    await page.getByRole("button", { name: "Zapisz profil", exact: true }).click();
    await page.reload();
    await expect(downloadLink).toHaveAttribute("href", href!);
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(downloadLink).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `artifacts/${filename}-mobile.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/#/aplikuj/ai-operations-specialist");
    await expect(downloadLink).toHaveAttribute("href", href!);
    await expect(page.getByRole("link", { name: "Otwórz CV (PDF)", exact: false })).toHaveAttribute(
      "target",
      "_blank",
    );
    await fillScope(page);
    await completeVoice(page);
    await page.getByRole("checkbox", { name: consentName }).check();
    await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
    await page.getByRole("link", { name: "AI Operations Specialist", exact: true }).click();
    await page.getByRole("tab", { name: "CV", exact: true }).click();
    await expect(downloadLink).toHaveAttribute("href", href!);
    const id = page.url().split("/").pop();
    await choose(page, "Karolina Wiśniewska");
    await page.goto(`/#/app/kandydaci/${id}`);
    await page.reload();
    await expect(downloadLink).toHaveCount(0);
    await page.getByRole("tab", { name: "CV", exact: true }).click();
    await expect(downloadLink).toHaveAttribute("href", href!);
    await page.screenshot({ path: `artifacts/${filename}-employer-desktop.png`, fullPage: true });
    expect(external).toEqual([]);
  });
}

test("published job → saved offer/draft → submitted application → employer decision survives reload", async ({
  page,
}) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on("request", (r) => {
    if (
      !r.url().startsWith("http://127.0.0.1:3106") &&
      !r.url().startsWith("data:") &&
      !r.url().startsWith("blob:")
    )
      external.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await choose(page, "Karolina Wiśniewska");
  await page.getByRole("link", { name: "Dodaj ofertę", exact: true }).click();
  await page.getByLabel("Nazwa stanowiska").fill("Product Designer do automatyzacji");
  await page
    .getByLabel("Brief — kogo szukasz i do jakiego zadania?")
    .fill("Szukamy osoby do badań z klientami, prototypowania i wdrażania automatyzacji obsługi.");
  await page.getByRole("button", { name: "Przygotuj opis z AI" }).click();
  await page.getByRole("button", { name: "Użyj propozycji" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Opublikuj ofertę" }).click();
  await expect(
    page.getByRole("link", { name: "Product Designer do automatyzacji", exact: true }),
  ).toBeVisible();
  await choose(page, "Anna Kowalska");
  await page.goto("/#/oferty");
  await page.getByLabel("Szukaj ofert", { exact: true }).fill("Product Designer do automatyzacji");
  await page.getByRole("button", { name: "Szukaj", exact: true }).click();
  await page.reload();
  await page.getByRole("link", { name: "Product Designer do automatyzacji", exact: true }).click();
  await page.getByRole("button", { name: "Zapisz ofertę", exact: true }).click();
  await page.getByRole("link", { name: "Aplikuj", exact: true }).click();
  const own = page.getByRole("textbox", { name: scopeLabels.own, exact: true });
  await expect(page.getByLabel("Twoje notatki do aplikacji (opcjonalnie)")).toHaveCount(0);
  await expect(page.getByLabel("Dlaczego pasujesz do tej roli?")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Przygotuj propozycję z AI" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Użyj propozycji" })).toHaveCount(0);
  await fillScope(page);
  await completeVoice(page);
  await page.getByRole("button", { name: "Zapisz szkic" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Szkic" })).toHaveText(
    "Szkic został zapisany.",
  );
  expect(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).drafts.at(-1), STORAGE_KEY),
  ).toMatchObject({ notes: "", generated: "", answer: "", scope: { ...scope, evidenceUrl: "" } });
  await page.reload();
  await expect(own).toHaveValue(scope.own);
  await page.getByRole("checkbox", { name: consentName }).check();
  await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
  await expect(page.getByText("Aplikacja została wysłana.", { exact: false })).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Product Designer do automatyzacji", exact: true }).click();
  const candidateUrl = page.url();
  await expect(page.getByText("Match Score: 84%", { exact: true })).toBeVisible();
  await choose(page, "Karolina Wiśniewska");
  await page.getByRole("link", { name: "Kandydaci", exact: true }).click();
  await page.getByRole("link", { name: "Anna Kowalska", exact: true }).click();
  await page
    .getByLabel("Notatka rekrutacyjna (widoczna pracodawcy)")
    .fill("Notatka pracodawcy — tylko panel firmy.");
  const scopePanel = page.getByRole("tabpanel", { name: "Zakres pracy", exact: true });
  await expect(page.getByRole("tab", { name: "Odpowiedź", exact: true })).toHaveCount(0);
  await expect(scopePanel).toContainText("Pytanie do kandydata");
  await expect(scopePanel).toContainText(scope.own);
  await expect(scopePanel).toContainText(scope.others);
  await expect(scopePanel).toContainText(scope.impact);
  await page.getByRole("button", { name: "W przeglądzie", exact: true }).click();
  for (const label of ["Zaproszenie na rozmowę", "Pierwsza rozmowa odbyta", "Kolejny etap"])
    await page.getByRole("button", { name: label, exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Zatrudnienie", exact: true })).toBeVisible();
  await choose(page, "Anna Kowalska");
  await page.goto(candidateUrl);
  await expect(page.locator(".record-stage")).toHaveText("Kolejny etap");
  await expect(
    page.getByText("Notatka pracodawcy — tylko panel firmy.", { exact: true }),
  ).toHaveCount(0);
  await page.screenshot({ path: "artifacts/candidate-desktop.png", fullPage: true });
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test("another company cannot see or change a candidate application", async ({ page }) => {
  await choose(page, "Tomasz Zieliński");
  await page.goto("/#/app/kandydaci");
  await expect(page.getByRole("link", { name: "Marek Nowak", exact: true })).toHaveCount(0);
  await page.goto("/#/app/kandydaci/application-example");
  await expect(page.getByRole("heading", { name: "Nie znaleziono strony" })).toBeVisible();
});
test("candidate withdrawal is confirmed and terminal", async ({ page }) => {
  await application(page);
  await page.getByRole("link", { name: "AI Product Manager", exact: true }).click();
  await page.getByRole("button", { name: "Wycofaj aplikację", exact: true }).click();
  await page.getByRole("button", { name: "Anuluj", exact: true }).click();
  await expect(page.getByRole("button", { name: "Wycofaj aplikację", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Wycofaj aplikację", exact: true }).click();
  await page.getByRole("button", { name: "Potwierdź wycofanie", exact: true }).click();
  await page.reload();
  await expect(page.locator(".record-stage")).toHaveText("Wycofana");
});
test("profile changes do not rewrite a submitted application snapshot", async ({ page }) => {
  await application(page);
  await page.goto("/#/app/profil");
  await page.getByLabel("Imię i nazwisko").fill("Nowa Anna");
  await page.getByRole("button", { name: "Zapisz profil", exact: true }).click();
  await page.goto("/#/app/aplikacje");
  await page.getByRole("link", { name: "AI Product Manager", exact: true }).click();
  await expect(page.locator("main")).toContainText("Anna Kowalska");
});
test("invalid import preserves state, valid import replaces state, reset asks for confirmation", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/app/settings");
  const before = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  await page.getByLabel("Importuj plik scenariusza").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":99}'),
  });
  await page.getByRole("button", { name: "Importuj", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Nieprawidłowy plik");
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(before);
  const imported = initialState();
  imported.activePersonId = "candidate-anna";
  imported.people[0].name = "Zaimportowana Anna";
  await page.getByLabel("Importuj plik scenariusza").setInputFiles({
    name: "scenario.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  await page.getByRole("button", { name: "Importuj", exact: true }).click();
  await expect(page.getByText("Zaimportowana Anna", { exact: true }).first()).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Eksportuj dane" }).click();
  expect((await download).suggestedFilename()).toBe("doroboty-scenariusz.json");
  await page.getByRole("button", { name: "Resetuj scenariusz", exact: true }).click();
  await page.getByRole("button", { name: "Anuluj", exact: true }).click();
  await expect(page.getByText("Zaimportowana Anna", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Resetuj scenariusz", exact: true }).click();
  await page.getByRole("button", { name: "Resetuj", exact: true }).click();
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).activePersonId,
      STORAGE_KEY,
    ),
  ).toBe(null);
});
test("unreadable save stays untouched while the user works in memory", async ({ page }) => {
  await page.goto("/");
  await page.evaluate((key) => localStorage.setItem(key, '{"version":999}'), STORAGE_KEY);
  await page.reload();
  await expect(page.getByRole("status")).toContainText("nie zostaną nadpisane");
  await choose(page, "Anna Kowalska");
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(
    '{"version":999}',
  );
  await page.goto("/#/app/settings");
  await expect(page.getByRole("button", { name: "Pobierz poprzedni zapis" })).toBeVisible();
});
test("storage denial keeps the app usable and offers export", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Storage.prototype, "setItem", {
      value() {
        throw new Error("Storage denied");
      },
    });
  });
  await choose(page, "Anna Kowalska");
  await expect(page.getByRole("status")).toContainText("Wyeksportuj");
  await page.goto("/#/app/profil");
  await expect(page.getByLabel("Imię i nazwisko")).toHaveValue("Anna Kowalska");
});
test("a render error shows a recovery screen in the shell and keeps the save", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // A safe, test-only fault: date formatting throws while the session flag is set.
  await page.addInitScript(() => {
    const proto = Intl.DateTimeFormat.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, "format")!.get!;
    Object.defineProperty(proto, "format", {
      configurable: true,
      get() {
        if (sessionStorage.getItem("break-render") === "1") throw new Error("Test render failure");
        return original.call(this);
      },
    });
  });
  await choose(page, "Anna Kowalska");
  const save = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  expect(save).not.toBeNull();
  await page.evaluate(() => sessionStorage.setItem("break-render", "1"));
  await page.goto("/#/oferty");
  const fallback = page.getByRole("alert").filter({ hasText: "Coś poszło nie tak" });
  await expect(
    fallback.getByRole("heading", { level: 1, name: "Coś poszło nie tak" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Metodologia" }).first()).toBeVisible();
  const download = page.waitForEvent("download");
  await fallback.getByRole("button", { name: "Pobierz kopię zapisu" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("doroboty-kopia-zapisu.json");
  expect(await readFile(await file.path(), "utf8")).toBe(save);
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(save);
  await fallback.getByRole("button", { name: "Skopiuj raport diagnostyczny" }).click();
  await expect(fallback.getByRole("status")).toHaveText("Raport skopiowany do schowka.");
  const report = await page.evaluate(() => navigator.clipboard.readText());
  expect(report).toContain("Raport diagnostyczny DoRoboty.ai");
  expect(report).toContain("Trasa: /oferty");
  expect(report).toContain("Błąd: Error");
  expect(report).toContain("Wersja zapisu: 1");
  expect(report).not.toContain("Test render failure");
  expect(report).not.toContain("Kowalska");
  await page.evaluate(() => sessionStorage.removeItem("break-render"));
  await page.getByRole("link", { name: "Metodologia" }).first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Nie każda praca z chatbotem jest pracą z AI." }),
  ).toBeVisible();
  await expect(page.getByText("Coś poszło nie tak")).toHaveCount(0);
});
async function openSecondTab(page: Page, context: import("@playwright/test").BrowserContext) {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/app/profil");
  const other = await context.newPage();
  await other.goto("/#/app/profil");
  await other.getByLabel("Imię i nazwisko").fill("Zmiana z drugiej karty");
  await other.getByRole("button", { name: "Zapisz profil", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "zapisano w innej karcie" }),
  ).toBeVisible();
  await page.getByLabel("Imię i nazwisko").fill("Zmiana z pierwszej karty");
  await page.getByRole("button", { name: "Zapisz profil", exact: true }).click();
  const saved = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  // The first tab did not overwrite the save from the second one.
  expect(saved).toContain("Zmiana z drugiej karty");
  expect(saved).not.toContain("Zmiana z pierwszej karty");
  return page.getByRole("status").filter({ hasText: "zapisano w innej karcie" });
}
test("a save from another tab is not overwritten; loading it resumes saving", async ({
  page,
  context,
}) => {
  const notice = await openSecondTab(page, context);
  await notice.getByRole("button", { name: "Wczytaj zmiany z innej karty" }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.getByLabel("Imię i nazwisko")).toHaveValue("Zmiana z drugiej karty");
  await page.getByLabel("Imię i nazwisko").fill("Po wczytaniu");
  await page.getByRole("button", { name: "Zapisz profil", exact: true }).click();
  expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toContain(
    "Po wczytaniu",
  );
});
test("keeping this tab overwrites the other tab's save on request", async ({ page, context }) => {
  const notice = await openSecondTab(page, context);
  await notice.getByRole("button", { name: "Zachowaj zmiany z tej karty" }).click();
  await expect(notice).toHaveCount(0);
  const saved = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
  expect(saved).toContain("Zmiana z pierwszej karty");
  expect(saved).not.toContain("Zmiana z drugiej karty");
});
test("map, hash deep links and unknown records work without external requests", async ({
  page,
}) => {
  const external: string[] = [];
  page.on("request", (r) => {
    if (r.url().startsWith("https://")) external.push(r.url());
  });
  await page.goto("/#/oferty?view=map");
  await page
    .getByRole("region", { name: "Mapa ofert w Polsce" })
    .getByRole("button")
    .first()
    .click();
  await page.getByRole("link", { name: "Zobacz rolę", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.screenshot({ path: "artifacts/job-desktop.png", fullPage: true });
  expect(external).toEqual([]);
  await page.goto("/#/oferty/missing");
  await expect(page.getByRole("heading", { name: "Nie znaleziono strony" })).toBeVisible();
});
test("mobile navigation, light-only appearance and keyboard person selection", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#/auth/sign-in");
  const anna = page.getByRole("button", { name: "Wejdź jako Anna Kowalska", exact: true });
  await anna.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Otwórz menu" }).click();
  await page.getByRole("link", { name: "Profil", exact: true }).click();
  await expect(page.getByLabel("Imię i nazwisko")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "artifacts/profile-mobile.png", fullPage: true });
  await page.getByRole("button", { name: "Otwórz menu" }).click();
  await page.getByRole("link", { name: "Ustawienia", exact: true }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Motyw" })).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(244, 244, 240)");
  await page.screenshot({ path: "artifacts/settings-mobile-light.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test("core screens have no serious accessibility violations", async ({ page }) => {
  await page.goto("/#/oferty");
  let results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations).toEqual([]);
  await choose(page, "Anna Kowalska");
  await page.goto("/#/app/profil");
  results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations).toEqual([]);
});

test("public home and filters reflow at 320px with no external requests", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Praca dla ludzi");
  await page.screenshot({ path: "artifacts/home-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/#/oferty");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "artifacts/jobs-mobile.png", fullPage: true });
});

test("application submission explains short answers and missing approval without losing input", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  const own = page.getByRole("textbox", { name: scopeLabels.own, exact: true });
  const impact = page.getByRole("textbox", { name: scopeLabels.impact, exact: true });
  const send = page.getByRole("button", { name: "Wyślij aplikację", exact: true });
  await expect(page.getByText("W tej roli chodzi o poprowadzenie produktu")).toBeVisible();
  await fillScope(page, { own: "krótka odpowiedź" });
  await page.getByRole("checkbox", { name: consentName }).check();
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expect(page.getByRole("alert")).toContainText("To pole jest za krótkie");
  await expect(own).toBeFocused();
  await expect(own).toHaveAttribute("aria-invalid", "true");
  await expect(impact).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("checkbox", { name: consentName })).toBeChecked();
  await expect(own).toHaveValue("krótka odpowiedź");
  await impact.fill("za krótko");
  await own.fill(scope.own);
  await send.click();
  await expect(impact).toBeFocused();
  // Editing a field withdraws approval, so the approval message is also shown.
  await expect(page.locator("#scope-impact-help")).toContainText("To pole jest za krótkie");
  const link = page.getByRole("textbox", {
    name: "Link lub próbka pracy (opcjonalnie)",
    exact: true,
  });
  await impact.fill(scope.impact);
  await link.fill("nie-adres");
  await send.click();
  await expect(link).toBeFocused();
  await expect(page.locator("#scope-evidence-help")).toHaveText(
    "Podaj adres zaczynający się od http:// lub https://.",
  );
  await link.fill("");
  await send.click();
  await expect(page.getByRole("alert").filter({ hasText: "Dokończ dopytanie głosowe" })).toHaveText(
    "Dokończ dopytanie głosowe przed wysłaniem aplikacji.",
  );
  await expect(page.locator("#voice-followup")).toBeFocused();
  await completeVoice(page);
  await send.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Zatwierdź treść aplikacji i jej przesłanie pracodawcy.",
  );
  await expect(page.getByRole("checkbox", { name: consentName })).toBeFocused();
  await page.getByRole("checkbox", { name: consentName }).check();
  await send.click();
  await expect(page.getByText("Aplikacja została wysłana.", { exact: false })).toBeVisible();
});

for (const width of [1440, 375]) {
  test(`legacy application draft stays compatible with the scope form and hides notes at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const legacy = initialState();
    legacy.activePersonId = "candidate-anna";
    const job = legacy.jobs.find((job) => job.slug === "ai-product-manager")!;
    const draft = {
      candidateId: "candidate-anna",
      jobId: job.id,
      notes: "Dawne notatki źródłowe kandydata",
      generated: "Dawna propozycja AI, która nie jest zatwierdzoną odpowiedzią",
      answer: "Zapisana wcześniej odpowiedź kandydata do dalszej edycji.",
    };
    legacy.drafts.push(draft);
    await choose(page, "Anna Kowalska");
    await page.goto("/#/app/settings");
    await page.getByLabel("Importuj plik scenariusza").setInputFiles({
      name: "legacy-draft.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(legacy)),
    });
    await page.getByRole("button", { name: "Importuj", exact: true }).click();
    await page.goto(`/#/aplikuj/${job.slug}`);
    await page.reload();
    const form = page.locator("main form");
    const own = page.getByRole("textbox", { name: scopeLabels.own, exact: true });
    const legacyDraft = form.locator("details.application-legacy");
    await expect(legacyDraft).toContainText(draft.answer);
    await expect(page.getByLabel("Dlaczego pasujesz do tej roli?")).toHaveCount(0);
    await expect(own).toHaveValue("");
    await expect(form.getByRole("textbox")).toHaveCount(4);
    await expect(page.getByLabel("Twoje notatki do aplikacji (opcjonalnie)")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Przygotuj propozycję z AI" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Użyj propozycji" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Propozycja odpowiedzi" })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText(draft.notes);
    await expect(page.locator("main")).not.toContainText(draft.generated);
    const cvSection = form.getByRole("region", { name: "Twoje CV", exact: true });
    await expect(cvSection).toBeVisible();
    await expect(own).toBeVisible();
    expect(
      await cvSection.evaluate((element) =>
        Boolean(
          element.compareDocumentPosition(document.querySelector("textarea")!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ),
    ).toBe(true);
    await fillScope(page);
    const checkbox = page.getByRole("checkbox", { name: consentName });
    await checkbox.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Wyślij aplikację", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Zapisz szkic", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status").filter({ hasText: "Szkic" })).toHaveText(
      "Szkic został zapisany.",
    );
    expect(
      await page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)!).drafts.at(-1),
        STORAGE_KEY,
      ),
    ).toEqual({ ...draft, scope: { ...scope, evidenceUrl: "" } });
    await page.reload();
    await expect(own).toHaveValue(scope.own);
    await expect(legacyDraft).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: `artifacts/application-scope-${width}.png`,
      fullPage: true,
    });
    await completeVoice(page);
    await checkbox.focus();
    await page.keyboard.press("Space");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page.getByText("Aplikacja została wysłana.", { exact: false })).toBeVisible();
    expect(
      await page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)!).applications.at(-1),
        STORAGE_KEY,
      ),
    ).toMatchObject({
      sourceNotes: draft.notes,
      generatedAnswer: draft.generated,
      // The legacy answer is preserved on the application but not rendered next to the scope.
      answer: draft.answer,
      scope,
    });
    await page.reload();
    await page.getByRole("link", { name: job.title, exact: true }).click();
    await expect(page.locator("main")).toContainText(scope.own);
    await expect(page.locator("main")).not.toContainText(draft.answer);
    await expect(page.locator("main")).not.toContainText(draft.notes);
    await expect(page.locator("main")).not.toContainText(draft.generated);
  });
}

test("style assistant shows each change, keeps the candidate in control and the recruiter reads the three fields", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  const form = page.getByRole("form", { name: "Twoja aplikacja", exact: true });
  const own = form.getByRole("textbox", { name: scopeLabels.own, exact: true });
  const messy = {
    own: "zaprojektowałam proces  automatyzacji , przeprowadziłam badania z użytkownikami",
    others: "zespół zbudował integrację. klient dostarczył dane do testów",
    impact: "nie mierzyliśmy, bo wdrożenie ruszyło dopiero w grudniu",
  };
  await fillScope(form, messy);
  const propose = form.getByRole("button", { name: "Popraw styl i porządek", exact: true });
  await propose.click();
  const changes = form.getByRole("list", { name: "Proponowane zmiany" }).getByRole("listitem");
  expect(await changes.count()).toBeGreaterThan(2);
  // Nothing is applied until the candidate decides.
  await expect(own).toHaveValue(messy.own);
  await expect(form.getByRole("heading", { name: "Tak zobaczy to firma" })).toBeVisible();
  await expect(form.locator(".scope-preview")).toContainText(messy.others);
  const accept = form.getByRole("button", {
    name: /^Akceptuj zmianę w polu Co zrobiłem\/am sam\/a/,
  });
  await accept.first().focus();
  await page.keyboard.press("Enter");
  await expect(accept.first()).toHaveAttribute("aria-pressed", "true");
  await expect(accept.first()).toBeFocused();
  const rejectOthers = form.getByRole("button", { name: /^Odrzuć zmianę w polu Co robili inni/ });
  for (let i = 0; i < (await rejectOthers.count()); i++) await rejectOthers.nth(i).click();
  await form.getByRole("button", { name: /^Zastosuj zaakceptowane/ }).click();
  await expect(propose).toBeFocused();
  await expect(own).not.toHaveValue(messy.own);
  await expect(form.getByRole("textbox", { name: scopeLabels.others, exact: true })).toHaveValue(
    messy.others,
  );
  await expect(form.getByRole("checkbox", { name: consentName })).not.toBeChecked();
  // A proposal expires when the text changes afterwards.
  await propose.click();
  await own.fill("Zmieniony tekst własnej pracy w projekcie automatyzacji.");
  await expect(form.getByRole("status").filter({ hasText: "wygasła" })).toBeVisible();
  await expect(form.getByRole("list", { name: "Proponowane zmiany" })).toHaveCount(0);
  const accessibility = await new AxeBuilder({ page }).include(".application-page").analyze();
  expect(accessibility.violations).toEqual([]);
  await fillScope(form);
  await completeVoice(page);
  await form.getByRole("checkbox", { name: consentName }).check();
  await form.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
  await expect(page.getByText("Aplikacja została wysłana.", { exact: false })).toBeVisible();
  await choose(page, "Karolina Wiśniewska");
  await page.goto("/#/app/kandydaci");
  await page.getByRole("link", { name: "Anna Kowalska", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Zakres pracy", exact: true });
  await expect(page.getByRole("tab", { name: "Odpowiedź", exact: true })).toHaveCount(0);
  await expect(panel.getByRole("term")).toHaveText([
    scopeLabels.own,
    scopeLabels.others,
    scopeLabels.impact,
    "Link lub próbka",
  ]);
  await expect(panel).toContainText("W tej roli chodzi o poprowadzenie produktu");
  await expect(panel).toContainText(scope.own);
  await expect(panel).toContainText("Nie podano");
});

test("legacy dark preference keeps scenario data and renders the light interface", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const legacy = { ...initialState(), activePersonId: "candidate-anna", theme: "dark" };
  legacy.people[0].bio = "Zachowaj mój profil";
  await page.goto("/");
  await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), {
    key: STORAGE_KEY,
    raw: JSON.stringify(legacy),
  });
  await page.reload();
  await page.goto("/#/app/profil");
  await expect(page.getByRole("textbox", { name: "O mnie", exact: true })).toHaveValue(
    "Zachowaj mój profil",
  );
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(244, 244, 240)");
  await page.getByRole("button", { name: "Zapisz profil", exact: true }).click();
  expect(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).theme, STORAGE_KEY),
  ).toBeUndefined();
});

test("Poster People offer keeps desktop conditions/actions and places them before mobile reading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await choose(page, "Anna Kowalska");
  await page.goto("/#/oferty/ai-product-manager");
  const article = page.locator(".pp-offer-page");
  const hero = article.locator("header");
  await expect(hero).toContainText(
    "Poprowadź produkt od problemu operacyjnego do mierzalnego wdrożenia AI.",
  );
  await expect(hero.getByText("Senior", { exact: true })).toBeVisible();
  const facts = article.getByRole("complementary");
  await expect(facts.getByRole("heading", { name: "Konkrety", exact: true })).toHaveCount(1);
  await expect(facts).toContainText("Wynagrodzenie");
  const description = article.locator("[data-job-description]");
  const heroBox = await hero.boundingBox();
  const descriptionBox = await description.boundingBox();
  const factsBox = await facts.boundingBox();
  expect(heroBox!.width).toBeLessThanOrEqual(1024);
  expect(factsBox!.x).toBeGreaterThan(descriptionBox!.x + descriptionBox!.width);
  const apply = article.getByRole("link", { name: "Aplikuj", exact: true });
  const applyBox = await apply.boundingBox();
  expect(applyBox!.x).toBeGreaterThan(descriptionBox!.x + descriptionBox!.width);
  await page.screenshot({ path: "artifacts/original-job-layout-desktop.png", fullPage: true });
  const nav = page.getByRole("navigation", { name: "Główna nawigacja" });
  await expect(nav.getByRole("link", { name: "Aplikacje", exact: true })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Profil", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await facts.boundingBox())!.y).toBeLessThan((await description.boundingBox())!.y);
  await page.screenshot({ path: "artifacts/original-job-layout-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await nav.getByRole("link", { name: "Dla firm", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Karolina Wiśniewska", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Anna Kowalska", exact: true })).toHaveCount(0);
});

test("restored company and public navigation keep their structure across screen sizes", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/firmy/brightlabs");
  await expect(page.getByRole("heading", { name: "BrightLabs", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Otwarte role", exact: true })).toBeVisible();
  await expect(page.locator("main")).toContainText("51–200 osób");
  await expect(page.getByRole("link", { name: "Strona firmy", exact: false })).toHaveAttribute(
    "href",
    "https://example.com/brightlabs",
  );
  await page.screenshot({ path: "artifacts/original-company-layout-desktop.png", fullPage: true });
  for (const width of [320, 640, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    const nav = await page.getByRole("navigation", { name: "Główna nawigacja" }).boundingBox();
    expect(nav!.x + nav!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.goto("/#/oferty");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Dobra robota.");
  await expect(page.getByRole("textbox", { name: "Szukaj ofert", exact: true })).toBeVisible();
  await expect(page.locator("[data-job-page-summary]")).toHaveText("Oferty 1–6 z 6");
  await page.screenshot({ path: "artifacts/original-list-layout-desktop.png", fullPage: true });
});

test("mobile search stays visible and filter dialog restores focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/oferty");
  const input = page.getByRole("textbox", { name: "Szukaj ofert", exact: true });
  await expect(input).toBeVisible();
  await input.fill("Product");
  await page.getByRole("button", { name: "Szukaj", exact: true }).click();
  await expect(page).toHaveURL(/query=Product/);
  const trigger = page.getByRole("button", { name: "Filtry", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Filtry", exact: true });
  await dialog.getByRole("checkbox", { name: "Zdalnie", exact: true }).click();
  await expect(dialog.getByRole("checkbox", { name: "Zdalnie", exact: true })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/remote=remote/);
  await trigger.click();
  await dialog.getByRole("button", { name: /Pokaż \d+ ofert/ }).click();
  await expect(trigger).toBeFocused();
  await page.getByRole("button", { name: "Wyczyść", exact: true }).click();
  await expect(input).toHaveValue("");
  await expect(page).toHaveURL(/#\/oferty$/);
  await page.goBack();
  await expect(input).toHaveValue("Product");
});

test("desktop reset synchronizes search, category and facets with the URL", async ({ page }) => {
  await page.goto("/#/oferty");
  const input = page.getByRole("textbox", { name: "Szukaj ofert", exact: true });
  await input.fill("Product");
  await page.getByRole("button", { name: "Szukaj", exact: true }).click();
  await page.getByRole("checkbox", { name: "Zdalnie", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Zdalnie", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Wyczyść", exact: true }).first().click();
  await expect(input).toHaveValue("");
  await expect(page.getByRole("checkbox", { name: "Zdalnie", exact: true })).not.toBeChecked();
  await expect(page.getByRole("button", { name: /Wszystkie oferty/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("canonical marketplace typography and search geometry match Poster People breakpoints", async ({
  page,
}) => {
  for (const [width, title, card] of [
    [1280, "72px", "28px"],
    [1100, "58px", "26px"],
    [850, "52px", "28px"],
    [390, "43px", "26px"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/oferty");
    await expect(page.locator(".pp-intro-copy h1")).toHaveCSS("font-size", title);
    await expect(page.locator(".pp-job-title").first()).toHaveCSS("font-size", card);
    await expect(page.getByRole("textbox", { name: "Szukaj ofert", exact: true })).toBeVisible();
    if (width === 1280) {
      expect((await page.locator(".pp-search-form").boundingBox())!.width).toBe(1200);
      await expect(page.locator(".pp-salary-tag").first()).toHaveCSS("font-size", "15px");
    }
  }
  for (const [width, title, salary] of [
    [1280, "64px", "24px"],
    [850, "46px", "20px"],
    [390, "47px", "25px"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/oferty/ai-product-manager");
    await expect(page.locator(".pp-offer-hero h1")).toHaveCSS("font-size", title);
    await expect(page.locator(".pp-offer-pay .pp-salary-tag")).toHaveCSS("font-size", salary);
  }
});

test("offer section links survive copied URLs and restore section focus through history", async ({
  page,
  context,
}) => {
  await page.goto("/#/oferty/ai-product-manager");
  const employer = page.getByRole("link", { name: "O firmie", exact: true });
  const destination = await employer.evaluate((link) => (link as HTMLAnchorElement).href);
  expect(destination).toContain("#/oferty/ai-product-manager#employer");
  await employer.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#employer")).toBeFocused();
  await expect(page).toHaveURL(/#\/oferty\/ai-product-manager#employer$/);
  const copied = await context.newPage();
  await copied.goto(destination);
  await expect(copied.locator(".pp-offer-hero h1")).toHaveText("AI Product Manager");
  await expect(copied.locator("#employer")).toBeFocused();
  expect((await copied.locator("#employer").boundingBox())!.y).toBeLessThan(50);
  await copied.close();
  await page.getByRole("link", { name: "O roli", exact: true }).click();
  await expect(page.locator("#role")).toBeFocused();
  await page.goBack();
  await expect(page.locator("#employer")).toBeFocused();
  await page.goForward();
  await expect(page.locator("#role")).toBeFocused();
});

for (const width of [1280, 390])
  test(`keyboard chip removal keeps a logical focus successor at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/oferty?query=Product&remote=remote");
    const remote = page.getByRole("button", { name: "Usuń filtr: remote", exact: true });
    await remote.focus();
    await page.keyboard.press("Enter");
    const query = page.getByRole("button", { name: "Usuń filtr: Product", exact: true });
    await expect(query).toBeFocused();
    await expect(page).not.toHaveURL(/remote=/);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Oferty pracy", exact: true })).toBeFocused();
    await expect(page.getByRole("textbox", { name: "Szukaj ofert", exact: true })).toHaveValue("");
  });

test("homepage surfaces and marketplace action type roles match the shared reference", async ({
  page,
}) => {
  await page.goto("/#/");
  const cards = page.locator("main article.prototype-panel");
  await expect(cards).toHaveCount(3);
  for (const card of await cards.all()) {
    await expect(card).toHaveCSS("border-radius", "24px");
    await expect(card).toHaveCSS("box-shadow", /rgb\(24, 24, 24\).*1px inset/);
  }
  for (const [width, searchSize, offerSize, payLine] of [
    [1280, "14px", "14px", "34.8px"],
    [1100, "14px", "13px", "31.9px"],
    [850, "12px", "12px", "29px"],
    [700, "12px", "14px", "36.25px"],
    [600, "12px", "14px", "33.75px"],
    [390, "12px", "14px", "33.75px"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#/oferty");
    const search = page.getByRole("button", { name: "Szukaj", exact: true });
    await expect(search).toHaveCSS("font-size", searchSize);
    await expect(search).toHaveCSS("font-weight", "600");
    await expect(search).toHaveCSS("letter-spacing", "normal");
    await expect(search).toHaveCSS("line-height", `${parseInt(searchSize) * 1.5}px`);
    await expect(search).toHaveCSS("border-top-width", "1px");
    await expect(search).toHaveCSS("box-shadow", "none");
    await page.goto("/#/oferty/ai-product-manager");
    const action = page.locator(".pp-offer-actions a").first();
    await expect(action).toHaveCSS("font-size", offerSize);
    await expect(action).toHaveCSS("font-weight", "600");
    await expect(action).toHaveCSS("line-height", `${parseInt(offerSize) * 1.5}px`);
    await expect(page.locator(".pp-offer-pay .pp-salary-tag")).toHaveCSS("line-height", payLine);
  }
});

test("process sheet keeps notes across keyboard tabs and saves stage history with focus", async ({
  page,
}) => {
  await choose(page, "Karolina Wiśniewska");
  await page.goto("/#/app/kandydaci/application-example");
  const note = page.getByLabel("Notatka rekrutacyjna (widoczna pracodawcy)");
  await expect(
    page.locator(".record-meta").getByText("Match Score: 72%", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Wynik przykładowy", { exact: true })).toHaveCount(0);
  await expect(page.locator("iframe[title='Podgląd CV (PDF)']")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pobierz CV (PDF)", exact: true })).toHaveCount(0);
  const text = "Dopytać o decyzje dotyczące automatyzacji obsługi.";
  await note.fill(text);
  const answer = page.getByRole("tab", { name: "Zakres pracy", exact: true });
  const cv = page.getByRole("tab", { name: "CV", exact: true });
  await answer.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Dopytanie głosowe", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(cv).toBeFocused();
  await expect(cv).toHaveAttribute("aria-selected", "true");
  const preview = page.locator("iframe[title='Podgląd CV (PDF)']");
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute("src", /^\.?\/cv\/marek-nowak-cv-v1\.pdf#view=FitH$/);
  await page.setViewportSize({ width: 390, height: 900 });
  expect(
    await preview.evaluate((element) => element.getBoundingClientRect().right <= innerWidth),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await expect(note).toHaveValue(text);
  await expect(page.getByRole("link", { name: "Pobierz CV (PDF)", exact: true })).toHaveAttribute(
    "href",
    /^\.?\/cv\/marek-nowak-cv-v1\.pdf$/,
  );
  await page.keyboard.press("Home");
  await expect(answer).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "Zakres pracy", exact: true })).toContainText(
    "Odpowiedź z dawnego formularza",
  );
  await expect(note).toHaveValue(text);
  await expect(preview).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pobierz CV (PDF)", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "W przeglądzie", exact: true }).click();
  await expect(page.locator(".record-stage")).toBeFocused();
  await expect(note).toHaveValue("");
  await expect(page.locator(".process-timeline")).toContainText(text);
  await page.reload();
  await expect(page.locator(".process-timeline")).toContainText(text);
  await note.fill("Zakończenie przykładowego procesu.");
  await page.getByRole("button", { name: "Proces zakończony", exact: true }).click();
  await expect(page.locator(".record-stage")).toBeFocused();
  await expect(note).toHaveCount(0);
  await expect(page.locator(".record-actions")).toHaveCount(0);
  await expect(page.locator(".process-timeline li")).toHaveCount(3);
  const accessibility = await new AxeBuilder({ page }).include(".recruiting-record").analyze();
  expect(accessibility.violations).toEqual([]);
  await choose(page, "Marek Nowak");
  await page.goto("/#/app/aplikacje/application-example");
  await expect(page.getByText(text, { exact: true })).toHaveCount(0);
});

test("process sheet renders custom snapshots and long content on narrow screens", async ({
  page,
}) => {
  const state = initialState();
  state.activePersonId = "employer-brightlabs";
  const record = state.applications[0];
  record.candidateName = "Marek Nowak z bardzo długim przykładowym nazwiskiem";
  record.jobTitle =
    "Lider rozwoju produktów i automatyzacji procesów z wykorzystaniem sztucznej inteligencji";
  record.cv = "Zapisane niestandardowe CV z importu.\n" + "DoświadczenieBezSpacji".repeat(50);
  record.answer =
    "Długa polska odpowiedź z wieloma przykładami. ".repeat(60) + "DługiWyraz".repeat(60);
  await page.goto("/");
  await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), {
    key: STORAGE_KEY,
    raw: JSON.stringify(state),
  });
  await page.reload();
  await choose(page, "Karolina Wiśniewska");
  await page.goto("/#/app/kandydaci/application-example");
  await expect(page.getByText("Zapisana treść CV", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pobierz CV (PDF)", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "CV", exact: true }).click();
  await expect(page.getByText("Zapisana treść CV", { exact: true })).toBeVisible();
  await expect(page.locator("iframe[title='Podgląd CV (PDF)']")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pobierz CV (PDF)", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tabpanel", { name: "CV", exact: true })).toContainText(record.cv);
  for (const width of [1280, 951, 950, 768, 767, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => {
        const elements = [...document.querySelectorAll(".recruiting-record, .recruiting-record *")];
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          elements.every((element) => {
            const rect = element.getBoundingClientRect();
            return !rect.width || (rect.left >= -1 && rect.right <= innerWidth + 1);
          })
        );
      }),
    ).toBe(true);
  }
  await page.getByRole("tab", { name: "Zakres pracy", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "Zakres pracy", exact: true })).toContainText(
    record.answer,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

for (const width of [1280, 390]) {
  test(`application keeps editable draft while reading offer context at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await choose(page, "Anna Kowalska");
    await page.goto("/#/oferty/ai-product-manager");
    const gap = await page.locator(".pp-offer-actions").evaluate((element) => {
      const [apply, save] = element.querySelectorAll("a, button");
      return save.getBoundingClientRect().top - apply.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(10);
    await page.getByRole("link", { name: "Aplikuj", exact: true }).click();
    const offer = page.getByRole("complementary", { name: "AI Product Manager", exact: true });
    await expect(offer).toContainText("BrightLabs");
    await expect(offer).toContainText("Hybrydowo");
    const form = page.getByRole("form", { name: "Twoja aplikacja", exact: true });
    const answer = form.getByRole("textbox", { name: scopeLabels.own, exact: true });
    const text = "Prowadziłam badania i wdrożenie automatyzacji obsługi zgłoszeń w produkcie B2B.";
    await fillScope(form, { own: text });
    await form.getByRole("checkbox", { name: consentName }).check();
    const description = offer.locator("summary");
    await description.focus();
    await page.keyboard.press("Enter");
    await expect(offer.locator("[data-job-description]")).toBeVisible();
    await expect(answer).toHaveValue(text);
    await expect(form.getByRole("checkbox", { name: consentName })).toBeChecked();
    await page.keyboard.press("Enter");
    await expect(offer.locator("[data-job-description]")).toBeHidden();
    await expect(form.getByRole("region", { name: "Twoje CV", exact: true })).toContainText(
      "CV z Twojego profilu",
    );
    await expect(form.getByRole("link", { name: "Pobierz CV (PDF)", exact: true })).toHaveAttribute(
      "href",
      /^\.?\/cv\/anna-kowalska-cv-v1\.pdf$/,
    );
    await form.getByRole("button", { name: "Zapisz szkic", exact: true }).click();
    await page.reload();
    await expect(answer).toHaveValue(text);
    await expect(form.getByRole("checkbox", { name: consentName })).not.toBeChecked();
    const accessibility = await new AxeBuilder({ page }).include(".application-page").analyze();
    expect(accessibility.violations).toEqual([]);
  });
}

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`submission celebrates only once after success with motion ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await choose(page, "Anna Kowalska");
    await page.goto("/#/aplikuj/ai-product-manager");
    const answer = page.getByRole("textbox", { name: scopeLabels.own, exact: true });
    await answer.fill("krótko");
    await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "To pole jest za krótkie" }).first(),
    ).toContainText("To pole jest za krótkie");
    await expect(page.locator(".confetti-burst")).toHaveCount(0);
    await fillScope(page);
    await completeVoice(page);
    await page.getByRole("button", { name: "Zapisz szkic", exact: true }).click();
    await expect(page.locator(".confetti-burst")).toHaveCount(0);
    await page.getByRole("checkbox", { name: consentName }).check();
    await page.clock.install({ time: new Date("2026-11-03T10:00:00Z") });
    await page.clock.pauseAt(new Date("2026-11-03T10:00:01Z"));
    await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
    await expect(page.getByRole("button", { name: "Wysłano!", exact: true })).toBeDisabled();
    await expect(answer).toBeDisabled();
    if (reducedMotion === "no-preference") {
      await expect(page.locator(".confetti-burst")).toHaveAttribute("aria-hidden", "true");
      expect(
        await page
          .locator(".confetti-burst")
          .evaluate((element) => getComputedStyle(element).pointerEvents),
      ).toBe("none");
      await expect(page.locator(".confetti-burst span")).toHaveCount(30);
    } else {
      await expect(page.locator(".confetti-burst")).toHaveCount(0);
    }
    await page.locator("form").dispatchEvent("submit");
    expect(
      await page.evaluate(
        (key) =>
          JSON.parse(localStorage.getItem(key)!).applications.filter(
            (item: { candidateId: string }) => item.candidateId === "candidate-anna",
          ).length,
        STORAGE_KEY,
      ),
    ).toBe(1);
    await page.clock.fastForward(reducedMotion === "reduce" ? 1 : 1000);
    await expect(page).toHaveURL(/#\/app\/aplikacje\?wyslano=1$/);
    await expect(page.locator(".confetti-burst")).toHaveCount(0);
    await page.reload();
    await expect(page.locator(".confetti-burst")).toHaveCount(0);
    await page.goto("/#/aplikuj/ai-product-manager");
    await expect(
      page.getByText("Aplikacja na tę ofertę została już wysłana.", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".confetti-burst")).toHaveCount(0);
  });
}

test("candidate record shares snapshot tabs while excluding employer notes and managing withdrawal focus", async ({
  page,
}) => {
  const state = initialState();
  state.activePersonId = "candidate-marek";
  const record = state.applications[0];
  record.stage = "reviewed";
  record.events.push({
    stage: "reviewed",
    at: "2026-11-02T10:00:00.000Z",
    note: "Notatka wyłącznie dla pracodawcy.",
  });
  record.sourceNotes = "Dawna prywatna notatka źródłowa.";
  record.generatedAnswer = "Dawna propozycja, która nie jest zatwierdzoną odpowiedzią.";
  await page.goto("/");
  await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), {
    key: STORAGE_KEY,
    raw: JSON.stringify(state),
  });
  await page.goto("/#/app/aplikacje/application-example");
  await page.reload();
  await expect(
    page.getByRole("heading", { level: 1, name: record.jobTitle, exact: true }),
  ).toBeVisible();
  await expect(page.locator(".record-meta")).toContainText("Match Score: 72%");
  await expect(page.locator("main")).not.toContainText(record.events[1].note);
  await expect(page.locator("main")).not.toContainText(record.sourceNotes);
  await expect(page.locator("main")).not.toContainText(record.generatedAnswer);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pobierz CV (PDF)", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Zakres pracy", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Dopytanie głosowe", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "CV", exact: true })).toBeFocused();
  await expect(page.locator("iframe[title='Podgląd CV (PDF)']")).toHaveAttribute(
    "src",
    /^\.?\/cv\/marek-nowak-cv-v1\.pdf#view=FitH$/,
  );
  await expect(page.locator("main")).not.toContainText(record.events[1].note);
  await page.keyboard.press("Home");
  await expect(page.getByRole("tabpanel", { name: "Zakres pracy", exact: true })).toContainText(
    record.answer,
  );
  const trigger = page.getByRole("button", { name: "Wycofaj aplikację", exact: true });
  const confirm = page.getByRole("button", { name: "Potwierdź wycofanie", exact: true });
  await trigger.click();
  await expect(confirm).toBeFocused();
  await page.getByRole("button", { name: "Anuluj", exact: true }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await confirm.click();
  await expect(page.locator(".record-stage")).toHaveText("Wycofana");
  await expect(page.locator(".record-stage")).toBeFocused();
  await expect(trigger).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveText("Aplikacja została wycofana.");
  const accessibility = await new AxeBuilder({ page }).include(".recruiting-record").analyze();
  expect(accessibility.violations).toEqual([]);
  await page.reload();
  await expect(page.locator(".record-stage")).toHaveText("Wycofana");
  await expect(trigger).toHaveCount(0);
  await choose(page, "Anna Kowalska");
  await page.goto("/#/app/aplikacje/application-example");
  await expect(
    page.getByRole("heading", { name: "Nie znaleziono strony", exact: true }),
  ).toBeVisible();
});

test("candidate snapshot supports custom CV and long content at desktop and mobile widths", async ({
  page,
}) => {
  const state = initialState();
  state.activePersonId = "candidate-marek";
  const record = state.applications[0];
  record.jobTitle =
    "Starszy lider rozwoju produktów i automatyzacji z wykorzystaniem sztucznej inteligencji";
  record.cv = "Niestandardowa zapisana treść CV.\n" + "DoświadczenieBezSpacji".repeat(70);
  record.answer = "Opis realizowanych projektów i podejmowanych decyzji. ".repeat(40);
  await page.goto("/");
  await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), {
    key: STORAGE_KEY,
    raw: JSON.stringify(state),
  });
  await page.goto("/#/app/aplikacje/application-example");
  await page.reload();
  await page.getByRole("tab", { name: "CV", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "CV", exact: true })).toContainText(record.cv);
  await expect(page.locator("iframe[title='Podgląd CV (PDF)']")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pobierz CV (PDF)", exact: true })).toHaveCount(0);
  for (const width of [1280, 1100, 951, 950, 600, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }
  await page.getByRole("tab", { name: "Zakres pracy", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "Zakres pracy", exact: true })).toContainText(
    record.answer,
  );
});

async function storedRecordings(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("doroboty.voice.v1");
        open.onerror = () => resolve(-1);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains("recordings")) return resolve(0);
          const count = db.transaction("recordings").objectStore("recordings").count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );
}

test("voice follow-up: questions from the candidate's words, three attempts, corrections, follow-up and recruiter playback", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  const section = page.locator("#voice-followup");
  const send = page.getByRole("button", { name: "Wyślij aplikację", exact: true });
  await fillScope(page);
  // The recording information is shown first and recording is blocked until it is acknowledged.
  await expect(section).toContainText("Rekruter i hiring manager mogą odsłuchać");
  await expect(section).toContainText("usuwane po zamknięciu rekrutacji");
  await expect(section.getByRole("button", { name: "Zacznij dopytanie" })).toBeDisabled();
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  // Pending questions use the candidate's own sentence and nothing else is free text.
  await expect(section.locator(".voice-card-question")).toContainText("Zaprojektowałam");
  await expect(section.getByRole("textbox")).toHaveCount(0);
  await expect(section.getByText("Pytanie 1 z 2")).toBeVisible();
  // Silence does not use up an attempt.
  await queueSpeech(page, [""]);
  await recordAnswer(page);
  await expect(section).toContainText("Ta próba nie została zużyta");
  await expect(
    section.getByRole("button", { name: "Nagraj odpowiedź (próba 1 z 3)", exact: true }),
  ).toBeVisible();
  // A clarification neither hints at an answer nor uses an attempt.
  await section.getByRole("button", { name: "Nie rozumiem pytania", exact: true }).click();
  await expect(section.locator(".voice-clarification")).toContainText("Doprecyzowanie");
  await expect(
    section.getByRole("button", { name: "Nagraj odpowiedź (próba 1 z 3)", exact: true }),
  ).toBeVisible();
  // The owner text is frozen and the style assistant is switched off while questions exist.
  await expect(page.getByRole("textbox", { name: scopeLabels.own, exact: true })).toHaveAttribute(
    "readonly",
    "",
  );
  await expect(page.getByRole("button", { name: "Popraw styl i porządek" })).toBeDisabled();
  // A generic first answer is corrected without cost and leads to exactly one follow-up.
  await queueSpeech(page, [
    "Używałem rag i embedingi oraz Pythona",
    SPEECH_ANSWER,
    "Pierwsza próba bez szczegółów",
    "W marcu 2025 pracowałem z Anną z zespołu platformy nad konfiguracją indeksu i przekazałem jej wyniki po trzech tygodniach testów w Elasticsearch",
    "Trzecia próba po trzech miesiącach pracy nad Elasticsearch z zespołem platformy w 2025 i przekazaniu konfiguracji klientowi w Gdańsku",
  ]);
  await recordAnswer(page);
  const transcript = section.getByRole("textbox", { name: /^Transkrypcja próby 1/ });
  await expect(transcript).toHaveValue("Używałem rag i embedingi oraz Pythona");
  await transcript.fill("Używałem RAG i embeddingi oraz Pythona");
  await section.getByRole("button", { name: "Przyjmij tę odpowiedź", exact: true }).click();
  await expect(section.getByText("Pytanie 2 z 3")).toBeVisible();
  await expect(section.locator(".voice-card-question")).toContainText("Powiedziałeś/aś:");
  await recordAnswer(page);
  await section.getByRole("button", { name: "Przyjmij tę odpowiedź", exact: true }).click();
  // Three attempts for the last question, then no more recordings; one is accepted.
  await expect(section.getByText("Pytanie 3 z 3")).toBeVisible();
  for (let attempt = 1; attempt <= 3; attempt++) await recordAnswer(page);
  await expect(section.getByRole("button", { name: /^Nagraj odpowiedź/ })).toBeDisabled();
  await expect(section).toContainText("Wykorzystano 3 próby");
  // A reload keeps the attempts: the session is saved after every recording.
  await page.reload();
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby/ })).toHaveCount(3);
  await expect(section.getByRole("button", { name: /^Nagraj odpowiedź/ })).toBeDisabled();
  await section.getByRole("button", { name: "Przyjmij tę odpowiedź", exact: true }).nth(1).click();
  await expect(section.locator(".voice-complete")).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).include(".application-page").analyze();
  expect(accessibility.violations).toEqual([]);
  await page.getByRole("checkbox", { name: consentName }).check();
  await send.click();
  await expect(page.getByText("Aplikacja została wysłana.", { exact: false })).toBeVisible();
  expect(await storedRecordings(page)).toBe(5);
  // The recruiter sees every attempt with its number, players and the marked correction.
  await choose(page, "Karolina Wiśniewska");
  await page.goto("/#/app/kandydaci");
  await page.getByRole("link", { name: "Anna Kowalska", exact: true }).click();
  await page.getByRole("tab", { name: "Dopytanie głosowe", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Dopytanie głosowe", exact: true });
  await expect(panel).toContainText("Pytanie uzupełniające");
  await expect(panel).toContainText("Próba 2 z 3 · przyjęta");
  await expect(panel).toContainText("Próba 3 z 3");
  await expect(panel).toContainText("Kandydat poprosił o doprecyzowanie pytania: 1×");
  await expect(panel).toContainText("Poprawiono");
  await expect(panel.locator("del").filter({ hasText: "rag" })).toHaveCount(1);
  await expect(panel.locator("ins").filter({ hasText: "RAG" })).toHaveCount(1);
  await expect(panel.locator("audio")).toHaveCount(5);
  // Closing the recruitment deletes the recordings but keeps the transcripts and corrections.
  await page.getByRole("button", { name: "Proces zakończony", exact: true }).click();
  await expect(panel.locator("audio")).toHaveCount(0);
  await expect(panel).toContainText("Nagranie usunięto po zamknięciu rekrutacji.");
  await expect(panel).toContainText("Próba 2 z 3 · przyjęta");
  await expect(panel.locator("ins").filter({ hasText: "RAG" })).toHaveCount(1);
  await expect.poll(() => storedRecordings(page)).toBe(0);
});

test("voice follow-up: changing the description starts again and deletes the recordings", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  const section = page.locator("#voice-followup");
  await fillScope(page);
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await recordAnswer(page);
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 1/ })).toBeVisible();
  expect(await storedRecordings(page)).toBe(1);
  await section.getByRole("button", { name: "Zmień opis i zacznij dopytanie od nowa" }).click();
  await page.getByRole("button", { name: "Usuń i zacznij od nowa", exact: true }).click();
  await expect(
    section.getByRole("button", { name: "Zacznij dopytanie", exact: true }),
  ).toBeVisible();
  const own = page.getByRole("textbox", { name: scopeLabels.own, exact: true });
  await expect(own).not.toHaveAttribute("readonly", "");
  await expect.poll(() => storedRecordings(page)).toBe(0);
  await own.fill("Zbudowałam nowy opis mojej pracy nad wyszukiwaniem dokumentów w projekcie.");
  await expect(section.getByRole("button", { name: "Popraw styl i porządek" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Popraw styl i porządek" })).toBeEnabled();
});

test("an open style proposal cannot change the description once the voice follow-up starts", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  const form = page.getByRole("form", { name: "Twoja aplikacja", exact: true });
  const own = form.getByRole("textbox", { name: scopeLabels.own, exact: true });
  const messyOwn =
    "zaprojektowałam proces  automatyzacji , przeprowadziłam badania z użytkownikami";
  await fillScope(form, { own: messyOwn });
  await form.getByRole("button", { name: "Popraw styl i porządek", exact: true }).click();
  await expect(form.getByRole("list", { name: "Proponowane zmiany" })).toBeVisible();
  const section = page.locator("#voice-followup");
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await expect(section.getByText("Pytanie 1 z 2")).toBeVisible();
  // The proposal is hidden with its Accept and Apply buttons; the locked text stays as it was.
  await expect(form.getByRole("list", { name: "Proponowane zmiany" })).toHaveCount(0);
  await expect(form.getByRole("button", { name: /^Akceptuj zmianę/ })).toHaveCount(0);
  await expect(form.getByRole("button", { name: /^Zastosuj zaakceptowane/ })).toHaveCount(0);
  await expect(own).toHaveValue(messyOwn);
  await expect(own).toHaveAttribute("readonly", "");
});

test("speech recognition that ends on its own is restarted for the rest of the recording", async ({
  page,
}) => {
  // Chrome ends continuous recognition by itself (for example after initial silence). This stub
  // ends the first session on its own; a stopped session no longer reports anything.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__starts = 0;
    class EndingRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      running = false;
      onresult: ((event: unknown) => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      emit(text: string) {
        this.running = false;
        this.onresult?.({
          resultIndex: 0,
          results: [{ 0: { transcript: text }, isFinal: true, length: 1 }],
        });
        this.onend?.();
      }
      start() {
        const n = ((w.__starts as number) += 1);
        this.running = true;
        if (n === 1) setTimeout(() => this.emit("Najpierw sprawdziłam dane klienta"), 50);
      }
      abort() {
        this.running = false;
      }
      stop() {
        if (this.running) setTimeout(() => this.emit("i potem sama poprawiłam import"), 30);
      }
    }
    w.SpeechRecognition = EndingRecognition;
  });
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  await fillScope(page);
  const section = page.locator("#voice-followup");
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await recordAnswer(page);
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 1/ })).toHaveValue(
    "Najpierw sprawdziłam dane klienta i potem sama poprawiłam import",
  );
  expect(await page.evaluate(() => (window as unknown as { __starts: number }).__starts)).toBe(2);
});

test("the automatic stop at the time limit keeps field edits saved during the recording", async ({
  page,
}) => {
  await page.clock.install();
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  await fillScope(page);
  const section = page.locator("#voice-followup");
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await section.getByRole("button", { name: /^Nagraj odpowiedź/ }).click();
  await expect(section.getByRole("button", { name: "Zatrzymaj nagranie" })).toBeVisible();
  // While recording, the candidate edits another field and saves the draft.
  const edited = "Zespół danych przygotował próbki, a ja tylko odebrałam ich wyniki.";
  await page.getByRole("textbox", { name: scopeLabels.others, exact: true }).fill(edited);
  await page.getByRole("button", { name: "Zapisz szkic", exact: true }).click();
  await expect(page.getByText("Szkic został zapisany.")).toBeVisible();
  // The two-minute limit stops the recording by itself.
  await page.clock.fastForward(121_000);
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 1/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: scopeLabels.others, exact: true })).toHaveValue(
    edited,
  );
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 1/ })).toBeVisible();
});

// Recognition takes this long to finish after "Zatrzymaj nagranie", so the candidate can act meanwhile.
async function slowRecognition(page: Page, ms = 1500) {
  await page.evaluate((delay) => {
    (window as unknown as { __stopDelay: number }).__stopDelay = delay;
  }, ms);
}

test("field edits saved while a stopped recording is processed are kept", async ({ page }) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  await fillScope(page);
  const section = page.locator("#voice-followup");
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await slowRecognition(page);
  await section.getByRole("button", { name: /^Nagraj odpowiedź/ }).click();
  await section.getByRole("button", { name: "Zatrzymaj nagranie", exact: true }).click();
  await expect(section.getByRole("button", { name: "Rozpoznaję mowę…" })).toBeVisible();
  const edited = "Zespół danych przygotował próbki, a ja tylko odebrałam ich wyniki.";
  await page.getByRole("textbox", { name: scopeLabels.others, exact: true }).fill(edited);
  await page.getByRole("button", { name: "Zapisz szkic", exact: true }).click();
  await expect(page.getByText("Szkic został zapisany.")).toBeVisible();
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 1/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: scopeLabels.others, exact: true })).toHaveValue(
    edited,
  );
});

test("a transcript correction saved while the next attempt is processed is kept", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  await fillScope(page);
  const section = page.locator("#voice-followup");
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await queueSpeech(page, ["Używałem rag w projekcie dla klienta", SPEECH_ANSWER]);
  await recordAnswer(page);
  const first = section.getByRole("textbox", { name: /^Transkrypcja próby 1/ });
  await expect(first).toHaveValue("Używałem rag w projekcie dla klienta");
  await slowRecognition(page);
  await section.getByRole("button", { name: /^Nagraj odpowiedź/ }).click();
  await section.getByRole("button", { name: "Zatrzymaj nagranie", exact: true }).click();
  await expect(section.getByRole("button", { name: "Rozpoznaję mowę…" })).toBeVisible();
  // The correction is saved on blur, before the second attempt finishes processing.
  await first.fill("Używałem RAG w projekcie dla klienta");
  await first.blur();
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 2/ })).toBeVisible();
  await page.reload();
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 1/ })).toHaveValue(
    "Używałem RAG w projekcie dla klienta",
  );
});

// The browser's microphone prompt stays open until the test calls window.__allowMic().
async function holdMicrophonePrompt(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: (constraints: MediaStreamConstraints) =>
        new Promise<MediaStream>((resolve, reject) => {
          w.__allowMic = () =>
            real(constraints).then((stream) => {
              w.__stream = stream;
              resolve(stream);
            }, reject);
        }),
    });
  });
}
async function allowMicrophone(page: Page) {
  await page.evaluate(() =>
    (window as unknown as { __allowMic: () => Promise<void> }).__allowMic(),
  );
}
async function microphoneLive(page: Page) {
  return page.evaluate(() =>
    (window as unknown as { __stream: MediaStream }).__stream
      .getTracks()
      .some((track) => track.readyState === "live"),
  );
}

test("the follow-up cannot be restarted while the browser asks for the microphone", async ({
  page,
}) => {
  await holdMicrophonePrompt(page);
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  await fillScope(page);
  const section = page.locator("#voice-followup");
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await section.getByRole("button", { name: /^Nagraj odpowiedź/ }).click();
  const restart = section.getByRole("button", { name: "Zmień opis i zacznij dopytanie od nowa" });
  await expect(restart).toBeDisabled();
  await allowMicrophone(page);
  await expect(section.getByRole("button", { name: "Zatrzymaj nagranie" })).toBeVisible();
  await expect(restart).toBeDisabled();
  await section.getByRole("button", { name: "Zatrzymaj nagranie", exact: true }).click();
  await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 1/ })).toBeVisible();
  await expect(restart).toBeEnabled();
  expect(await microphoneLive(page)).toBe(false);
});

test("leaving the form while the browser asks for the microphone leaves no live microphone", async ({
  page,
}) => {
  await holdMicrophonePrompt(page);
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  await fillScope(page);
  const section = page.locator("#voice-followup");
  await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
  await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
  await section.getByRole("button", { name: /^Nagraj odpowiedź/ }).click();
  await page.evaluate(() => {
    location.hash = "#/oferty";
  });
  await expect(page.locator("#voice-followup")).toHaveCount(0);
  await allowMicrophone(page);
  await expect.poll(() => microphoneLive(page)).toBe(false);
});

test("the style preview does not link an evidence address that would fail on submit", async ({
  page,
}) => {
  await choose(page, "Anna Kowalska");
  await page.goto("/#/aplikuj/ai-product-manager");
  const form = page.getByRole("form", { name: "Twoja aplikacja", exact: true });
  await fillScope(form, {
    own: "zaprojektowałam proces  automatyzacji , przeprowadziłam badania z użytkownikami",
  });
  await form
    .getByRole("textbox", { name: "Link lub próbka pracy (opcjonalnie)" })
    .fill("example.com");
  await form.getByRole("button", { name: "Popraw styl i porządek", exact: true }).click();
  const preview = form.locator(".scope-preview");
  await expect(preview.getByRole("heading", { name: "Tak zobaczy to firma" })).toBeVisible();
  await expect(preview.getByRole("link")).toHaveCount(0);
});

for (const [title, script, reason] of [
  [
    "microphone permission is refused",
    () => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: () => Promise.reject(new DOMException("denied", "NotAllowedError")),
      });
    },
    "brak zgody na mikrofon",
  ],
  [
    "the browser cannot recognize speech",
    () => {
      delete (window as unknown as Record<string, unknown>).SpeechRecognition;
      delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
      Object.defineProperty(window, "SpeechRecognition", { value: undefined, configurable: true });
    },
    "przeglądarka nie rozpoznaje mowy",
  ],
] as const) {
  test(`voice follow-up: ${title}, so the candidate is sent to the facilitator and sends a marked application`, async ({
    page,
  }) => {
    await page.addInitScript(script);
    await choose(page, "Anna Kowalska");
    await page.goto("/#/aplikuj/ai-product-manager");
    const section = page.locator("#voice-followup");
    await fillScope(page);
    await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
    await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
    if (reason === "brak zgody na mikrofon")
      await section.getByRole("button", { name: /^Nagraj odpowiedź/ }).click();
    const alert = section.getByRole("alert");
    await expect(alert).toContainText("Skontaktuj się z prowadzącym sesję");
    await expect(alert).toContainText(reason);
    // There is no text alternative for the answer.
    await expect(section.getByRole("textbox")).toHaveCount(0);
    await page.getByRole("checkbox", { name: consentName }).check();
    await page.getByRole("button", { name: "Wyślij aplikację", exact: true }).click();
    await expect(page.getByText("Aplikacja została wysłana.", { exact: false })).toBeVisible();
    await choose(page, "Karolina Wiśniewska");
    await page.goto("/#/app/kandydaci");
    await page.getByRole("link", { name: "Anna Kowalska", exact: true }).click();
    await page.getByRole("tab", { name: "Dopytanie głosowe", exact: true }).click();
    await expect(page.getByRole("tabpanel", { name: "Dopytanie głosowe" })).toContainText(
      `Dopytanie niewykonane: ${reason}`,
    );
    await choose(page, "Prowadzący");
    await page.goto("/#/app/case");
    const events = page.getByRole("region", { name: "Zdarzenia sesji" });
    await expect(
      events.getByRole("row", { name: new RegExp(`Anna Kowalska.*${reason}`) }),
    ).toBeVisible();
  });
}

test("applications sent before the voice follow-up show that it did not exist", async ({
  page,
}) => {
  await choose(page, "Karolina Wiśniewska");
  await page.goto("/#/app/kandydaci");
  await page.getByRole("link", { name: "Marek Nowak", exact: true }).click();
  await page.getByRole("tab", { name: "Dopytanie głosowe", exact: true }).click();
  await expect(page.getByRole("tabpanel", { name: "Dopytanie głosowe" })).toContainText(
    "Brak dopytania głosowego",
  );
});

for (const width of [1440, 375]) {
  test(`voice follow-up fits ${width}px without horizontal scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await choose(page, "Anna Kowalska");
    await page.goto("/#/aplikuj/ai-product-manager");
    const section = page.locator("#voice-followup");
    await fillScope(page);
    await section.getByRole("checkbox", { name: "Rozumiem informację o nagrywaniu" }).check();
    await section.getByRole("button", { name: "Zacznij dopytanie", exact: true }).click();
    await recordAnswer(page);
    await expect(section.getByRole("textbox", { name: /^Transkrypcja próby 1/ })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `artifacts/voice-followup-${width}.png`, fullPage: true });
  });
}
