import { browserAudioStore, type AudioStore } from "./audio-store";
import { diffTokens, tokenize } from "./style-assistant";
import { acceptedText, correctedShare } from "./voice-session";
import {
  voiceKindLabels,
  voiceOutcomeLabels,
  voiceReasonLabels,
  type VoiceAttempt,
  type VoiceSession,
} from "./voice-schema";
import { AttemptAudio } from "./voice-audio";

export function formatDuration(ms: number) {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Shows what the recognizer heard and what the candidate changed, without relying on color. */
export function CorrectionDiff({ attempt }: { attempt: Pick<VoiceAttempt, "heard" | "text"> }) {
  const ops = diffTokens(tokenize(attempt.heard), tokenize(attempt.text));
  return (
    <p className="voice-diff">
      {ops.map((op, index) =>
        op.kind === "equal" ? (
          <span key={index}>{op.text}</span>
        ) : op.kind === "delete" ? (
          <del key={index}>
            <span className="sr-only">rozpoznano: </span>
            {op.text}
          </del>
        ) : (
          <ins key={index}>
            <span className="sr-only">poprawiono na: </span>
            {op.text}
          </ins>
        ),
      )}
    </p>
  );
}

/** Read-only view of the voice follow-up for the recruiter and the candidate. */
export function VoiceView({
  voice,
  retained,
  store = browserAudioStore(),
}: {
  voice?: VoiceSession;
  retained: boolean;
  store?: AudioStore | null;
}) {
  if (!voice)
    return (
      <div className="voice-view">
        <h3>Dopytanie głosowe</h3>
        <p className="scope-empty">
          Brak dopytania głosowego. Aplikacja została wysłana wcześniejszym formularzem.
        </p>
      </div>
    );
  return (
    <div className="voice-view">
      <h3>Dopytanie głosowe</h3>
      {voice.unavailable && (
        <p className="voice-unavailable" role="note">
          <strong>Dopytanie niewykonane: {voiceReasonLabels[voice.unavailable.reason]}.</strong>{" "}
          Kandydat nie mógł nagrać odpowiedzi. Zdarzenie zapisano dla prowadzącego sesję.
        </p>
      )}
      <p className="application-help">
        {retained
          ? "Nagrania można odsłuchać do końca rekrutacji. Po jej zamknięciu zostają tylko transkrypcje."
          : "Rekrutacja jest zamknięta: nagrania usunięto, transkrypcje i poprawki zostały."}
      </p>
      {voice.questions.length === 0 && !voice.unavailable && (
        <p className="scope-empty">Brak pytań.</p>
      )}
      <ol className="voice-questions">
        {voice.questions.map((question, index) => {
          const accepted = acceptedText(question);
          const acceptedAttempt = question.attempts.find((a) => a.n === question.acceptedAttempt);
          return (
            <li key={question.id} className="voice-question">
              <p className="voice-question-kind">
                Pytanie {index + 1} z {voice.questions.length} · {voiceKindLabels[question.kind]}
              </p>
              <p className="scope-question voice-question-text">{question.text}</p>
              {question.clarifications > 0 && (
                <p className="voice-meta">
                  Kandydat poprosił o doprecyzowanie pytania: {question.clarifications}×.
                </p>
              )}
              {accepted === undefined ? (
                <p className="scope-empty">Brak przyjętej odpowiedzi.</p>
              ) : (
                <div className="voice-answer">
                  <h4>
                    {question.outcome && question.outcome !== "answered"
                      ? voiceOutcomeLabels[question.outcome]
                      : "Przyjęta odpowiedź"}
                    {acceptedAttempt && (
                      <span className="voice-answer-attempt"> (próba {acceptedAttempt.n} z 3)</span>
                    )}
                  </h4>
                  <p className="scope-text">{accepted}</p>
                  {acceptedAttempt && acceptedAttempt.heard !== acceptedAttempt.text && (
                    <p className="voice-corrected">
                      <strong>
                        Poprawiono {Math.round(correctedShare(acceptedAttempt) * 100)}% słów po
                        rozpoznaniu mowy.
                      </strong>
                    </p>
                  )}
                </div>
              )}
              {question.attempts.length > 0 && (
                <>
                  <h4 className="voice-attempts-title">Próby</h4>
                  <ul className="voice-attempts">
                    {question.attempts.map((attempt) => (
                      <li key={attempt.n} className="voice-attempt">
                        <p className="voice-attempt-title">
                          Próba {attempt.n} z 3
                          {attempt.n === question.acceptedAttempt ? " · przyjęta" : ""} ·{" "}
                          {formatDuration(attempt.durationMs)}
                        </p>
                        <AttemptAudio
                          audioId={attempt.audioId}
                          label={`Nagranie, próba ${attempt.n} z 3, pytanie ${index + 1}`}
                          retained={retained}
                          store={store}
                        />
                        {attempt.heard !== attempt.text ? (
                          <>
                            <p className="voice-meta">
                              Kandydat poprawił transkrypcję (usunięte: przekreślone, dodane:
                              podkreślone):
                            </p>
                            <CorrectionDiff attempt={attempt} />
                          </>
                        ) : (
                          <p className="scope-text">{attempt.text}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
