# Application scope form

Slug: `application-scope-form`
Created: 2026-12-21

## Goal

Show the recruiter, before an invitation, what the candidate did alone and where their scope ends. A smoothed free-text answer hides this, so the candidate answers the job question in three separate fields instead.

## Context

Recruiters invited candidates on the strength of a polished text and a Match Score; scope was only judged by a technical person in the interview. The application form (`/#/aplikuj/:slug`) is the change point. The prototype is frontend-only: the question is fixed text per job and the "server-side" guard for the style assistant runs in the browser.

## Decisions

- The job's question is shown on the form (fixed text per job; default for jobs without one).
- Three fields replace the free-text answer: what I did myself, what others did, what my part changed (with "nie wiem / nie mierzyliśmy" plus a short reason allowed). No extra free-text field. Optional evidence link.
- Optional simulated style assistant: diff per change, preview "Tak zobaczy to firma", accept or reject each change. New numbers are rejected automatically; new names, links or many new words need explicit confirmation.
- Recruiter and candidate detail views: the "Zakres pracy" tab replaces "Odpowiedź".
- Version-1 saves stay valid (applications and drafts without scope keep the old answer).

## Acceptance Criteria

- [x] Form shows the job question, three fields with hints, optional link, assistant and consent; no free-text answer field.
- [x] Each field needs 20 trimmed characters; invalid field or link is announced and focused; editing withdraws consent.
- [x] Draft saves and restores scope; legacy draft answers are preserved and shown only as a collapsed reference.
- [x] Submission snapshots question and scope; later job edits do not change it; legacy applications still render.
- [x] Recruiter tab "Zakres pracy" shows question and the three items separately; legacy answers are labeled.
- [x] Assistant: per-change accept/reject, preview, stale proposal expiry, number guard, confirmation for new names; never applies unaccepted changes.
- [x] Register, brief and case protocol updated.
- [ ] `./scripts/verify` passes (see Verification).

## Files / Areas

`src/features/prototype/model.ts`, `style-assistant.ts`, `scope-assistant.tsx`, `scope-view.tsx`, `workspace.tsx`, `application-record.tsx`, `employer.tsx` (keeps the question when a job is edited), `data/marketplace.json`, `src/app/application.css`, `records.css`, tests, FEATURES.md, BRIEF.md, docs/case/CASE_PROTOCOL.md.

## Risks

- The assistant model is a deterministic stand-in; real model output may need stricter guards (the guard is a pure function and can move to a server).
- The recruiter does not see which fragments the assistant changed (out of scope).
- Employer editing of the job question and AI question generation are out of scope.

## Handoff Notes

See Verification in the final report of this change for actual check results.
