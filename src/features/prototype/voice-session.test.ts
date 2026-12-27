import { describe, expect, it } from "vitest";
import {
  acceptAttempt,
  acceptedText,
  appendFollowUp,
  attemptsLeft,
  canAddFollowUp,
  clearUnavailable,
  correctedShare,
  editAttempt,
  isVoiceComplete,
  markUnavailable,
  nextQuestion,
  recordAttempt,
  requestClarification,
  startSession,
} from "./voice-session";
import { voiceSessionSchema } from "./voice-schema";

const now = "2026-11-03T10:00:00.000Z";
let counter = 0;
const ids = () => `q${++counter}`;
const take = (n: number, heard = "Wybrałem indeks wektorowy") => ({
  at: now,
  durationMs: 3000,
  audioId: `audio-${n}`,
  heard,
});
function fresh() {
  counter = 0;
  return startSession(
    "  Zaprojektowałem indeks.  ",
    [
      { kind: "unexpected", text: "Opisujesz: „Zaprojektowałem indeks”. Co odrzuciłeś/aś?" },
      { kind: "checkable", text: "Z kim pracowałeś/aś nad indeksem i kiedy?" },
    ],
    now,
    ids,
  );
}

describe("voice session", () => {
  it("starts with the questions and a trimmed snapshot of the own-work text", () => {
    const session = fresh();
    expect(session.basedOn).toBe("Zaprojektowałem indeks.");
    expect(session.questions.map((q) => q.id)).toEqual(["q1", "q2"]);
    expect(voiceSessionSchema.safeParse(session).success).toBe(true);
    expect(isVoiceComplete(session)).toBe(false);
    expect(nextQuestion(session)?.id).toBe("q1");
  });
  it("allows three attempts per question and no more", () => {
    let session = fresh();
    for (let n = 1; n <= 3; n++) session = recordAttempt(session, "q1", take(n));
    expect(attemptsLeft(session.questions[0])).toBe(0);
    expect(() => recordAttempt(session, "q1", take(4))).toThrow("Wykorzystano");
    expect(session.questions[0].attempts.map((a) => a.n)).toEqual([1, 2, 3]);
  });
  it("lets the candidate correct words and ask for a clarification without losing an attempt", () => {
    let session = recordAttempt(fresh(), "q1", take(1, "Użyłem rag i embedingi"));
    session = editAttempt(session, "q1", 1, "Użyłem RAG i embeddingi");
    session = requestClarification(session, "q1");
    const question = session.questions[0];
    expect(attemptsLeft(question)).toBe(2);
    expect(question.attempts[0].heard).toBe("Użyłem rag i embedingi");
    expect(question.attempts[0].text).toBe("Użyłem RAG i embeddingi");
    expect(question.clarifications).toBe(1);
    expect(correctedShare(question.attempts[0])).toBeGreaterThan(0);
    expect(correctedShare({ heard: "to samo", text: "to samo" })).toBe(0);
  });
  it("freezes an accepted answer and labels it", () => {
    let session = recordAttempt(fresh(), "q1", take(1, "Nie pamiętam tego szczegółu"));
    session = acceptAttempt(session, "q1", 1);
    expect(session.questions[0].outcome).toBe("forgotten");
    expect(acceptedText(session.questions[0])).toBe("Nie pamiętam tego szczegółu");
    expect(() => editAttempt(session, "q1", 1, "Zmiana")).toThrow("Przyjętej");
    expect(() => recordAttempt(session, "q1", take(2))).toThrow("przyjęta");
  });
  it("completes only when every question is accepted", () => {
    let session = fresh();
    for (const id of ["q1", "q2"]) {
      session = recordAttempt(session, id, take(1));
      expect(isVoiceComplete(session)).toBe(id === "q2" ? false : false);
      session = acceptAttempt(session, id, 1);
    }
    expect(isVoiceComplete(session)).toBe(true);
  });
  it("adds at most one follow-up per question, directly after it, never to a follow-up", () => {
    let session = fresh();
    expect(canAddFollowUp(session, session.questions[0])).toBe(true);
    session = appendFollowUp(
      session,
      "q1",
      { kind: "followup", text: "Podaj jeden konkretny przykład z tej odpowiedzi." },
      "q3",
    );
    expect(session.questions.map((q) => q.id)).toEqual(["q1", "q3", "q2"]);
    expect(session.questions[1].parentId).toBe("q1");
    expect(canAddFollowUp(session, session.questions[0])).toBe(false);
    expect(canAddFollowUp(session, session.questions[1])).toBe(false);
    expect(() =>
      appendFollowUp(session, "q1", { kind: "followup", text: "Jeszcze jedno pytanie?????" }, "q4"),
    ).toThrow("uzupełniające");
    expect(voiceSessionSchema.safeParse(session).success).toBe(true);
  });
  it("marks and clears the unavailable state", () => {
    const marked = markUnavailable(fresh(), "permission_denied", now);
    expect(marked.unavailable?.reason).toBe("permission_denied");
    expect(clearUnavailable(marked).unavailable).toBeUndefined();
  });
});
