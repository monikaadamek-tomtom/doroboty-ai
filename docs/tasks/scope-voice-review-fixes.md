# Scope and voice follow-up review fixes

Slug: `scope-voice-review-fixes`
Created: 2026-12-27

## Goal

Fix five defects found in the pre-merge code review of `feat/application-scope-form` (scope fields and voice follow-up) before the branch is merged into `main`.

## Findings and decisions

1. The style assistant could rewrite the locked "Co zrobiłem sam" text: a proposal opened before the voice follow-up started kept its Accept and Apply buttons. Decision: a disabled assistant hides any open proposal, and the form ignores an `own` change from the assistant while the field is locked.
2. Speech recognition could end during a recording (Chrome ends continuous recognition after initial silence, network errors or long sessions) while the recorder kept going, so the transcript was cut short or empty. Decision: restart recognition while the recording is active; stop restarting once the candidate or the time limit stops the recording, or after a permission error.
3. The automatic stop at the time limit used the `stopRecording` (and `onChange`) of the render where recording started, so it could save older scope field values over a newer draft. Decision: the auto-stop callback calls the latest `stopRecording` through a ref.
4. Submitting a resumed legacy draft dropped its free-text answer (`answer: ""`). Decision: the application keeps the legacy draft answer in `answer`; it is not rendered when the application has scope, as before.
5. Short substantive answers containing "poufn…", "tajemnic…", "zastrzeżon…" or "zapomniałem" were labeled as declines. Decision: label an answer only when it contains a decline phrase ("nie mogę powiedzieć…", "to (dane) poufne", "nie pamiętam", …), has at most 30 words, and has no first-person past-tense verb outside the decline phrase.

## Acceptance Criteria

- [x] An open style proposal disappears when the voice follow-up starts, and applying cannot change "Co zrobiłem sam" while it is locked.
- [x] A recording keeps recognizing speech after recognition ends on its own; stopping the recording ends recognition.
- [x] Editing other fields and saving a draft during a recording is not undone by the automatic stop.
- [x] A submitted application keeps a legacy draft answer; the recruiter view is unchanged.
- [x] Substantive short answers with the trigger words are "answered"; real declines are still labeled.
- [x] Unit and e2e tests cover each fix; `./scripts/verify` passes.
- [x] FEATURES.md updated where behavior changed.

## Files / Areas

`scope-assistant.tsx`, `workspace.tsx`, `voice-capture.ts`, `voice-followup.tsx`, `model.ts`, `followup-questions.ts`, their tests, `tests/e2e/prototype.spec.ts`, FEATURES.md.

## Risks

- The recognition restart is verified only with a stubbed recognizer, not with real Chrome speech recognition and a microphone.
- Decline labels cover only the offered phrases and plain variants; a decline in other words is shown as a plain answer (see item 16).

## Verification

- Each new test was run against the code before the fixes and failed (3 e2e, 3 unit), then passed with the fixes.
- The existing e2e test for a resumed legacy draft expected `answer: ""` after submission, which encoded defect 4; it now expects the preserved legacy answer and still checks that the answer is not rendered.
- `./scripts/verify` passed locally: unit 69/69, e2e 45/45 (4 workers).
- Not verified: real Chrome speech recognition with a real microphone.

## Second review round

A second independent review of the fixes above found:

6. The bare-word confidential rule (at most 4 words containing "poufn…", "tajemnic…" or "zastrzeżon…") still labeled short substantive answers such as "Szyfrowanie danych poufnych". Decision: a bare answer is a decline only when all its words are the confidential word or filler ("to", "są", "dane", "informacje", "firmy", "klienta", "handlowa").
7. "Zmień opis i zacznij dopytanie od nowa" worked while the microphone permission prompt was open; after the restart the granted microphone stayed on with no stop button and the step was blocked. Leaving the page during that prompt started a recording after unmount. Decision: restart is disabled while any voice action is busy; a recording that starts after the session was cleared or the component unmounted is cancelled at once.
8. The local question writer could return no questions (quoted text cut inside a number or name), which saved a session with zero questions and no way forward. Decision: quotes are cut at word boundaries, a quoted question that fails the guard falls back to a question without a quote, and the form never saves a session without questions; it asks the candidate to describe the work in full sentences instead.
9. After an awaited call, `startRecording`, `stopRecording` and `clarify` used the session without checking it still existed, so a cleared session produced an invalid save and a generic error. Decision: re-check the session after every await and stop when it is gone.
10. (Minor) The "Tak zobaczy to firma" preview rendered an unvalidated evidence link. Decision: the preview shows the link only when it passes `isEvidenceUrl`.

