import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPLICATION_QUESTION,
  initialState,
  transition,
  stateSchema,
  type State,
} from "./model";
const time = "2026-11-03T10:00:00.000Z";
const scope = {
  own: "Zaprojektowałem indeks wyszukiwania i napisałem import dokumentów.",
  others: "Zespół platformy utrzymywał infrastrukturę, klient dostarczył dokumenty.",
  impact: "Nie mierzyliśmy, bo wdrożenie ruszyło dopiero w grudniu.",
  evidenceUrl: "",
};
function as(state: State, id: string) {
  return transition(state, { type: "select_person", id });
}
function submitted() {
  const s = as(initialState(), "candidate-anna");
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
    const s = as(initialState(), "candidate-anna");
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
    const s = as(initialState(), "candidate-anna");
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
    const s = as(initialState(), "candidate-anna");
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
});
