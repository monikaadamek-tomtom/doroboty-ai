import posthog from "posthog-js";
import { currentPerson, type Action, type State } from "./model";
import { isVoiceComplete } from "./voice-schema";

// Events carry ids, fixed values and counts only, never names or text typed by a person.
export function captureEvent(event: string, properties?: Record<string, unknown>) {
  if (posthog.__loaded) posthog.capture(event, properties);
}

function jobProperties(state: State, jobId: string) {
  const job = state.jobs.find((x) => x.id === jobId);
  return { job_id: jobId, job_category: job?.category, job_function: job?.function };
}

/** Captures the event for a scenario action, after the action has been applied successfully. */
export function captureAction(before: State, after: State, action: Action) {
  // The simulated role goes on the event: personas are shared, so they never identify a person.
  const persona_role = currentPerson(action.type === "select_person" ? after : before)?.role;
  const capture = (event: string, properties?: Record<string, unknown>) =>
    captureEvent(event, { persona_role, ...properties });
  const findDraft = (state: State, jobId: string) =>
    state.drafts.find((x) => x.candidateId === state.activePersonId && x.jobId === jobId);

  if (action.type === "select_person") {
    if (action.id !== null) capture("persona_selected");
  } else if (action.type === "profile") capture("profile_updated");
  else if (action.type === "toggle_saved") {
    const saved = after.saved.some(
      (x) => x.candidateId === after.activePersonId && x.jobId === action.jobId,
    );
    capture(saved ? "job_saved" : "job_unsaved", jobProperties(after, action.jobId));
  } else if (action.type === "voice_session") {
    const previous = findDraft(before, action.jobId)?.voice;
    const next = findDraft(after, action.jobId)?.voice;
    if (!next) return;
    if (!previous) capture("voice_followup_started", jobProperties(after, action.jobId));
    if (isVoiceComplete(next) && !(previous && isVoiceComplete(previous)))
      capture("voice_followup_completed", {
        ...jobProperties(after, action.jobId),
        question_count: next.questions.length,
      });
  } else if (action.type === "session_event")
    capture("voice_followup_issue_occurred", {
      ...jobProperties(after, action.jobId),
      reason: action.event,
    });
  else if (action.type === "submit") {
    const application = after.applications.find(
      (x) => x.candidateId === after.activePersonId && x.jobId === action.jobId,
    );
    capture("application_submitted", {
      ...jobProperties(after, action.jobId),
      has_evidence_link: Boolean(application?.scope?.evidenceUrl),
      voice_completed: Boolean(application?.voice && isVoiceComplete(application.voice)),
      voice_unavailable_reason: application?.voice?.unavailable?.reason,
    });
  } else if (action.type === "stage" || action.type === "withdraw") {
    const previous = before.applications.find((x) => x.id === action.applicationId);
    const next = after.applications.find((x) => x.id === action.applicationId);
    if (!previous || !next) return;
    capture(action.type === "withdraw" ? "application_withdrawn" : "application_stage_changed", {
      ...jobProperties(after, next.jobId),
      application_id: next.id,
      from_stage: previous.stage,
      to_stage: next.stage,
      ...(action.type === "stage" ? { has_note: action.note.trim() !== "" } : {}),
    });
  } else if (action.type === "publish")
    capture("job_published", {
      ...jobProperties(after, action.job.id),
      is_new_job: !before.jobs.some((x) => x.id === action.job.id),
      used_ai_description:
        Boolean(action.job.generatedDescription) &&
        action.job.description === action.job.generatedDescription,
    });
}
