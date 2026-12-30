import { z } from "zod";
import marketplace from "./data/marketplace.json" with { type: "json" };
import people from "./data/people.json" with { type: "json" };
import type { JobWithCompany } from "@/features/jobs/types";
import {
  isVoiceComplete,
  sessionEventSchema,
  sessionEventTypes,
  voiceAudioIds,
  voiceSessionSchema,
  type SessionEventType,
  type VoiceSession,
} from "./voice-schema";

const id = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/);
const shortText = z.string().trim().min(1).max(200);
const text = z.string().trim().max(12000);
export const MIN_APPLICATION_ANSWER_LENGTH = 20;
export const MIN_SCOPE_FIELD_LENGTH = 20;
export const DEFAULT_APPLICATION_QUESTION =
  "Opisz jeden projekt, w którym robiłeś/aś coś podobnego do tej roli. Zaznacz, co zrobiłeś/aś sam/a, a co robili inni.";
export const scopeFields = ["own", "others", "impact"] as const;
export type ScopeField = (typeof scopeFields)[number];
export type ScopeFields = Record<ScopeField, string>;
const EVIDENCE_URL = /^https?:\/\/[^\s/$.?#][^\s]*$/i;
export const isEvidenceUrl = (value: string) =>
  value.trim() === "" || EVIDENCE_URL.test(value.trim());
const evidenceUrl = z
  .string()
  .trim()
  .max(500)
  .refine(isEvidenceUrl, { message: "Podaj adres zaczynający się od http:// lub https://" });
const scopeText = text.pipe(z.string().min(MIN_SCOPE_FIELD_LENGTH));
export const scopeSchema = z.object({
  question: text.min(10),
  own: scopeText,
  others: scopeText,
  impact: scopeText,
  evidenceUrl: evidenceUrl.optional(),
});
export const scopeDraftSchema = z.object({
  own: text,
  others: text,
  impact: text,
  evidenceUrl: z.string().max(500),
});
export type Scope = z.infer<typeof scopeSchema>;
export type ScopeDraft = z.infer<typeof scopeDraftSchema>;
const companySchema = z.object({
  id,
  slug: id,
  name: shortText,
  summary: text,
  description: text,
  websiteUrl: z.string().max(500),
  location: shortText,
  sizeLabel: shortText,
  logoUrl: z
    .string()
    .regex(/^\/(?!\/)/)
    .optional(),
});
export const jobSchema = z
  .object({
    id,
    slug: id,
    companyId: id,
    title: shortText,
    summary: text.min(10),
    description: text.min(30),
    category: z.enum(["build", "apply", "lead"]),
    function: z.enum(["product", "engineering", "data", "design", "marketing", "operations"]),
    remoteStatus: z.enum(["onsite", "hybrid", "remote"]),
    locations: z.array(shortText).min(1).max(10),
    coordinates: z
      .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
      .optional(),
    seniority: z.enum(["junior", "mid", "senior", "lead"]),
    contract: z.enum(["employment", "b2b", "mandate"]),
    salaryMin: z.number().nonnegative().optional(),
    salaryMax: z.number().nonnegative().optional(),
    salaryCurrency: z.enum(["PLN", "EUR"]).optional(),
    salaryPeriod: z.enum(["month", "year"]).optional(),
    salaryKind: z.enum(["gross", "net"]).optional(),
    publicationStatus: z.enum(["draft", "review", "published", "hidden", "expired", "archived"]),
    publishedAt: z.iso.datetime(),
    expiryAt: z.iso.datetime(),
    verificationStatus: z.enum(["unverified", "editorial", "employer_verified"]),
    sourceBrief: text.optional(),
    generatedDescription: text.optional(),
    applicationQuestion: text.optional(),
  })
  .refine(
    (job) =>
      job.salaryMin === undefined || job.salaryMax === undefined || job.salaryMin <= job.salaryMax,
    { path: ["salaryMax"], message: "Salary maximum must not be below minimum" },
  );
export const profileSchema = z.object({
  name: shortText,
  headline: shortText,
  bio: text,
  location: shortText,
});
const personSchema = profileSchema.extend({
  id,
  role: z.enum(["candidate", "employer", "operator"]),
  companyId: id.optional(),
  cv: text,
  exampleScore: z.number().int().min(0).max(100),
  exampleSummary: text,
});
export const stages = [
  "submitted",
  "reviewed",
  "interview_invited",
  "first_conversation_held",
  "continued",
  "rejected",
  "withdrawn",
  "hired",
] as const;
export type Stage = (typeof stages)[number];
export const stageLabels: Record<Stage, string> = {
  submitted: "Aplikacja wysłana",
  reviewed: "W przeglądzie",
  interview_invited: "Zaproszenie na rozmowę",
  first_conversation_held: "Pierwsza rozmowa odbyta",
  continued: "Kolejny etap",
  rejected: "Proces zakończony",
  withdrawn: "Wycofana",
  hired: "Zatrudnienie",
};
export const nextStages: Record<Stage, Stage[]> = {
  submitted: ["reviewed", "rejected"],
  reviewed: ["interview_invited", "rejected"],
  interview_invited: ["first_conversation_held", "rejected"],
  first_conversation_held: ["continued", "rejected"],
  continued: ["hired", "rejected"],
  rejected: [],
  withdrawn: [],
  hired: [],
};
const applicationSchema = z
  .object({
    id,
    candidateId: id,
    jobId: id,
    companyId: id,
    jobTitle: shortText,
    candidateName: shortText,
    cv: text.min(20),
    // Legacy free-text answer. Applications sent with the scope form keep it empty, or keep the
    // answer of a resumed legacy draft, which is preserved but not rendered next to the scope.
    answer: text,
    scope: scopeSchema.optional(),
    // Snapshot of the voice follow-up; absent on applications sent before the step existed.
    voice: voiceSessionSchema.optional(),
    sourceNotes: text,
    generatedAnswer: text,
    score: z.number().int().min(0).max(100),
    summary: text,
    stage: z.enum(stages),
    events: z
      .array(z.object({ stage: z.enum(stages), at: z.iso.datetime(), note: text }))
      .min(1)
      .max(30),
  })
  .refine(
    (application) =>
      application.scope !== undefined || application.answer.length >= MIN_APPLICATION_ANSWER_LENGTH,
    { path: ["scope"], message: "Aplikacja wymaga zakresu pracy albo dawnej odpowiedzi" },
  );
const draftSchema = z.object({
  candidateId: id,
  jobId: id,
  notes: text,
  generated: text,
  answer: text,
  scope: scopeDraftSchema.optional(),
  voice: voiceSessionSchema.optional(),
});
export function applicationQuestion(job: { applicationQuestion?: string }) {
  return job.applicationQuestion?.trim() || DEFAULT_APPLICATION_QUESTION;
}
export const stateSchema = z
  .object({
    version: z.literal(1),
    activePersonId: id.nullable(),
    companies: z.array(companySchema).min(1).max(200),
    jobs: z.array(jobSchema).min(1).max(1000),
    people: z.array(personSchema).min(1).max(100),
    applications: z.array(applicationSchema).max(2000),
    saved: z.array(z.object({ candidateId: id, jobId: id })).max(5000),
    drafts: z.array(draftSchema).max(1000),
    // Session data for the facilitator; contains no candidate text.
    sessionEvents: z.array(sessionEventSchema).max(500).default([]),
  })
  .superRefine((s, ctx) => {
    const problem = (message: string) => ctx.addIssue({ code: "custom", message });
    for (const list of [s.companies, s.jobs, s.people, s.applications]) {
      if (new Set(list.map((x) => x.id)).size !== list.length) problem("Duplicate identifiers");
    }
    if (
      new Set(s.jobs.map((x) => x.slug)).size !== s.jobs.length ||
      new Set(s.companies.map((x) => x.slug)).size !== s.companies.length
    )
      problem("Duplicate slugs");
    const companyIds = new Set(s.companies.map((x) => x.id));
    const jobs = new Map(s.jobs.map((x) => [x.id, x]));
    const candidates = new Set(s.people.filter((x) => x.role === "candidate").map((x) => x.id));
    if (s.activePersonId !== null && !s.people.some((x) => x.id === s.activePersonId))
      problem("Unknown active person");
    for (const p of s.people)
      if (p.role === "employer" && (!p.companyId || !companyIds.has(p.companyId)))
        problem("Unknown employer company");
    for (const j of s.jobs) if (!companyIds.has(j.companyId)) problem("Unknown job company");
    const keys = new Set<string>();
    for (const a of s.applications) {
      const key = `${a.candidateId}:${a.jobId}`;
      if (
        !candidates.has(a.candidateId) ||
        jobs.get(a.jobId)?.companyId !== a.companyId ||
        keys.has(key)
      )
        problem("Invalid application reference");
      keys.add(key);
      if (a.events[0]?.stage !== "submitted" || a.events.at(-1)?.stage !== a.stage)
        problem("Invalid application history");
      for (let i = 1; i < a.events.length; i++) {
        const before = a.events[i - 1];
        const after = a.events[i];
        if (!(
          nextStages[before.stage].includes(after.stage) ||
          (after.stage === "withdrawn" &&
            !["hired", "rejected", "withdrawn"].includes(before.stage))
        ))
          problem("Invalid stage transition");
        if (after.at < before.at) problem("Invalid event order");
      }
    }
    for (const event of s.sessionEvents)
      if (!candidates.has(event.candidateId)) problem("Invalid session event reference");
    for (const list of [s.saved, s.drafts]) {
      const pairs = new Set<string>();
      for (const item of list) {
        const key = `${item.candidateId}:${item.jobId}`;
        if (!candidates.has(item.candidateId) || !jobs.has(item.jobId) || pairs.has(key))
          problem("Invalid candidate/job reference");
        pairs.add(key);
      }
    }
  });
export type State = z.infer<typeof stateSchema>;
export type Person = State["people"][number];
export type Application = State["applications"][number];
export type Action =
  | { type: "select_person"; id: string | null }
  | { type: "profile"; value: z.infer<typeof profileSchema> }
  | { type: "toggle_saved"; jobId: string }
  | {
      type: "draft";
      jobId: string;
      notes: string;
      generated: string;
      answer: string;
      scope: ScopeDraft;
    }
  | {
      type: "submit";
      jobId: string;
      notes: string;
      generated: string;
      answer: string;
      scope: ScopeDraft;
      consent: boolean;
    }
  | { type: "voice_session"; jobId: string; session: VoiceSession | null }
  | { type: "session_event"; jobId: string; event: SessionEventType }
  | { type: "stage"; applicationId: string; stage: Stage; note: string }
  | { type: "withdraw"; applicationId: string }
  | { type: "publish"; job: z.infer<typeof jobSchema> }
  | { type: "company"; name: string; description: string };

export function initialState(): State {
  const state = stateSchema.parse({
    version: 1,
    activePersonId: null,
    ...marketplace,
    people,
    applications: [],
    saved: [],
    drafts: [],
    sessionEvents: [],
  });
  const bob = state.people.find((x) => x.id === "candidate-marek")!;
  const job = state.jobs[0];
  state.applications.push({
    id: "application-example",
    candidateId: bob.id,
    jobId: job.id,
    companyId: job.companyId,
    jobTitle: job.title,
    candidateName: bob.name,
    cv: bob.cv,
    answer:
      "Pracowałem nad automatyzacją obsługi zgłoszeń. Poprowadziłem badania z użytkownikami i wdrożenie, które skróciło czas odpowiedzi o 25%. Chętnie opowiem o decyzjach i ograniczeniach tego projektu.",
    sourceNotes: "",
    generatedAnswer: "",
    score: bob.exampleScore,
    summary: bob.exampleSummary,
    stage: "submitted",
    events: [{ stage: "submitted", at: "2026-11-02T09:00:00.000Z", note: "" }],
  });
  return stateSchema.parse(state);
}
export function publishedJobs(state: State): JobWithCompany[] {
  return state.jobs
    .filter((x) => x.publicationStatus === "published")
    .map((job) => ({ ...job, company: state.companies.find((x) => x.id === job.companyId)! }))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
export function currentPerson(state: State) {
  return state.people.find((x) => x.id === state.activePersonId);
}
export function transition(
  state: State,
  action: Action,
  now = new Date().toISOString(),
  newId: string = crypto.randomUUID(),
): State {
  const s = structuredClone(state);
  const person = currentPerson(s);
  const fail = (message: string): never => {
    throw new Error(message);
  };
  const candidate = () => {
    if (person?.role !== "candidate") return fail("Wybierz profil kandydata.");
    return person;
  };
  const employer = () => {
    if (person?.role !== "employer") return fail("Wybierz profil pracodawcy.");
    return person;
  };
  if (action.type === "select_person") {
    if (action.id !== null && !s.people.some((x) => x.id === action.id))
      fail("Nie znaleziono osoby.");
    s.activePersonId = action.id;
  } else if (action.type === "profile")
    Object.assign(candidate(), profileSchema.parse(action.value));
  else if (action.type === "toggle_saved") {
    const p = candidate();
    if (!s.jobs.some((x) => x.id === action.jobId)) fail("Nie znaleziono oferty.");
    const index = s.saved.findIndex((x) => x.candidateId === p.id && x.jobId === action.jobId);
    if (index >= 0) s.saved.splice(index, 1);
    else s.saved.push({ candidateId: p.id, jobId: action.jobId });
  } else if (action.type === "draft") {
    const p = candidate();
    if (!s.jobs.some((x) => x.id === action.jobId)) fail("Nie znaleziono oferty.");
    const previous = s.drafts.find((x) => x.candidateId === p.id && x.jobId === action.jobId);
    // The voice follow-up is saved by its own action; keep it only while it still matches the text.
    const voice =
      previous?.voice && previous.voice.basedOn.trim() === action.scope.own.trim()
        ? previous.voice
        : undefined;
    const draft = draftSchema.parse({ candidateId: p.id, ...action, voice });
    s.drafts = s.drafts.filter((x) => !(x.candidateId === p.id && x.jobId === action.jobId));
    s.drafts.push(draft);
  } else if (action.type === "voice_session") {
    const p = candidate();
    if (!s.jobs.some((x) => x.id === action.jobId)) fail("Nie znaleziono oferty.");
    const session = action.session ? voiceSessionSchema.parse(action.session) : undefined;
    const previous = s.drafts.find((x) => x.candidateId === p.id && x.jobId === action.jobId);
    s.drafts = s.drafts.filter((x) => !(x.candidateId === p.id && x.jobId === action.jobId));
    s.drafts.push(
      draftSchema.parse({
        candidateId: p.id,
        jobId: action.jobId,
        notes: previous?.notes ?? "",
        generated: previous?.generated ?? "",
        answer: previous?.answer ?? "",
        scope: previous?.scope,
        voice: session,
      }),
    );
  } else if (action.type === "session_event") {
    const p = candidate();
    if (!s.jobs.some((x) => x.id === action.jobId)) fail("Nie znaleziono oferty.");
    if (!sessionEventTypes.includes(action.event)) fail("Nieznane zdarzenie sesji.");
    s.sessionEvents.push({
      id: newId,
      at: now,
      candidateId: p.id,
      jobId: action.jobId,
      type: action.event,
    });
    s.sessionEvents = s.sessionEvents.slice(-500);
  } else if (action.type === "submit") {
    const p = candidate();
    const job = s.jobs.find((x) => x.id === action.jobId && x.publicationStatus === "published");
    if (!job) return fail("Oferta nie jest dostępna.");
    if (!action.consent) fail("Zatwierdź treść i zgodę na przesłanie aplikacji.");
    if (s.applications.some((x) => x.candidateId === p.id && x.jobId === job.id))
      fail("Aplikacja na tę ofertę została już wysłana.");
    // The follow-up and a legacy answer come from the saved draft, never from the form action.
    const saved = s.drafts.find((x) => x.candidateId === p.id && x.jobId === job.id);
    const voice = saved?.voice;
    if (!voice || !(voice.unavailable || isVoiceComplete(voice)))
      fail("Ukończ dopytanie głosowe przed wysłaniem aplikacji.");
    if (voice!.basedOn.trim() !== action.scope.own.trim())
      fail("Opis „Co zrobiłem/am sam/a” zmienił się po dopytaniu. Zacznij dopytanie od nowa.");
    const evidence = action.scope.evidenceUrl.trim();
    // The question is snapshotted from the job, never taken from the form.
    const scope = scopeSchema.parse({
      question: applicationQuestion(job),
      own: action.scope.own,
      others: action.scope.others,
      impact: action.scope.impact,
      ...(evidence ? { evidenceUrl: evidence } : {}),
    });
    s.applications.push(
      applicationSchema.parse({
        id: newId,
        candidateId: p.id,
        jobId: job.id,
        companyId: job.companyId,
        jobTitle: job.title,
        candidateName: p.name,
        cv: p.cv,
        // A resumed legacy draft keeps its free-text answer; it is not rendered next to the scope.
        answer: saved?.answer ?? "",
        scope,
        voice,
        sourceNotes: action.notes,
        generatedAnswer: action.generated,
        score: p.exampleScore,
        summary: p.exampleSummary,
        stage: "submitted",
        events: [{ stage: "submitted", at: now, note: "" }],
      }),
    );
    s.drafts = s.drafts.filter((x) => !(x.candidateId === p.id && x.jobId === job.id));
  } else if (action.type === "stage" || action.type === "withdraw") {
    const application = s.applications.find((x) => x.id === action.applicationId);
    if (!application) return fail("Nie znaleziono aplikacji.");
    const stage = action.type === "withdraw" ? "withdrawn" : action.stage;
    if (action.type === "withdraw") {
      const p = candidate();
      if (
        application.candidateId !== p.id ||
        ["hired", "rejected", "withdrawn"].includes(application.stage)
      )
        fail("Nie można wycofać tej aplikacji.");
    } else {
      const p = employer();
      if (application.companyId !== p.companyId || !nextStages[application.stage].includes(stage))
        fail("Ta zmiana etapu nie jest dostępna.");
    }
    application.stage = stage;
    application.events.push({ stage, at: now, note: action.type === "stage" ? action.note : "" });
  } else if (action.type === "publish") {
    const p = employer();
    const job = jobSchema.parse(action.job);
    if (job.companyId !== p.companyId) fail("Wybierz ofertę własnej firmy.");
    const index = s.jobs.findIndex((x) => x.id === job.id);
    if (index >= 0) {
      if (s.jobs[index].companyId !== p.companyId) fail("Nie można zmienić tej oferty.");
      s.jobs[index] = job;
    } else s.jobs.unshift(job);
  } else if (action.type === "company") {
    const p = employer();
    Object.assign(
      s.companies.find((x) => x.id === p.companyId)!,
      { name: shortText.parse(action.name), description: text.parse(action.description) },
    );
  }
  return stateSchema.parse(s);
}

const CLOSED_STAGES: Stage[] = ["rejected", "withdrawn", "hired"];
/** Recordings are kept only while the recruitment for the job is open. */
export function recordingsRetained(
  state: State,
  application: { jobId: string; stage: Stage },
): boolean {
  const job = state.jobs.find((x) => x.id === application.jobId);
  return job?.publicationStatus === "published" && !CLOSED_STAGES.includes(application.stage);
}
export type StoredAudio = { id: string; at: number };
export const ORPHAN_AUDIO_GRACE_MS = 10 * 60 * 1000;
/**
 * Stored recordings to delete: those of closed recruitments and, after a grace period,
 * recordings that no draft or application refers to.
 */
export function purgeableAudioIds(state: State, stored: StoredAudio[], now = Date.now()): string[] {
  const keep = new Set<string>();
  const closed = new Set<string>();
  for (const application of state.applications)
    for (const audioId of voiceAudioIds(application.voice))
      (recordingsRetained(state, application) ? keep : closed).add(audioId);
  for (const draft of state.drafts) {
    const open = state.jobs.some(
      (x) => x.id === draft.jobId && x.publicationStatus === "published",
    );
    for (const audioId of voiceAudioIds(draft.voice)) (open ? keep : closed).add(audioId);
  }
  return stored
    .filter((item) =>
      closed.has(item.id) ? true : !keep.has(item.id) && now - item.at > ORPHAN_AUDIO_GRACE_MS,
    )
    .map((item) => item.id);
}
