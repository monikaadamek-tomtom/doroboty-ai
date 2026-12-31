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
        Chcemy policzyć wejścia na strony, kliknięcia przycisków i linków na stronach publicznych
        (nie w panelu po wyborze osoby), wysłane aplikacje, błędy wyświetlania i czas ładowania
        stron. Nie zbieramy treści formularzy, nazwisk ani CV. Domyślnie nic nie jest wysyłane.
        Wybór zmienisz na stronie{" "}
        <Link className="underline" to="/polityka-prywatnosci">
          Prywatność
        </Link>
        .
      </p>
      <div className="flex flex-wrap gap-[10px]">
        <Button size="sm" className="ph-no-capture" onClick={() => setConsent("granted")}>
          Zgadzam się
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="ph-no-capture"
          onClick={() => setConsent("denied")}
        >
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
        Za zgodą wysyłamy anonimowe zdarzenia do PostHog (UE): odsłony i wyjścia ze stron,
        kliknięcia przycisków i linków na stronach publicznych (tekst klikniętego elementu i trasa,
        nie w panelu po wyborze osoby), kliknięcie „Aplikuj”, wysłanie aplikacji i błąd wyświetlania
        oraz czas ładowania strony (kilka liczb, bez treści strony). Biblioteka dodaje typ
        przeglądarki i systemu, język, rozmiar ekranu i strefę czasową, a PostHog przybliżoną
        lokalizację z adresu IP. Bez treści formularzy, nazwisk i CV. Losowy identyfikator i sesja
        są przechowywane tylko w tej przeglądarce (localStorage, bez ciasteczek) i usuwane po
        wycofaniu zgody. Już wysłane zdarzenia zostają w PostHog.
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
          className="ph-no-capture"
          disabled={consent === "granted"}
          onClick={() => setConsent("granted")}
        >
          Zgadzam się na statystyki
        </Button>
        <Button
          variant="outline"
          className="ph-no-capture"
          disabled={consent === "denied"}
          onClick={() => setConsent("denied")}
        >
          Wycofaj zgodę
        </Button>
      </div>
    </section>
  );
}
