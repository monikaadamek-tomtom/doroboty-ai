import { describe, expect, it } from "vitest";
import {
  checkQuestion,
  classifyAnswer,
  clarifyQuestion,
  isGenericAnswer,
  localQuestionModel,
  proposeFollowUp,
  proposeLocalQuestions,
  proposeQuestions,
  type QuestionModel,
} from "./followup-questions";

const short =
  "Zaprojektowałem indeks wyszukiwania w Elasticsearch. Napisałem import dokumentów z systemu klienta.";
const long = `${short} Przeniosłem konfigurację ze środowiska testowego na produkcję. Poprowadziłem przegląd kodu z zespołem platformy i opisałem ograniczenia rozwiązania w dokumentacji technicznej dla kolejnych osób, które będą rozwijać ten system po nas.`;

describe("question proposals", () => {
  it("asks two questions for a short description and three for a long one", () => {
    expect(short.length).toBeLessThan(300);
    expect(proposeLocalQuestions(short)).toHaveLength(2);
    expect(long.length).toBeGreaterThanOrEqual(300);
    expect(proposeLocalQuestions(long)).toHaveLength(3);
  });
  it("mixes unexpected and checkable questions and is repeatable", () => {
    const questions = proposeLocalQuestions(long);
    expect(questions.map((q) => q.kind)).toEqual(["unexpected", "checkable", "unexpected"]);
    expect(proposeLocalQuestions(long)).toEqual(questions);
  });
  it("never loses a question to its own guard, whatever the wording", () => {
    for (let i = 0; i < 60; i++) {
      const own = `Zaprojektowałem indeks wyszukiwania w wersji ${"x".repeat(i)} dla klienta.`;
      const questions = proposeLocalQuestions(own);
      expect(questions.map((q) => q.kind)).toEqual(["unexpected", "checkable"]);
      const longer = proposeLocalQuestions(`${own} ${long}`);
      expect(longer).toHaveLength(3);
    }
  });
  it("builds every question from the candidate's own words", () => {
    for (const q of proposeLocalQuestions(long)) {
      expect(checkQuestion(long, q.text)).toBe(true);
      expect(q.text).toMatch(/Opisujesz: „|Wspominasz o /);
    }
  });
  it("guards model output: new numbers and new names are rejected", () => {
    expect(checkQuestion(short, "Czy w tym projekcie osiągnąłeś 40% oszczędności?")).toBe(false);
    expect(checkQuestion(short, "Dlaczego wybrałeś Kubernetes zamiast Elasticsearch?")).toBe(false);
    expect(checkQuestion(short, "Dlaczego wybrałeś Elasticsearch?")).toBe(true);
  });
  it("falls back to local questions when the model breaks the guard or fails", async () => {
    const rogue: QuestionModel = {
      ...localQuestionModel,
      propose: async () => [
        { kind: "unexpected", text: "Jak uzyskałeś 90% poprawy w Snowflake?" },
        { kind: "checkable", text: "Kto z Google ci pomagał przy tym projekcie?" },
      ],
    };
    expect(await proposeQuestions(rogue, short)).toEqual(proposeLocalQuestions(short));
    const broken: QuestionModel = {
      ...localQuestionModel,
      propose: async () => {
        throw new Error("offline");
      },
    };
    expect(await proposeQuestions(broken, short)).toEqual(proposeLocalQuestions(short));
  });
});

describe("follow-up question", () => {
  const specific =
    "W marcu 2025 pracowałem z Anną z zespołu platformy. Dostałem od niej dostęp do klastra i przekazałem jej plik z konfiguracją indeksu po trzech tygodniach testów.";
  it("is written only from an accepted generic answer", async () => {
    const generic = "Używałem Elasticsearch, Pythona i Dockera";
    expect(isGenericAnswer(generic)).toBe(true);
    const q = await proposeFollowUp(localQuestionModel, { kind: "checkable", text: "x" }, generic);
    expect(q?.kind).toBe("followup");
    expect(q?.text).toContain("Używałem Elasticsearch, Pythona i Dockera");
    expect(checkQuestion(generic, q!.text)).toBe(true);
  });
  it("asks nothing after a specific answer", async () => {
    expect(isGenericAnswer(specific)).toBe(false);
    expect(
      await proposeFollowUp(localQuestionModel, { kind: "checkable", text: "x" }, specific),
    ).toBeNull();
  });
  it("treats a vague short answer as generic", () => {
    expect(isGenericAnswer("Robiłem to razem z zespołem i wszystko działało dobrze")).toBe(true);
  });
  it("does not ask follow-ups after declined or forgotten answers", async () => {
    for (const text of ["Nie mogę powiedzieć, to dane poufne.", "Nie pamiętam tego."]) {
      expect(isGenericAnswer(text)).toBe(false);
      expect(
        await proposeFollowUp(localQuestionModel, { kind: "unexpected", text: "x" }, text),
      ).toBeNull();
    }
  });
});

