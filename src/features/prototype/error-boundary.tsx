import { Component, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/analytics";
import { buildDiagnosticReport, errorName, frames } from "@/lib/diagnostics";
import { downloadText } from "@/lib/download";
import { STORAGE_KEY } from "./storage";

function readRawSave() {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

// Composes the C17 unavailable-page recipe used by NotFound. It reads the raw save only on
// demand and never logs or sends its content.
export function RenderErrorFallback({ error }: { error?: unknown }) {
  const raw = readRawSave();
  const [reportState, setReportState] = useState<"" | "copied" | "downloaded">("");
  // The report holds the build, route path, error type and code locations, never saved content.
  async function shareReport() {
    const report = buildDiagnosticReport({
      error,
      route: window.location.hash,
      build: typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "local",
      userAgent: navigator.userAgent,
      now: new Date(),
      rawSave: raw,
    });
    try {
      await navigator.clipboard.writeText(report);
      setReportState("copied");
    } catch {
      downloadText("doroboty-raport-bledu.txt", report, "text/plain");
      setReportState("downloaded");
    }
  }
  return (
    <section className="prototype-section" role="alert">
      <h1>Coś poszło nie tak</h1>
      <p className="my-5">
        Tego ekranu nie udało się wyświetlić. Dane scenariusza zostają w tej przeglądarce. Odśwież
        stronę, a jeśli błąd wróci, pobierz kopię zapisu, zanim zresetujesz scenariusz. Raport
        diagnostyczny przekaż prowadzącemu sesję albo wklej w zgłoszeniu w repozytorium projektu.
        Nie zawiera treści formularzy ani danych osoby.
      </p>
      <div className="flex flex-wrap gap-[10px]">
        <Button onClick={() => window.location.reload()}>Odśwież stronę</Button>
        {raw !== null && (
          <Button variant="outline" onClick={() => downloadText("doroboty-kopia-zapisu.json", raw)}>
            Pobierz kopię zapisu
          </Button>
        )}
        <Button variant="outline" onClick={() => void shareReport()}>
          Skopiuj raport diagnostyczny
        </Button>
      </div>
      <p className="mt-4" role="status">
        {reportState === "copied" && "Raport skopiowany do schowka."}
        {reportState === "downloaded" &&
          "Schowek jest niedostępny, więc raport pobrano jako plik doroboty-raport-bledu.txt."}
      </p>
    </section>
  );
}

// `standalone` supplies the page surface when the boundary sits outside the Shell.
type Props = { children: ReactNode; standalone?: boolean };
type State = { failed: boolean; error?: unknown };

// Catches render errors so a single broken screen does not blank the whole application.
// Reset it by remounting (the Shell keys its outlet by person and route). React reports the
// error to the console itself; nothing else is logged here.
export class RenderErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, error };
  }

  // Reports only the error type and code locations (never the message) and only after consent.
  componentDidCatch(error: unknown) {
    track({
      name: "render_error",
      route: window.location.hash,
      errorType: errorName(error),
      frames: frames(error),
    });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return this.props.standalone ? (
      <main className="min-h-dvh bg-background text-foreground">
        <RenderErrorFallback error={this.state.error} />
      </main>
    ) : (
      <RenderErrorFallback error={this.state.error} />
    );
  }
}
