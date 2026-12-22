import { classifyAnswer, type QuestionDraft } from "./followup-questions";
import { diffTokens, tokenize } from "./style-assistant";
import {
  VOICE_MAX_ATTEMPTS,
  VOICE_MAX_QUESTIONS,
  isVoiceComplete,
  type VoiceAttempt,
  type VoiceQuestion,
  type VoiceSession,
  type VoiceUnavailableReason,
} from "./voice-schema";

export { isVoiceComplete };
export type NewAttempt = Pick<VoiceAttempt, "at" | "durationMs" | "audioId" | "heard">;

function fail(message: string): never {
  throw new Error(message);
}
function update(
  session: VoiceSession,
  questionId: string,
  change: (q: VoiceQuestion) => VoiceQuestion,
) {
  if (!session.questions.some((q) => q.id === questionId)) fail("Nie znaleziono pytania.");
  return {
    ...session,
    questions: session.questions.map((q) => (q.id === questionId ? change(q) : q)),
  };
}
const question = (draft: QuestionDraft, id: string, parentId?: string): VoiceQuestion => ({
  id,
  kind: draft.kind,
  text: draft.text,
  ...(parentId ? { parentId } : {}),
  clarifications: 0,
  attempts: [],
});

export function startSession(
  own: string,
  drafts: QuestionDraft[],
  now: string,
  ids: () => string,
): VoiceSession {
  return {
    basedOn: own.trim(),
    startedAt: now,
    noticeAckAt: now,
    questions: drafts.map((draft) => question(draft, ids())),
  };
}
export const attemptsLeft = (q: VoiceQuestion) => VOICE_MAX_ATTEMPTS - q.attempts.length;
export const isAccepted = (q: VoiceQuestion) => q.acceptedAttempt !== undefined;
export const acceptedText = (q: VoiceQuestion) =>
  q.attempts.find((a) => a.n === q.acceptedAttempt)?.text;

/** Adds a recording. Corrections and clarifications never reach this function, so they cost nothing. */
export function recordAttempt(session: VoiceSession, questionId: string, attempt: NewAttempt) {
  return update(session, questionId, (q) => {
    if (isAccepted(q)) fail("Ta odpowiedź została już przyjęta.");
    if (attemptsLeft(q) <= 0) fail("Wykorzystano wszystkie próby.");
    return {
      ...q,
      attempts: [...q.attempts, { ...attempt, n: q.attempts.length + 1, text: attempt.heard }],
    };
  });
}
/** The candidate corrects recognized words; `heard` stays untouched. */
export function editAttempt(session: VoiceSession, questionId: string, n: number, text: string) {
  return update(session, questionId, (q) => {
    if (isAccepted(q)) fail("Przyjętej odpowiedzi nie można zmienić.");
    if (!q.attempts.some((a) => a.n === n)) fail("Nie znaleziono próby.");
    if (!text.trim()) fail("Transkrypcja nie może być pusta.");
    return { ...q, attempts: q.attempts.map((a) => (a.n === n ? { ...a, text: text.trim() } : a)) };
  });
}
export function acceptAttempt(session: VoiceSession, questionId: string, n: number) {
  return update(session, questionId, (q) => {
    const attempt = q.attempts.find((a) => a.n === n);
    if (!attempt) return fail("Nie znaleziono próby.");
    return { ...q, acceptedAttempt: n, outcome: classifyAnswer(attempt.text) };
  });
}
export const canAddFollowUp = (session: VoiceSession, parent: VoiceQuestion) =>
  parent.kind !== "followup" &&
  session.questions.length < VOICE_MAX_QUESTIONS &&
  !session.questions.some((q) => q.parentId === parent.id);
/** Inserts the follow-up right after its parent; at most one per question. */
export function appendFollowUp(
  session: VoiceSession,
  parentId: string,
  draft: QuestionDraft,
  id: string,
): VoiceSession {
  const index = session.questions.findIndex((q) => q.id === parentId);
  if (index < 0) return fail("Nie znaleziono pytania.");
  if (!canAddFollowUp(session, session.questions[index]))
    return fail("Nie można dodać kolejnego pytania uzupełniającego.");
  const questions = [...session.questions];
  questions.splice(index + 1, 0, question({ ...draft, kind: "followup" }, id, parentId));
  return { ...session, questions };
}
export function requestClarification(session: VoiceSession, questionId: string) {
  return update(session, questionId, (q) => ({ ...q, clarifications: q.clarifications + 1 }));
}
export function markUnavailable(session: VoiceSession, reason: VoiceUnavailableReason, at: string) {
  return { ...session, unavailable: { reason, at } };
}
export function clearUnavailable(session: VoiceSession): VoiceSession {
  const { unavailable: _removed, ...rest } = session;
  void _removed;
  return rest;
}
export const nextQuestion = (session: VoiceSession) =>
  session.questions.find((q) => !isAccepted(q));

/** Share of words the candidate changed after recognition, 0..1. */
export function correctedShare(attempt: Pick<VoiceAttempt, "heard" | "text">): number {
  if (attempt.heard === attempt.text) return 0;
  const words = (value: string) => tokenize(value).filter((token) => /[\p{L}\p{N}]/u.test(token));
  const heard = words(attempt.heard);
  const ops = diffTokens(heard, words(attempt.text));
  const deleted = ops.filter((op) => op.kind === "delete").length;
  const inserted = ops.filter((op) => op.kind === "insert").length;
  return Math.min(1, Math.max(deleted, inserted) / Math.max(1, heard.length));
}