describe("answer labels and clarifications", () => {
  it("labels the decline phrases offered in the form and their plain variants", () => {
    for (const text of [
      "Nie mogę powiedzieć, dane poufne",
      "Nie mogę powiedzieć, to dane poufne.",
      "Nie, nie mogę tego powiedzieć.",
      "Nie mogę o tym mówić.",
      "To są dane poufne.",
      "Dane poufne.",
    ])
      expect(classifyAnswer(text), text).toBe("confidential");
    for (const text of [
      "Nie pamiętam.",
      "Niestety nie pamiętam tego szczegółu",
      "Przepraszam, nie pamiętam tego.",
      "Nie przypominam sobie.",
    ])
      expect(classifyAnswer(text), text).toBe("forgotten");
  });
  it("labels an answer with both declines once, confidentiality first", () => {
    expect(classifyAnswer("Nie pamiętam i nie mogę tego powiedzieć.")).toBe("confidential");
    expect(classifyAnswer("Nie pamiętam, a nie mogę o tym mówić.")).toBe("confidential");
  });
  it("never labels an answer that says anything beyond the offered phrases", () => {
    for (const text of [
      specificAnswerWithWord(),
      // Work descriptions that mention confidential data, forgetting or "nie mogę".
      "Zaprojektowałem szyfrowanie danych poufnych klienta i sam napisałem moduł kluczy w Go.",
      "Szyfrowanie danych poufnych",
      "Odpowiadam za moduł kluczy w Go, a dane są poufne.",
      "Migracja do Go, to było poufne.",
      "Prowadzę zespół, nie mogę powiedzieć więcej.",
      "Zapomniałem o testach, więc dopisałem je po wdrożeniu",
      "Nie pamiętam, chyba Jenkins.",
      "Testowanie mogę pokazać.",
      "Nie mogę się zalogować do Jiry.",
      // Negations: the work was not confidential.
      "To nie było poufne.",
      "Dane nie są poufne.",
      "Nie, to nie są dane poufne.",
      "Nic poufnego.",
      // Declines in the candidate's own words stay answers; the recruiter reads the transcript.
      "Nie mogę o tym mówić, podpisałem NDA.",
      "Nie mogę sobie przypomnieć.",
    ])
      expect(classifyAnswer(text), text).toBe("answered");
  });
  it("always writes two questions that pass the guard, even when a quote would cut a number", () => {
    // Only three-word sentences, so the quote comes from the whole text; a long number sits
    // around the 160th character, where the former quote was cut.
    const own = `${"Samodzielnie przetestowałam integracje. ".repeat(3)}Przeniosłam ${"1234567890".repeat(4)} rekordów.`;
    const questions = proposeLocalQuestions(own);
    expect(questions).toHaveLength(2);
    for (const question of questions) expect(checkQuestion(own, question.text)).toBe(true);
  });
  it("still asks a follow-up after a short substantive answer with such a word", () => {
    expect(isGenericAnswer("Zapomniałem o testach, więc dopisałem je po wdrożeniu")).toBe(true);
  });
  it("clarifies by question kind without echoing an answer", async () => {
    for (const kind of ["unexpected", "checkable", "followup"] as const) {
      const text = await clarifyQuestion(localQuestionModel, { kind, text: "Pytanie testowe?" });
      expect(text.length).toBeGreaterThan(20);
      expect(text).not.toMatch(/\d/);
    }
  });
});

function specificAnswerWithWord() {
  return `${"Pracowałem nad migracją danych z zespołem i klientem przez wiele tygodni. ".repeat(3)}Część informacji była poufna, ale zakres mojej pracy obejmował konfigurację i testy.`;
}
