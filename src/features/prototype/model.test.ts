import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPLICATION_QUESTION,
  ORPHAN_AUDIO_GRACE_MS,
  initialState,
  purgeableAudioIds,
  transition,
  stateSchema,
  type State,
} from "./model";
import type { VoiceSession } from "./voice-schema";
const time = "2026-11-03T10:00:00.000Z";
const scope = {
  own: "Zaprojektowałem indeks wyszukiwania i napisałem import dokumentów.",
  others: "Zespół platformy utrzymywał infrastrukturę, klient dostarczył dokumenty.",
  impact: "Nie mierzyliśmy, bo wdrożenie ruszyło dopiero w grudniu.",
  evidenceUrl: "",
};
const answered = (n: number, audioId: string) => ({
  id: `question-${n}`,
  kind: n === 1 ? ("unexpected" as const) : ("checkable" as const),
  text: `Opisujesz indeks wyszukiwania. Pytanie numer ${n}?`,
  clarifications: 0,
  attempts: [
    {
      n: 1,
      at: time,
      durationMs: 4000,
      audioId,
      heard: "Wybrałem indeks wektorowy zamiast słownikowego",
      text: "Wybrałem indeks wektorowy zamiast słownikowego",
    },
  ],
  acceptedAttempt: 1,
  outcome: "answered" as const,
});
function voiceSession(own = scope.own): VoiceSession {
  return {
    basedOn: own,
    startedAt: time,
    noticeAckAt: time,
    questions: [answered(1, "audio-1"), answered(2, "audio-2")],
  };
}
function as(state: State, id: string) {
  return transition(state, { type: "select_person", id });
}
function withVoice(state: State, session: VoiceSession = voiceSession(), jobId = state.jobs[0].id) {
  return transition(state, { type: "voice_session", jobId, session }, time);
}
function submitted() {
  const s = withVoice(as(initialState(), "candidate-anna"));
  return transition(
    s,
    {
      type: "submit",
      jobId: s.jobs[0].id,
      notes: "Original notes",
      generated: "Generated copy",
      answer: "",
      scope,
      consent: true,
    },
    time,
    "application-anna",
  );
}
describe("coherent browser scenario", () => {
  it("requires approval and prevents duplicate applications", () => {
    const s = as(initialState(), "candidate-anna");
    const input = {
      type: "submit" as const,
      jobId: s.jobs[0].id,
      notes: "",
      generated: "",
      answer: "",
      scope,
      consent: false,
    };
    expect(() => transition(s, input, time)).toThrow("Zatwierdź");
    expect(() => transition(submitted(), { ...input, consent: true }, time)).toThrow("już wysłana");
    expect(s.applications).toHaveLength(1);
  });
  it("preserves approved sources while profile and notes evolve", () => {
    const s = submitted();
    const app = s.applications.at(-1)!;
    const changed = transition(s, {
      type: "profile",
      value: {
        name: "Updated Name",
        headline: "Updated Headline",
        bio: "Changed",
        location: "Wrocław",
      },
    });
    expect(changed.applications.at(-1)).toEqual(app);
    expect(app.candidateName).toBe("Anna Kowalska");
    expect(app.sourceNotes).toBe("Original notes");
    expect(app.generatedAnswer).toBe("Generated copy");
  });
  it("supports employer review through conversation and continuation without skipping stages", () => {
    let s = as(submitted(), "employer-brightlabs");
    expect(() =>
      transition(
        s,
        { type: "stage", applicationId: "application-anna", stage: "continued", note: "" },
        time,
      ),
    ).toThrow();
    for (const stage of [
      "reviewed",
      "interview_invited",
      "first_conversation_held",
      "continued",
      "hired",
    ] as const)
      s = transition(
        s,
        { type: "stage", applicationId: "application-anna", stage, note: "Employer note" },
        time,
      );
    expect(s.applications.at(-1)?.stage).toBe("hired");
    expect(s.applications.at(-1)?.events).toHaveLength(6);
  });
  it("rejects another employer’s stage writes and another candidate’s withdrawal", () => {
    expect(() =>
      transition(
        as(submitted(), "employer-northstar"),
        { type: "stage", applicationId: "application-anna", stage: "reviewed", note: "" },
        time,
      ),
    ).toThrow();
    expect(() =>
      transition(
        as(submitted(), "candidate-marek"),
        { type: "withdraw", applicationId: "application-anna" },
        time,
      ),
    ).toThrow();
  });
  it("makes withdrawal terminal and keeps drafts and saved jobs person-specific", () => {
    let s = submitted();
    s = transition(s, { type: "withdraw", applicationId: "application-anna" }, time);
    expect(() =>
      transition(
        as(s, "employer-brightlabs"),
        { type: "stage", applicationId: "application-anna", stage: "reviewed", note: "" },
        time,
      ),
    ).toThrow();
    s = transition(s, {
      type: "draft",
      jobId: s.jobs[1].id,
      notes: "Notes",
      generated: "Output",
      answer: "Edited",
      scope: { ...scope, own: "Szkic" },
    });
    s = transition(s, { type: "toggle_saved", jobId: s.jobs[1].id });
    expect(s.drafts[0].candidateId).toBe("candidate-anna");
    expect(s.saved[0].candidateId).toBe("candidate-anna");
  });
  it("validates broken references, duplicate submissions and invalid histories on import", () => {
    const s = submitted();
    s.applications.push({ ...s.applications.at(-1)!, id: "another-id" });
    expect(stateSchema.safeParse(s).success).toBe(false);
    const broken = submitted();
    broken.applications.at(-1)!.events.push({ stage: "hired", at: time, note: "" });
    broken.applications.at(-1)!.stage = "hired";
    expect(stateSchema.safeParse(broken).success).toBe(false);
    const unknown = initialState();
    unknown.jobs[0].companyId = "missing";
    expect(stateSchema.safeParse(unknown).success).toBe(false);
  });
  it("only publishes own-company jobs and keeps submitted job snapshots unchanged", () => {
    const state = as(submitted(), "employer-brightlabs");
    const updated = { ...state.jobs[0], title: "Updated public role" };
    const result = transition(state, { type: "publish", job: updated });
    expect(result.jobs[0].title).toBe("Updated public role");
    expect(result.applications.at(-1)?.jobTitle).toBe("AI Product Manager");
    expect(() =>
      transition(as(state, "employer-northstar"), { type: "publish", job: updated }),
    ).toThrow();
    expect(() =>
      transition(state, { type: "publish", job: { ...updated, salaryMin: 500, salaryMax: 1 } }),
    ).toThrow();
  });
  it("stores the three scope fields and snapshots the job question", () => {
    const s = withVoice(as(initialState(), "candidate-anna"));
    const job = {
      ...s.jobs[0],
      applicationQuestion: "Opisz wdrożenie wyszukiwania w dokumentach.",
    };
    s.jobs[0] = job;
    const sent = transition(
      s,
      {
        type: "submit",
        jobId: job.id,
        notes: "",
        generated: "",
        answer: "",
        scope: { ...scope, evidenceUrl: " https://example.com/projekt " },
        consent: true,
      },
      time,
      "application-anna",
    );
    const application = sent.applications.at(-1)!;
    expect(application.answer).toBe("");
    expect(application.scope).toEqual({
      question: "Opisz wdrożenie wyszukiwania w dokumentach.",
      own: scope.own,
      others: scope.others,
      impact: scope.impact,
      evidenceUrl: "https://example.com/projekt",
    });
    const edited = transition(as(sent, "employer-brightlabs"), {
      type: "publish",
      job: { ...job, applicationQuestion: "Nowe pytanie, które nie dotyczy starej aplikacji." },
    });
    expect(edited.applications.at(-1)?.scope?.question).toBe(
      "Opisz wdrożenie wyszukiwania w dokumentach.",
    );
  });
  it("falls back to the default question for jobs without one", () => {
    const s = withVoice(as(initialState(), "candidate-anna"));
    delete s.jobs[0].applicationQuestion;
    const sent = transition(
      s,
      {
        type: "submit",
        jobId: s.jobs[0].id,
        notes: "",
        generated: "",
        answer: "",
        scope,
        consent: true,
      },
      time,
      "application-anna",
    );
    expect(sent.applications.at(-1)?.scope?.question).toBe(DEFAULT_APPLICATION_QUESTION);
  });
  it("requires every scope field and a web address for the evidence link", () => {
    const s = withVoice(as(initialState(), "candidate-anna"));
    const base = {
      type: "submit" as const,
      jobId: s.jobs[0].id,
      notes: "",
      generated: "",
      answer: "",
      consent: true,
    };
    for (const field of ["own", "others", "impact"] as const)
      expect(() =>
        transition(s, { ...base, scope: { ...scope, [field]: "Za krótko." } }, time),
      ).toThrow();
    expect(() =>
      transition(s, { ...base, scope: { ...scope, evidenceUrl: "javascript:alert(1)" } }, time),
    ).toThrow();
  });
  it("keeps legacy applications and drafts that only have a free-text answer", () => {
    const state = initialState();
    const legacy = state.applications[0];
    expect(legacy.scope).toBeUndefined();
    expect(legacy.answer.length).toBeGreaterThan(20);
    expect(stateSchema.safeParse(state).success).toBe(true);
    const empty = structuredClone(state);
    empty.applications[0].answer = "";
    expect(stateSchema.safeParse(empty).success).toBe(false);
    const withDraft = structuredClone(state);
    withDraft.drafts.push({
      candidateId: "candidate-anna",
      jobId: withDraft.jobs[1].id,
      notes: "n",
      generated: "g",
      answer: "Dawny szkic odpowiedzi swobodnej.",
    });
    expect(stateSchema.safeParse(withDraft).success).toBe(true);
  });
  it("keeps the answer of a resumed legacy draft on the submitted application", () => {
    let s = as(initialState(), "candidate-anna");
    const jobId = s.jobs[0].id;
    s.drafts.push({
      candidateId: "candidate-anna",
      jobId,
      notes: "",
      generated: "",
      answer: "Dawny szkic odpowiedzi swobodnej.",
    });
    s = withVoice(s, voiceSession(), jobId);
    const sent = transition(
      s,
      {
        type: "submit",
        jobId,
        notes: "",
        generated: "",
        // The form action cannot replace the saved legacy answer.
        answer: "Inny tekst z formularza.",
        scope,
        consent: true,
      },
      time,
      "application-anna",
    );
    const application = sent.applications.at(-1)!;
    expect(application.answer).toBe("Dawny szkic odpowiedzi swobodnej.");
    expect(application.scope?.own).toBe(scope.own);
    expect(sent.drafts.some((d) => d.jobId === jobId && d.candidateId === "candidate-anna")).toBe(
      false,
    );
  });
  it("requires a finished voice follow-up, or an unavailable marker, before sending", () => {
    const anna = as(initialState(), "candidate-anna");
    const send = (state: State, own = scope.own) =>
      transition(
        state,
        {
          type: "submit",
          jobId: state.jobs[0].id,
          notes: "",
          generated: "",
          answer: "",
          scope: { ...scope, own },
          consent: true,
        },
        time,
        "application-anna",
      );
    expect(() => send(anna)).toThrow("dopytanie głosowe");
    const unanswered = voiceSession();
    delete unanswered.questions[1].acceptedAttempt;
    delete unanswered.questions[1].outcome;
    expect(() => send(withVoice(anna, unanswered))).toThrow("dopytanie głosowe");
    expect(() => send(withVoice(anna), scope.own + " Dopisek po dopytaniu.")).toThrow(
      "zmienił się",
    );
    const sent = send(withVoice(anna));
    expect(sent.applications.at(-1)?.voice?.questions).toHaveLength(2);
    expect(sent.drafts).toHaveLength(0);
    const unavailable = {
      ...unanswered,
      questions: [],
      unavailable: { reason: "permission_denied" as const, at: time },
    };
    const marked = send(withVoice(anna, unavailable));
    expect(marked.applications.at(-1)?.voice?.unavailable?.reason).toBe("permission_denied");
  });
  it("keeps the voice session in a draft only while the own-work text is unchanged", () => {
    const anna = withVoice(as(initialState(), "candidate-anna"));
    const jobId = anna.jobs[0].id;
    const draft = (own: string) =>
      transition(
        anna,
        {
          type: "draft",
          jobId,
          notes: "",
          generated: "",
          answer: "",
          scope: { ...scope, own },
        },
        time,
      );
    expect(draft(scope.own).drafts[0].voice).toBeDefined();
    expect(draft(scope.own + " Zmiana.").drafts[0].voice).toBeUndefined();
    const cleared = transition(anna, { type: "voice_session", jobId, session: null }, time);
    expect(cleared.drafts[0].voice).toBeUndefined();
  });
  it("records session events for the facilitator without candidate text", () => {
    const anna = as(initialState(), "candidate-anna");
    const next = transition(
      anna,
      { type: "session_event", jobId: anna.jobs[0].id, event: "permission_denied" },
      time,
      "event-1",
    );
    expect(next.sessionEvents).toEqual([
      {
        id: "event-1",
        at: time,
        candidateId: "candidate-anna",
        jobId: anna.jobs[0].id,
        type: "permission_denied",
      },
    ]);
    expect(() =>
      transition(as(anna, "employer-brightlabs"), {
        type: "session_event",
        jobId: anna.jobs[0].id,
        event: "no_microphone",
      }),
    ).toThrow("kandydata");
  });
  it("loads saves made before the voice follow-up existed", () => {
    const old = JSON.parse(JSON.stringify(initialState()));
    delete old.sessionEvents;
    const parsed = stateSchema.parse(old);
    expect(parsed.sessionEvents).toEqual([]);
    expect(parsed.applications[0].voice).toBeUndefined();
  });
  it("purges recordings of closed recruitments and stale orphans only", () => {
    const now = Date.parse(time);
    const stored = [
      { id: "audio-1", at: now },
      { id: "audio-2", at: now },
      { id: "orphan-new", at: now - 1000 },
      { id: "orphan-old", at: now - ORPHAN_AUDIO_GRACE_MS - 1000 },
    ];
    const open = submitted();
    expect(purgeableAudioIds(open, stored, now)).toEqual(["orphan-old"]);
    for (const stage of ["rejected"] as const) {
      const closed = transition(
        as(open, "employer-brightlabs"),
        { type: "stage", applicationId: "application-anna", stage: "reviewed", note: "" },
        time,
      );
      const done = transition(
        closed,
        { type: "stage", applicationId: "application-anna", stage, note: "" },
        time,
      );
      expect(purgeableAudioIds(done, stored, now).sort()).toEqual(
        ["audio-1", "audio-2", "orphan-old"].sort(),
      );
    }
    const unpublished = structuredClone(open);
    unpublished.jobs[0].publicationStatus = "hidden";
    expect(purgeableAudioIds(unpublished, stored, now)).toContain("audio-1");
    const withdrawn = transition(as(open, "candidate-anna"), {
      type: "withdraw",
      applicationId: "application-anna",
    });
    expect(purgeableAudioIds(withdrawn, stored, now)).toContain("audio-2");
  });
});
