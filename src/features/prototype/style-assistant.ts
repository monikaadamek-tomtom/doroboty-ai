import { scopeFields, type ScopeField, type ScopeFields } from "./model";

/**
 * Simulated style assistant for the application scope form.
 *
 * It runs entirely in the browser: the prototype has no server. The model and the guard are plain
 * functions with string input/output so the same contract can move behind an API later.
 * The assistant may only fix style and order inside a single field. It must not move text between
 * fields or add facts, so every proposed change is checked against the candidate's own text.
 */

export type StyleModel = (fields: ScopeFields) => ScopeFields;
export type HunkStatus = "pending" | "accepted" | "rejected";
/** ok: style only; confirm: candidate must consciously accept; blocked: rejected automatically. */
export type HunkFlag = "ok" | "confirm" | "blocked";
export type Hunk = {
  id: string;
  field: ScopeField;
  before: string;
  after: string;
  flag: HunkFlag;
  reason: string;
  status: HunkStatus;
};
export type Segment = { kind: "equal"; text: string } | { kind: "change"; hunkId: string };
export type FieldReview = { original: string; segments: Segment[] };
export type Review = { fields: Record<ScopeField, FieldReview>; hunks: Hunk[] };

const UPPER = "A-ZĄĆĘŁŃÓŚŹŻ";
const NUMBER = /\d+(?:[.,]\d+)*%?/gu;
const MAX_NEW_WORDS = 3;

/** Deterministic stand-in for a language model: whitespace, punctuation and capitalization only. */
export function normalizeStyle(value: string): string {
  let result = value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  result = result.replace(/ +([,;:.!?])(?!\d)/g, "$1");
  result = result.replace(/([,;])(?=\p{L})/gu, "$1 ");
  // \b treats Polish letters as non-word characters, so "za załatwienie" looked like "za za…".
  result = result.replace(/(?<!\p{L})(\p{L}{2,}) \1(?!\p{L})/giu, "$1");
  result = result.replace(
    /(^|[.!?]\s+|\n)(\p{Ll})/gu,
    (_match, lead: string, letter: string) => lead + letter.toLocaleUpperCase("pl"),
  );
  if (result && /[\p{L}\d)]$/u.test(result) && !/https?:\/\/\S+$/i.test(result)) result += ".";
  return result;
}

export const proposeStyle: StyleModel = (fields) => ({
  own: normalizeStyle(fields.own),
  others: normalizeStyle(fields.others),
  impact: normalizeStyle(fields.impact),
});

export function tokenize(value: string): string[] {
  return value.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];
}

export type Op = { kind: "equal" | "delete" | "insert"; text: string };
export function diffTokens(a: string[], b: string[]): Op[] {
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i][j] =
        a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ kind: "equal", text: a[i] });
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) ops.push({ kind: "delete", text: a[i++] });
    else ops.push({ kind: "insert", text: b[j++] });
  }
  while (i < a.length) ops.push({ kind: "delete", text: a[i++] });
  while (j < b.length) ops.push({ kind: "insert", text: b[j++] });
  return ops;
}

const words = (value: string) => value.toLocaleLowerCase("pl").match(/[\p{L}\p{N}]+/gu) ?? [];
const numberKey = (value: string) => value.replace(",", ".");

/**
 * Compares a proposed fragment with the candidate's original field.
 * New numbers are rejected; new names, links or many new words need explicit confirmation.
 */
