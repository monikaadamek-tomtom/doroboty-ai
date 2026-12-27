import { z } from "zod";

export const VOICE_MAX_ATTEMPTS = 3;
export const VOICE_MAX_QUESTIONS = 6;
export const VOICE_MAX_DURATION_MS = 120_000;
export const VOICE_LONG_ANSWER_LENGTH = 300;

const id = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
const spoken = z.string().trim().max(4000);

export const voiceQuestionKinds = ["unexpected", "checkable", "followup"] as const;
export type VoiceQuestionKind = (typeof voiceQuestionKinds)[number];
export const voiceOutcomes = ["answered", "confidential", "forgotten"] as const;
export type VoiceOutcome = (typeof voiceOutcomes)[number];
export const voiceUnavailableReasons = [
  "no_microphone",
  "permission_denied",
  "no_speech_recognition",
  "recording_failed",
] as const;
export type VoiceUnavailableReason = (typeof voiceUnavailableReasons)[number];
export const sessionEventTypes = [...voiceUnavailableReasons, "empty_recognition"] as const;
export type SessionEventType = (typeof sessionEventTypes)[number];

export const voiceReasonLabels: Record<VoiceUnavailableReason, string> = {
  no_microphone: "brak mikrofonu",
  permission_denied: "brak zgody na mikrofon",
  no_speech_recognition: "przeglądarka nie rozpoznaje mowy",
  recording_failed: "nagrywanie nie powiodło się",
};
export const sessionEventLabels: Record<SessionEventType, string> = {
  ...voiceReasonLabels,
  empty_recognition: "nagranie bez rozpoznanej mowy",
};
export const voiceOutcomeLabels: Record<VoiceOutcome, string> = {
  answered: "Odpowiedź",
  confidential: "Kandydat nie może powiedzieć (dane poufne)",
  forgotten: "Kandydat nie pamięta",
};
export const voiceKindLabels: Record<VoiceQuestionKind, string> = {
  unexpected: "Pytanie o decyzję lub przebieg",
  checkable: "Pytanie o szczegóły do sprawdzenia",
  followup: "Pytanie uzupełniające",
};

export const voiceAttemptSchema = z.object({
  n: z.number().int().min(1).max(VOICE_MAX_ATTEMPTS),
  at: z.iso.datetime(),
  durationMs: z.number().int().min(0).max(VOICE_MAX_DURATION_MS),
  audioId: id,
  // Raw recognizer output; never changed after the recording.
  heard: spoken.min(1),
  // The candidate's corrected version of `heard`; equal to it when nothing was corrected.
  text: spoken.min(1),
});
export const voiceQuestionSchema = z
  .object({
    id,
    kind: z.enum(voiceQuestionKinds),
    text: z.string().trim().min(10).max(800),
    parentId: id.optional(),
    clarifications: z.number().int().min(0).max(50),
    attempts: z.array(voiceAttemptSchema).max(VOICE_MAX_ATTEMPTS),
    acceptedAttempt: z.number().int().min(1).max(VOICE_MAX_ATTEMPTS).optional(),
    outcome: z.enum(voiceOutcomes).optional(),
  })
  .refine(
    (q) =>
      q.attempts.every((a, i) => a.n === i + 1) &&
      (q.acceptedAttempt === undefined) === (q.outcome === undefined) &&
      (q.acceptedAttempt === undefined || q.acceptedAttempt <= q.attempts.length),
    { message: "Invalid voice question" },
  );
export const voiceSessionSchema = z
  .object({
    basedOn: z.string().trim().min(1).max(12000),
    startedAt: z.iso.datetime(),
    noticeAckAt: z.iso.datetime(),
    questions: z.array(voiceQuestionSchema).max(VOICE_MAX_QUESTIONS),
    unavailable: z
      .object({ reason: z.enum(voiceUnavailableReasons), at: z.iso.datetime() })
      .optional(),
  })
  .refine(
    (s) =>
      new Set(s.questions.map((q) => q.id)).size === s.questions.length &&
      s.questions.every(
        (q) =>
          q.parentId === undefined ||
          (q.kind === "followup" &&
            s.questions.some((p) => p.id === q.parentId && p.kind !== "followup")),
      ),
    { message: "Invalid voice session" },
  );
export const sessionEventSchema = z.object({
  id,
  at: z.iso.datetime(),
  candidateId: id,
  jobId: id,
  type: z.enum(sessionEventTypes),
});

export type VoiceAttempt = z.infer<typeof voiceAttemptSchema>;
export type VoiceQuestion = z.infer<typeof voiceQuestionSchema>;
export type VoiceSession = z.infer<typeof voiceSessionSchema>;
export type SessionEvent = z.infer<typeof sessionEventSchema>;

/** Every question has an accepted answer. */
export function isVoiceComplete(session: VoiceSession) {
  return (
    session.questions.length > 0 && session.questions.every((q) => q.acceptedAttempt !== undefined)
  );
}
export function voiceAudioIds(session: VoiceSession | undefined) {
  return session?.questions.flatMap((q) => q.attempts.map((a) => a.audioId)) ?? [];
}
