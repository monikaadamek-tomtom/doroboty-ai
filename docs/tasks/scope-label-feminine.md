# Application form: feminine form in the first scope label

## Intent

The first scope field on the application page was labelled "Co zrobiłem sam", masculine only. The form already addresses candidates with both forms elsewhere (hints and the job question use "zrobiłeś/aś", "sam/a"). The label now reads "Co zrobiłem/am sam/a", and so does every place that quotes the field name.

## Scope

- `scopeLabels.own` in `scope-view.tsx` (shared by the form, the style assistant proposals and the record/process views).
- Quoted field name in `workspace.tsx` (reset-follow-up dialog), `voice-followup.tsx` (three messages) and the `model.ts` error shown when the description changes after the follow-up.
- Application page subtitle: "co zrobiłeś/aś w podobnym projekcie".
- `tests/e2e/prototype.spec.ts` label constant and the accept-button name pattern; `FEATURES.md` entries that quote the label.
- Not changed: "Co robili inni" and "Co zmieniła moja część" (no gendered form), stored data (field key is `own`), sample texts written in first person.

## Acceptance criteria

- The field label, the style assistant accept button, the follow-up texts and the employer reading sheet show the same label.
- No horizontal overflow at 1280, 390 and 320 px; the label wraps without clipping.
- `./scripts/verify` passes.