export function checkNewFacts(
  original: string,
  after: string,
  precedingText = "",
): { flag: HunkFlag; reason: string } {
  const known = new Set((original.match(NUMBER) ?? []).map(numberKey));
  const newNumbers = (after.match(NUMBER) ?? []).filter((n) => !known.has(numberKey(n)));
  if (newNumbers.length)
    return {
      flag: "blocked",
      reason: `Dodaje liczbę, której nie było w tekście: ${newNumbers.join(", ")}.`,
    };
  const originalWords = new Set(words(original));
  const flagged: string[] = [];
  const pattern = new RegExp(`https?:\\/\\/\\S+|[${UPPER}][\\p{L}\\d-]*|[${UPPER}\\d]{2,}`, "gu");
  for (const match of after.matchAll(pattern)) {
    const token = match[0];
    const before = (precedingText + after.slice(0, match.index)).trimEnd();
    const sentenceStart = before === "" || /[.!?\n]$/.test(before);
    const isAcronym = /^[A-ZĄĆĘŁŃÓŚŹŻ\d]{2,}$/u.test(token);
    if (/^https?:/i.test(token)) {
      if (!original.toLowerCase().includes(token.toLowerCase())) flagged.push(token);
    } else if ((!sentenceStart || isAcronym) && !originalWords.has(token.toLocaleLowerCase("pl"))) {
      flagged.push(token);
    }
  }
  if (flagged.length)
    return {
      flag: "confirm",
      reason: `Dodaje nazwę lub adres, którego nie było w tekście: ${flagged.join(", ")}.`,
    };
  const newWords = words(after).filter((w) => !originalWords.has(w));
  if (newWords.length > MAX_NEW_WORDS)
    return {
      flag: "confirm",
      reason: `Dodaje nowe słowa (${newWords.length}), których nie było w tekście.`,
    };
  return { flag: "ok", reason: "" };
}

function reviewField(field: ScopeField, original: string, proposed: string) {
  const ops = diffTokens(tokenize(original), tokenize(proposed));
  const segments: Segment[] = [];
  const hunks: Hunk[] = [];
  let proposedSoFar = "";
  let index = 0;
  while (index < ops.length) {
    if (ops[index].kind === "equal") {
      segments.push({ kind: "equal", text: ops[index].text });
      proposedSoFar += ops[index].text;
      index++;
      continue;
    }
    let before = "";
    let after = "";
    while (index < ops.length) {
      const op = ops[index];
      if (op.kind === "delete") before += op.text;
      else if (op.kind === "insert") after += op.text;
      else {
        // A whitespace-only run between two edits belongs to the same change.
        const next = ops[index + 1];
        if (!/^\s+$/.test(op.text) || !next || next.kind === "equal") break;
        before += op.text;
        after += op.text;
      }
      index++;
    }
    const verdict = checkNewFacts(original, after, proposedSoFar);
    const hunk: Hunk = {
      id: `${field}-${hunks.length}`,
      field,
      before,
      after,
      flag: verdict.flag,
      reason: verdict.reason,
      status: verdict.flag === "blocked" ? "rejected" : "pending",
    };
    hunks.push(hunk);
    segments.push({ kind: "change", hunkId: hunk.id });
    proposedSoFar += after;
  }
  return { review: { original, segments } satisfies FieldReview, hunks };
}

/** Builds a reviewable proposal. A failing or malformed model yields no changes. */
export function reviewStyle(original: ScopeFields, model: StyleModel = proposeStyle): Review {
  let proposed: ScopeFields;
  try {
    proposed = model({ ...original });
  } catch {
    proposed = original;
  }
  const fields = {} as Record<ScopeField, FieldReview>;
  const hunks: Hunk[] = [];
  for (const field of scopeFields) {
    const value = typeof proposed?.[field] === "string" ? proposed[field] : original[field];
    const result = reviewField(field, original[field], value);
    fields[field] = result.review;
    hunks.push(...result.hunks);
  }
  return { fields, hunks };
}

/** Text of one field with accepted changes applied; pending and rejected changes keep the original. */
export function applyHunks(review: FieldReview, hunks: Hunk[]): string {
  const byId = new Map(hunks.map((hunk) => [hunk.id, hunk]));
  return review.segments
    .map((segment) => {
      if (segment.kind === "equal") return segment.text;
      const hunk = byId.get(segment.hunkId);
      if (!hunk) return "";
      return hunk.status === "accepted" ? hunk.after : hunk.before;
    })
    .join("");
}

export function resolvedFields(original: ScopeFields, review: Review): ScopeFields {
  const result = { ...original };
  for (const field of scopeFields) result[field] = applyHunks(review.fields[field], review.hunks);
  return result;
}

export function setHunkStatus(review: Review, id: string, status: HunkStatus): Review {
  return {
    ...review,
    hunks: review.hunks.map((hunk) =>
      hunk.id === id && hunk.flag !== "blocked" ? { ...hunk, status } : hunk,
    ),
  };
}
