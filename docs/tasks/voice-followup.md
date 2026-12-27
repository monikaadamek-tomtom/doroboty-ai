# Voice follow-up

Slug: `voice-followup`
Created: 2026-12-22

## Goal

Show the recruiter how the candidate talks about their own part of the work. After the three scope fields, the candidate answers 2–3 questions built from their own words, by voice only, so the answer cannot be prepared with an AI assistant between attempts.

## Context

The scope form (`application-scope-form`) separates own work from others' work, but the candidate can still polish the text with AI. A spoken answer to a question they have not seen before is harder to prepare. The prototype is frontend-only: the question writer is a deterministic local stand-in, speech recognition is the browser's Web Speech API, and recordings stay in the browser.

## Decisions

- Required step in the application form below the three fields. The own-work field is read-only once questions exist; changing it needs confirmation and deletes questions and recordings.
- 2 questions (3 for 300+ characters): one on an own decision or what did not work, one on checkable details. A generic or tool-list answer gets at most one follow-up, written only from the accepted answer.
- Voice only, 3 attempts per question. Silence and technical failures cost no attempt. Corrections to the transcript are unlimited, stored next to the recognizer output and shown to the recruiter as a diff. "Nie rozumiem pytania" gives a short clarification at no cost. Spoken "nie mogę powiedzieć, dane poufne" and "nie pamiętam" are accepted and labelled neutrally.
- Notice before recording: recruiter and hiring manager can listen until the recruitment closes (with attempt number), recordings are deleted afterwards, browser speech recognition may leave the computer.
- No microphone, permission or recognition: message to contact the session facilitator, a session event for the operator profile, application can be sent with an "unavailable" marker. No text alternative (decision by Monika).
- Recordings are deleted when the application reaches Proces zakończony, Wycofana or Zatrudnienie, or the job stops being published; transcripts and corrections stay.
- Question and speech ports are asynchronous so a server-side model (for example OpenAI) can replace them later. That needs a backend holding the key and a privacy decision, and is out of scope here.

## Acceptance Criteria

- [x] Form shows the notice and blocks recording until acknowledged; questions quote the candidate's own sentences; no free-text answer field exists for the follow-up.
- [x] Max 3 attempts per question; silence, clarification and transcript corrections do not use an attempt; a reload keeps the attempts.
- [x] A generic answer yields exactly one follow-up written from the accepted answer; a specific answer yields none.
- [x] Corrections store `heard` and `text`; the recruiter sees a diff and the share of corrected words.
- [x] Recruiter and candidate record has a "Dopytanie głosowe" tab with attempt numbers and players; recordings are deleted after a closing stage and transcripts remain.
- [x] Unavailable microphone or recognition shows the facilitator message, records an event visible to the operator and allows a marked application.
- [x] Applications and drafts without voice data stay valid (version 1, no migration).
- [x] Register, brief, case protocol, security and architecture notes updated.
- [x] `./scripts/verify` passes (`npm run check`: 42 e2e tests passed; see Verification).

## Files / Areas

`voice-schema.ts`, `model.ts` (session, events, `purgeableAudioIds`, submit rule), `followup-questions.ts`, `voice-session.ts`, `voice-capture.ts`, `audio-store.ts`, `voice-followup.tsx`, `voice-view.tsx`, `voice-audio.tsx`, `workspace.tsx`, `application-record.tsx`, `store.tsx`, `case.tsx`, `settings.tsx`, `src/app/application.css`, `records.css`, `playwright.config.ts`, tests, FEATURES.md, BRIEF.md, docs/case/CASE_PROTOCOL.md, docs/SECURITY.md, docs/architecture.md.

## Risks

- Web Speech API works in Chrome and Edge only; elsewhere every application gets the "unavailable" marker. In Chrome the audio may go to the browser vendor.
- Unlimited transcript correction can become a text answer; the recruiter sees every correction and its share. A limit can be added later.
- Voice-only answers exclude candidates who cannot speak or record; the only path is the facilitator.
- The question writer is a local stand-in; it does not judge answer quality.
- Recordings do not travel with exports or to other browsers.

## Handoff Notes

See Verification in the final report of this change for actual check results.
