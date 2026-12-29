import { useSyncExternalStore } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import {
  analyticsAvailable,
  readConsent,
  setConsent,
  subscribeConsent,
  type Consent,
} from "@/lib/analytics";

export function useAnalyticsConsent(): Consent {
  return useSyncExternalStore(subscribeConsent, readConsent, () => null);
}

// Non-modal opt-in prompt. Analytics stays off until "Zgadzam się" is chosen; the choice is
// stored in this browser and can be changed on the Privacy page.
export function AnalyticsBanner() {
  const consent = useAnalyticsConsent();
  if (!analyticsAvailable() || consent !== null) return null;
  return (
    <section className="analytics-banner" aria-labelledby="analytics-banner-title">
      <h2 id="analytics-banner-title">Anonimowe statystyki?</h2>
      <p>
        Chcemy policzyć wejścia na strony, kliknięcia „Aplikuj”, wysłane aplikacje i błędy
        wyświetlania. Nie zbieramy treści formularzy, nazwisk ani CV. Domyślnie nic nie jest
        wysyłane. Wybór zmienisz na stronie{" "}
        <Link className="underline" to="/polityka-prywatnosci">
          Prywatność
        </Link>
        .
      </p>
      <div className="flex flex-wrap gap-[10px]">
        <Button size="sm" onClick={() => setConsent("granted")}>
          Zgadzam się
        </Button>
        <Button size="sm" variant="outline" onClick={() => setConsent("denied")}>
          Nie, dziękuję
        </Button>
      </div>
    </section>
  );
}

export function AnalyticsSettings() {
  const consent = useAnalyticsConsent();
  if (!analyticsAvailable()) {
    return (
      <section className="prototype-panel prototype-form">
        <h2>Statystyki</h2>
        <p>
          W tej wersji statystyki są wyłączone (brak konfiguracji albo przeglądarka sygnalizuje „Do
          Not Track”). Nic nie jest wysyłane.
        </p>
      </section>
    );
  }
  return (
    <section className="prototype-panel prototype-form" aria-labelledby="analytics-settings">
      <h2 id="analytics-settings">Statystyki</h2>
      <p>
        Za zgodą wysyłamy anonimowe zdarzenia do PostHog (UE): odsłony stron, kliknięcie „Aplikuj”,
        wysłanie aplikacji i błąd wyświetlania. Bez treści formularzy, nazwisk i CV. Losowy
        identyfikator jest przechowywany tylko w tej przeglądarce i usuwany po wycofaniu zgody.
      </p>
      <p role="status">
        Obecny wybór:{" "}
        {consent === "granted"
          ? "zgoda"
          : consent === "denied"
            ? "brak zgody"
            : "jeszcze nie wybrano"}
        .
      </p>
      <div className="flex flex-wrap gap-3">
        <Button
          variant="outline"
          disabled={consent === "granted"}
          onClick={() => setConsent("granted")}
        >
          Zgadzam się na statystyki
        </Button>
        <Button
          variant="outline"
          disabled={consent === "denied"}
          onClick={() => setConsent("denied")}
        >
          Wycofaj zgodę
        </Button>
      </div>
    </section>
  );
}
