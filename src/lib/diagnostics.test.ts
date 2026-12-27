import { describe, expect, it } from "vitest";
import { buildDiagnosticReport, routeOf } from "./diagnostics";

const base = {
  route: "#/oferty/senior-product-designer?q=Anna%20Kowalska",
  build: "abc123def456",
  userAgent: "TestBrowser/1.0",
  now: new Date("2026-12-27T20:00:00.000Z"),
};

describe("diagnostic report", () => {
  it("keeps only the route path and never the error message or saved content", () => {
    const error = new TypeError("Cannot read 'Anna Kowalska' of undefined");
    const report = buildDiagnosticReport({
      ...base,
      error,
      rawSave: JSON.stringify({ version: 1, people: [{ name: "Anna Kowalska" }] }),
    });
    expect(report).toContain("Trasa: /oferty/senior-product-designer");
    expect(report).toContain("Błąd: TypeError");
    expect(report).toContain("Wersja zapisu: 1");
    expect(report).toContain("Wersja: abc123def456");
    expect(report).not.toContain("Anna");
    expect(report).not.toContain("Kowalska");
    expect(report).not.toContain("?q=");
  });
  it("handles a missing, unreadable or unknown save and a non-Error value", () => {
    expect(buildDiagnosticReport({ ...base, error: "boom", rawSave: null })).toContain(
      "Wersja zapisu: brak zapisu",
    );
    expect(buildDiagnosticReport({ ...base, error: null, rawSave: "{" })).toContain(
      "Wersja zapisu: nieczytelny",
    );
    expect(buildDiagnosticReport({ ...base, error: null, rawSave: "{}" })).toContain(
      "Wersja zapisu: nieznana",
    );
  });
  it("rejects error names that could carry free text and limits stack frames", () => {
    const error = new Error("x");
    error.name = "Hello Anna Kowalska";
    error.stack = [
      "Error: secret message",
      ...Array.from({ length: 9 }, (_, i) => `    at f${i} (file.js:1:${i})`),
    ].join("\n");
    const report = buildDiagnosticReport({ ...base, error, rawSave: null });
    expect(report).toContain("Błąd: Error");
    expect(report).not.toContain("secret");
    expect(report.match(/Miejsce \d/g)).toHaveLength(4);
  });
  it("normalizes routes", () => {
    expect(routeOf("")).toBe("/");
    expect(routeOf("#/app/profil")).toBe("/app/profil");
  });
});
