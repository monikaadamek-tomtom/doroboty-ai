// Builds the manual error report a tester can paste into a support message.
// It deliberately contains no form content, names or other saved data: only the build, the
// route path, the error type, code locations and the save format version.

export interface DiagnosticInput {
  error: unknown;
  route: string;
  build: string;
  userAgent: string;
  now: Date;
  rawSave: string | null;
}

export function errorName(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  return /^[A-Za-z0-9_.]{1,40}$/.test(name) ? name : "Error";
}

// Stack frames name code locations only; the first line of a Chrome stack is the message and
// is dropped because a message could quote user text.
export function frames(error: unknown) {
  if (!(error instanceof Error) || !error.stack) return [];
  return error.stack
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("at ") || line.includes("@"))
    .slice(0, 4)
    .map((line) => line.slice(0, 200));
}

function saveVersion(raw: string | null) {
  if (raw === null) return "brak zapisu";
  try {
    const version = (JSON.parse(raw) as { version?: unknown }).version;
    return typeof version === "number" ? String(version) : "nieznana";
  } catch {
    return "nieczytelny";
  }
}

// Only the path part of the hash route: query strings can carry search text.
export function routeOf(hash: string) {
  const path = hash.replace(/^#/, "").split("?")[0];
  return path || "/";
}

export function buildDiagnosticReport(input: DiagnosticInput) {
  const lines = [
    "Raport diagnostyczny DoRoboty.ai",
    `Czas: ${input.now.toISOString()}`,
    `Wersja: ${input.build}`,
    `Trasa: ${routeOf(input.route)}`,
    `Błąd: ${errorName(input.error)}`,
    ...frames(input.error).map((frame, index) => `Miejsce ${index + 1}: ${frame}`),
    `Wersja zapisu: ${saveVersion(input.rawSave)}`,
    `Przeglądarka: ${input.userAgent}`,
    "Raport nie zawiera treści formularzy ani danych osoby.",
  ];
  return lines.join("\n");
}
