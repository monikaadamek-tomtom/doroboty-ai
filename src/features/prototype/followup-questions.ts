import {
  VOICE_LONG_ANSWER_LENGTH,
  type VoiceOutcome,
  type VoiceQuestionKind,
} from "./voice-schema";

export type QuestionDraft = { kind: VoiceQuestionKind; text: string };
/** Port for the model that writes the questions. The local implementation is a deterministic stand-in. */
export interface QuestionModel {
  propose(own: string): Promise<QuestionDraft[]>;
  /** Called only with an accepted answer; it must not know the questions in advance. */
  followUp(question: QuestionDraft, acceptedText: string): Promise<QuestionDraft | null>;
  clarify(question: QuestionDraft): Promise<string>;
}

const NUMBER = /\d+(?:[.,]\d+)*%?/gu;
const WORD = /[\p{L}\p{N}]+/gu;
const L = "\\p{L}";
const PAST_FIRST_PERSON = new RegExp(`(?<!${L})${L}+(?:łem|łam|liśmy|łyśmy)(?!${L})`, "iu");
const TIME_MARKER = new RegExp(
  `(?<!${L})(?:rok(?:u|iem)?|lat(?:a)?|miesi${L}*|tygod${L}*|kwarta${L}*|dni|dzie${L}+|wczoraj|styczn${L}*|lut${L}+|marc${L}*|kwie${L}+|maj${L}*|czerw${L}*|lip${L}*|sierp${L}*|wrze${L}+|paźdz${L}+|listop${L}*|grud${L}*|dwa|dwie|trzy|cztery|pięć|dziesięć|sto|tysi${L}*)(?!${L})`,
  "iu",
);
const words = (value: string) => value.toLocaleLowerCase("pl").match(WORD) ?? [];
const numberKey = (value: string) => value.replace(",", ".");
const squash = (value: string) => value.replace(/\s+/g, " ").trim();

