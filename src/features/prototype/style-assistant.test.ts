import { describe, expect, it } from "vitest";
import type { ScopeFields } from "./model";
import {
  applyHunks,
  checkNewFacts,
  normalizeStyle,
  resolvedFields,
  reviewStyle,
  setHunkStatus,
  type StyleModel,
} from "./style-assistant";

const original: ScopeFields = {
  own: "zaprojektowałem indeks  wyszukiwania , napisałem import dokumentów",
  others: "zespół platformy utrzymywał infrastrukturę. klient dostarczył dokumenty",
  impact: "nie mierzyliśmy, bo wdrożenie ruszyło w grudniu",
};

describe("style normalization", () => {
  it("fixes spacing, capitalization and the final period only", () => {
    expect(normalizeStyle(original.own)).toBe(
      "Zaprojektowałem indeks wyszukiwania, napisałem import dokumentów.",
    );
    expect(normalizeStyle(original.others)).toBe(
      "Zespół platformy utrzymywał infrastrukturę. Klient dostarczył dokumenty.",
    );
  });
  it("removes a repeated word but keeps a short word before a Polish word that starts the same", () => {
    expect(normalizeStyle("Odpowiadałem za załatwienie umów")).toBe(
      "Odpowiadałem za załatwienie umów.",
    );
    expect(normalizeStyle("Wróciłem do dołączenia modułu")).toBe("Wróciłem do dołączenia modułu.");
    expect(normalizeStyle("Napisałam napisałam testy")).toBe("Napisałam testy.");
    expect(normalizeStyle("Zespół łączył łączył dane")).toBe("Zespół łączył dane.");
  });
  it("keeps numbers, decimals and links intact", () => {
    expect(normalizeStyle("skróciłem czas z 3,5 do 2 godzin https://example.com/a")).toBe(
      "Skróciłem czas z 3,5 do 2 godzin https://example.com/a",
    );
  });
});

describe("reviewing a proposal", () => {
  it("splits style edits into separate changes and applies only the accepted ones", () => {
    let review = reviewStyle(original);
    expect(review.hunks.length).toBeGreaterThan(2);
    expect(review.hunks.every((hunk) => hunk.flag === "ok")).toBe(true);
    // Nothing is applied until the candidate accepts it.
    expect(resolvedFields(original, review)).toEqual(original);
    const first = review.hunks[0];
    review = setHunkStatus(review, first.id, "accepted");
    const partly = resolvedFields(original, review);
    expect(partly.own).not.toBe(original.own);
    expect(partly.own).toContain(first.after);
    expect(partly.others).toBe(original.others);
    for (const hunk of review.hunks) review = setHunkStatus(review, hunk.id, "accepted");
    expect(resolvedFields(original, review)).toEqual({
      own: normalizeStyle(original.own),
      others: normalizeStyle(original.others),
      impact: normalizeStyle(original.impact),
    });
    review = setHunkStatus(review, first.id, "rejected");
    expect(applyHunks(review.fields.own, review.hunks)).toContain(first.before);
  });
  it("returns no changes for text that is already tidy", () => {
    const tidy = {
      own: normalizeStyle(original.own),
      others: normalizeStyle(original.others),
      impact: normalizeStyle(original.impact),
    };
    expect(reviewStyle(tidy).hunks).toEqual([]);
  });
  it("treats a failing or malformed model as no change", () => {
    const failing: StyleModel = () => {
      throw new Error("offline");
    };
    const malformed = (() => ({ own: 1 })) as unknown as StyleModel;
    expect(reviewStyle(original, failing).hunks).toEqual([]);
    expect(reviewStyle(original, malformed).hunks.length).toBeLessThanOrEqual(0);
  });
});

describe("new-fact guard", () => {
  it("rejects a change that adds a number and cannot be accepted", () => {
    const inventive: StyleModel = (fields) => ({
      ...fields,
      impact: `${fields.impact} i skrócił czas o 40%`,
    });
    let review = reviewStyle(original, inventive);
    const blocked = review.hunks.find((hunk) => hunk.flag === "blocked");
    expect(blocked?.status).toBe("rejected");
    expect(blocked?.reason).toContain("40%");
    review = setHunkStatus(review, blocked!.id, "accepted");
    expect(review.hunks.find((hunk) => hunk.id === blocked!.id)?.status).toBe("rejected");
    for (const hunk of review.hunks) review = setHunkStatus(review, hunk.id, "accepted");
    expect(resolvedFields(original, review).impact).not.toContain("40");
  });
  it("asks for confirmation when a name or address appears", () => {
    expect(
      checkNewFacts("wdrożyłem wyszukiwanie", "wdrożyłem wyszukiwanie w Elasticsearch").flag,
    ).toBe("confirm");
    expect(checkNewFacts("zrobiłem to", "zrobiłem to, zob. https://example.com/x").flag).toBe(
      "confirm",
    );
    expect(checkNewFacts("zrobiłem w python", "zrobiłem w Python").flag).toBe("ok");
    expect(checkNewFacts("a", "Wdrożyłem to.", "").flag).toBe("ok");
  });
  it("asks for confirmation when many new words appear", () => {
    expect(
      checkNewFacts(
        "poprawiłem wyszukiwanie",
        "poprawiłem wyszukiwanie dzięki czemu użytkownicy znacznie szybciej znajdowali odpowiedzi",
      ).flag,
    ).toBe("confirm");
  });
  it("flags content moved from another field", () => {
    const moving: StyleModel = (fields) => ({
      ...fields,
      own: `${fields.own}. Klient dostarczył dokumenty z 2019 roku`,
    });
    const review = reviewStyle(
      { ...original, others: "Klient dostarczył dokumenty z 2019 roku" },
      moving,
    );
    expect(review.hunks.some((hunk) => hunk.field === "own" && hunk.flag !== "ok")).toBe(true);
  });
});