### Acceptance Criteria (second round)

- [x] Short substantive answers with a confidential word are "answered"; bare declines are still labeled.
- [x] Restart is disabled while the permission prompt is open; leaving the page during it leaves no live microphone.
- [x] The local question writer always returns 2–3 questions that pass the guard; an empty result is never saved.
- [x] The preview does not link an invalid evidence address.
- [x] Tests cover each fix and fail without it; `./scripts/verify` passes.

### Verification (second round)

- The five new tests (3 e2e, 2 unit) were run against the committed code without any fixes and failed; they pass with the fixes. The bare-word case also fails under the first-round rule, which labeled any answer of at most 4 words containing the word.
- `./scripts/verify` passed locally: unit 71/71, e2e 48/48 (4 workers).
- Not verified: real Chrome speech recognition and a real microphone permission prompt; the empty-question message in the form is defensive and has no test, because the local writer can no longer return an empty list.

## Third review round

A third independent review found:

11. The decline classifier still labeled short present-tense or verbless answers ("Odpowiadam za moduł kluczy w Go, a dane są poufne.") as declines, because it treated an answer as content only when it had a first-person past-tense verb. Decision: an answer is a decline only when, apart from the decline phrase or a bare confidential word, it contains filler words alone. Declines with a stated reason ("Nie pamiętam, byłem wtedy na urlopie") are now plain answers; the label is reserved for clean declines.
12. The style assistant removed a preposition before a Polish word that starts with the same letters ("za załatwienie" → "załatwienie"), because `\b` treats Polish letters as non-word characters. Decision: Unicode letter lookarounds.
13. A transcript correction saved while the next attempt was processed was overwritten by the new attempt. Decision: the attempt is added to the session as it is after the awaits.
14. A manual stop, an accepted answer or a started follow-up could save older field values over a newer draft (first-round fix 3 covered only the automatic stop). Decision: the form saves the latest field values from a ref, whatever render the voice callback came from.

### Acceptance Criteria (third round)

- [x] Substantive short answers in any tense are "answered"; clean declines are labeled.
- [x] The style assistant keeps "za załatwienie" and "do dołączenia" and still removes real repeated words.
- [x] A transcript correction saved during processing is kept after a reload.
- [x] Field edits saved during processing are kept after a reload.

### Verification (third round)

- Against the code before this round: the classifier and style unit tests failed, the transcript test failed, and the field-edits test failed with only the old `workspace.tsx` (with the whole old code it passed once, depending on event order). All pass with the fixes.
- `./scripts/verify` passed locally: unit 72/72, e2e 50/50 (4 workers).

## Fourth review round

A focused review of the third-round patch found that the filler-only rule missed clean declines: "Nie, nie mogę tego powiedzieć.", "Nie pamiętam nazwy tego narzędzia.", two declines in one answer, and an extra word before the refusal verb ("Nie mogę ci tego powiedzieć."). Explicit decline buttons were rejected because they would suggest the choice to the candidate.

15. Decision: remove all decline phrases together (a refusal verb may follow several short words such as "ci", "tego", "o tym", "więcej"); the answer is a decline when the rest has at most two content words and no first-person action verb other than "być". Confidentiality wins when both declines appear. Without a decline phrase, a confidential word is a decline only with function words alone around it.

- [x] The review's examples are labeled; the substantive examples from earlier rounds stay answers; the deleted "Zapomniałem, jak się nazywało…" case is tested again.
- The new tests fail with the third-round rule and pass with this one.
- `./scripts/verify` passed locally: unit 73/73, e2e 50/50 (4 workers).

## Fifth review round

A review of the fourth-round classifier found nine kinds of misclassification in both directions (bare "nie mogę", no word boundary, negation, present tense, tool names, reason verbs, "-łem" nouns, missing function words). Guessing a decline from free speech with rules kept failing, and explicit decline buttons were rejected.

16. Decision (Monika): a neutral label is given only when the whole answer is one of the phrases the form offers ("nie mogę powiedzieć, to dane poufne", "nie pamiętam") or a plain variant (courtesy words, "tego", "o tym", both declines joined by "i/a/bo/ale"). Any other answer is a plain answer, including declines in the candidate's own words ("podpisałem NDA"); the recruiter reads those in the transcript, and a short one can get one follow-up question.

- [x] Offered phrases and plain variants are labeled; every example from the review rounds that says anything else is "answered".
- The new test fails with the fourth-round rule and passes with this one.
- `./scripts/verify` passed locally: unit 71/71 (label tests consolidated), e2e 50/50 (4 workers).