/** Capitalized words and acronyms that do not start a sentence: names, tools, systems. */
function namesIn(value: string): string[] {
  const found: string[] = [];
  for (const match of value.matchAll(WORD)) {
    const token = match[0];
    const before = value.slice(0, match.index).replace(/\s+$/u, "");
    const startsSentence = before === "" || /[.!?…:„"]$/u.test(before);
    const capitalized = /^\p{Lu}/u.test(token) && /\p{Ll}/u.test(token);
    const acronym = /^\p{Lu}{2,}\p{N}*$/u.test(token);
    if ((capitalized && !startsSentence) || acronym) found.push(token);
  }
  return [...new Set(found)];
}

/**
 * Guard for any question text, local or from a real model: no number and no name
 * that the source text does not contain.
 */
export function checkQuestion(source: string, text: string): boolean {
  const knownNumbers = new Set((source.match(NUMBER) ?? []).map(numberKey));
  if ((text.match(NUMBER) ?? []).some((n) => !knownNumbers.has(numberKey(n)))) return false;
  const known = new Set(words(source));
  return namesIn(text).every((name) => known.has(name.toLocaleLowerCase("pl")));
}

/*
 * Decline labels are given only to the phrases the form offers the candidate ("nie mogę
 * powiedzieć, to dane poufne", "nie pamiętam") and their plain variants, never to an answer
 * that says anything else. Guessing a decline from free speech mislabeled real answers.
 */
const CONFIDENTIAL_PHRASE =
  "(?:nie mog[ęe](?: tego| o tym)? (?:powiedzie[ćc]|poda[ćc]|ujawni[ćc]|mówi[ćc])|(?:to |to są )?dane poufne|to poufne)";
const FORGOTTEN_PHRASE =
  "(?:nie pami[ęe]tam(?: tego)?(?: szczegółu| dokładnie)?|nie przypominam sobie(?: tego)?)";
const DECLINE_PHRASE = `(?:${CONFIDENTIAL_PHRASE}|${FORGOTTEN_PHRASE})`;
/** The whole answer, as lower-case words: optional courtesy words, then declines only. */
const ONLY_DECLINES = new RegExp(
  `^(?:(?:nie|niestety|przepraszam|ale) )*${DECLINE_PHRASE}(?: (?:i |a |bo |ale )?${DECLINE_PHRASE})*$`,
  "u",
);
const HAS_CONFIDENTIAL = new RegExp(`(?:^| )${CONFIDENTIAL_PHRASE}(?: |$)`, "u");

/** An answer gets a neutral label only when it is one of the offered decline phrases. */
export function classifyAnswer(text: string): VoiceOutcome {
  const normalized = words(text).join(" ");
  if (!ONLY_DECLINES.test(normalized)) return "answered";
  return HAS_CONFIDENTIAL.test(normalized) ? "confidential" : "forgotten";
}

function isToolList(text: string) {
  const separators = text.match(/,|\si\s|\soraz\s/giu)?.length ?? 0;
  return words(text).length <= 14 && separators >= 2 && !PAST_FIRST_PERSON.test(text);
}
/** True for short, vague answers and for a bare list of tools. */
export function isGenericAnswer(text: string): boolean {
  const tokens = words(text);
  if (classifyAnswer(text) !== "answered") return false;
  const specifics =
    (text.match(NUMBER)?.length ?? 0) + namesIn(text).length + (TIME_MARKER.test(text) ? 1 : 0);
  return tokens.length < 15 || specifics === 0 || isToolList(text);
}

const hash = (value: string) => [...value].reduce((sum, char) => sum + char.charCodeAt(0), 0);
function snippet(value: string, maxWords = 14) {
  const parts = squash(value).split(" ").slice(0, maxWords);
  return parts.join(" ").replace(/[\s,;:.!?…„”"]+$/u, "");
}
function sentencesOf(own: string) {
  return squash(own)
    .split(/(?<=[.!?…])\s+/u)
    .filter((sentence) => words(sentence).length >= 4);
}

const UNEXPECTED = [
  (s: string) =>
    `Opisujesz: „${s}”. Jaką decyzję podjąłeś/aś tu samodzielnie i co zdecydowałeś/aś się odrzucić?`,
  (s: string) => `Opisujesz: „${s}”. Co nie zadziałało za pierwszym razem i co wtedy zrobiłeś/aś?`,
  (s: string) =>
    `Opisujesz: „${s}”. Gdzie dokładnie kończyła się część tej pracy, za którą odpowiadałeś/aś, i kto przejmował ją dalej?`,
];
const CHECKABLE = [
  (s: string) =>
    `Opisujesz: „${s}”. Z kim pracowałeś/aś nad tym i co konkretnie od tej osoby dostałeś/aś?`,
  (s: string) => `Opisujesz: „${s}”. Co z tej pracy przekazałeś/aś dalej, komu i w jakiej formie?`,
];
const withTool = (name: string) =>
  `Wspominasz o ${name}. W jakim miejscu pracy go użyłeś/aś i kiedy to było?`;
/** Used when a quoted question fails the guard: no quote, so no number or name to check. */
const WITHOUT_QUOTE: Record<"unexpected" | "checkable", string> = {
  unexpected:
    "W opisie swojej części pracy: jaką decyzję podjąłeś/aś tu samodzielnie i co zdecydowałeś/aś się odrzucić?",
  checkable:
    "W opisie swojej części pracy: z kim pracowałeś/aś i co konkretnie przekazałeś/aś dalej, komu i w jakiej formie?",
};

/** Deterministic, local stand-in for the model. Questions quote the candidate's own words. */
export function proposeLocalQuestions(own: string): QuestionDraft[] {
  const text = squash(own);
  const sentences = sentencesOf(text);
  const leads = sentences.filter((sentence) => PAST_FIRST_PERSON.test(sentence));
  const pool = [...leads, ...sentences.filter((sentence) => !leads.includes(sentence))];
  // snippet() cuts at word boundaries, so a quote never ends inside a number or a name.
  const quote = (index: number) => snippet(pool.length ? pool[index % pool.length] : text);
  const seed = hash(text);
  const count = text.length >= VOICE_LONG_ANSWER_LENGTH ? 3 : 2;
  const tools = namesIn(text);
  const checkable = (): string =>
    tools.length && seed % 2 === 0
      ? withTool(tools[seed % tools.length])
      : CHECKABLE[seed % CHECKABLE.length](quote(1));
  const questions: QuestionDraft[] = [
    { kind: "unexpected", text: UNEXPECTED[seed % UNEXPECTED.length](quote(0)) },
    { kind: "checkable", text: checkable() },
  ];
  if (count === 3)
    questions.push({
      kind: "unexpected",
      text: UNEXPECTED[(seed + 1) % UNEXPECTED.length](quote(2)),
    });
  // Never return fewer questions: a question that fails the guard is asked without the quote.
  return questions.map((q) =>
    checkQuestion(text, q.text)
      ? q
      : { ...q, text: WITHOUT_QUOTE[q.kind === "checkable" ? "checkable" : "unexpected"] },
  );
}

const CLARIFICATIONS: Record<VoiceQuestionKind, string> = {
  unexpected:
    "Pytanie dotyczy jednej sytuacji z pracy, którą opisałeś/aś. Wybierz tę, którą pamiętasz najlepiej, i opowiedz o niej własnymi słowami. Nie ma jednej właściwej odpowiedzi.",
  checkable:
    "Pytanie prosi o szczegóły, które ktoś mógłby sprawdzić, na przykład osobę, narzędzie, termin albo to, co komu przekazałeś/aś. Podaj tyle, ile pamiętasz.",
  followup:
    "Pytanie prosi o jeden konkretny przykład z Twojej poprzedniej odpowiedzi. Wybierz jeden i opisz go dokładniej.",
};

export const localQuestionModel: QuestionModel = {
  async propose(own) {
    return proposeLocalQuestions(own);
  },
  async followUp(_question, acceptedText) {
    if (!isGenericAnswer(acceptedText)) return null;
    const quoted = snippet(acceptedText);
    return {
      kind: "followup",
      text: isToolList(acceptedText)
        ? `Wymieniasz: „${quoted}”. Wybierz jedno z tych narzędzi i opisz, do czego dokładnie go użyłeś/aś i kiedy.`
        : `Powiedziałeś/aś: „${quoted}”. Podaj jeden konkretny przykład: co dokładnie zrobiłeś/aś, kiedy i z kim?`,
    };
  },
  async clarify(question) {
    return CLARIFICATIONS[question.kind];
  },
};

const validDraft = (source: string, draft: QuestionDraft) =>
  typeof draft?.text === "string" &&
  draft.text.trim().length >= 10 &&
  draft.text.length <= 800 &&
  ["unexpected", "checkable", "followup"].includes(draft.kind) &&
  checkQuestion(source, draft.text);

/** Uses the model, but falls back to the local questions when its output fails the guard. */
export async function proposeQuestions(model: QuestionModel, own: string) {
  try {
    const drafts = await model.propose(own);
    if (
      drafts.length >= 2 &&
      drafts.length <= 3 &&
      drafts.every((d) => d.kind !== "followup" && validDraft(own, d))
    )
      return drafts.map((d) => ({ ...d, text: d.text.trim() }));
  } catch {
    // fall through to the local questions
  }
  return proposeLocalQuestions(own);
}
/** The follow-up is written only from the accepted answer; a failing result means no follow-up. */
export async function proposeFollowUp(
  model: QuestionModel,
  question: QuestionDraft,
  acceptedText: string,
) {
  if (!isGenericAnswer(acceptedText)) return null;
  try {
    const draft = await model.followUp(question, acceptedText);
    if (draft && draft.kind === "followup" && validDraft(acceptedText, draft))
      return { ...draft, text: draft.text.trim() };
  } catch {
    // fall through to the local follow-up
  }
  const local = await localQuestionModel.followUp(question, acceptedText);
  return local && validDraft(acceptedText, local) ? local : null;
}
export async function clarifyQuestion(model: QuestionModel, question: QuestionDraft) {
  try {
    const text = (await model.clarify(question)).trim();
    if (text.length >= 10 && text.length <= 600) return text;
  } catch {
    // fall through to the local clarification
  }
  return CLARIFICATIONS[question.kind];
}
