import type { ScopeField } from "./model";

export const scopeLabels: Record<ScopeField, string> = {
  own: "Co zrobiłem/am sam/a",
  others: "Co robili inni",
  impact: "Co zmieniła moja część",
};

export type ScopeContent = {
  question: string;
  own: string;
  others: string;
  impact: string;
  evidenceUrl?: string;
};

/**
 * One reading of the candidate's scope: the job question and the three separate answers.
 * Applications sent with the former free-text form have no scope and show that answer instead.
 */
export function ScopeView({
  scope,
  legacyAnswer,
  heading = "Zakres pracy",
}: {
  scope?: ScopeContent;
  legacyAnswer?: string;
  heading?: string;
}) {
  if (!scope)
    return (
      <>
        <h3>Odpowiedź z dawnego formularza</h3>
        <p className="record-caption">Aplikacja z dawnego formularza (odpowiedź swobodna).</p>
        <p className="scope-text">{legacyAnswer}</p>
      </>
    );
  return (
    <div className="scope-view">
      <h3>{heading}</h3>
      <p className="scope-question">
        <span className="scope-question-label">Pytanie do kandydata</span>
        {scope.question}
      </p>
      <dl className="scope-list">
        {(Object.keys(scopeLabels) as ScopeField[]).map((field) => (
          <div key={field}>
            <dt>{scopeLabels[field]}</dt>
            <dd className="scope-text">{scope[field]}</dd>
          </div>
        ))}
        <div>
          <dt>Link lub próbka</dt>
          <dd>
            {scope.evidenceUrl ? (
              <a href={scope.evidenceUrl} target="_blank" rel="noopener noreferrer">
                {scope.evidenceUrl}
              </a>
            ) : (
              <span className="scope-empty">Nie podano</span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}
