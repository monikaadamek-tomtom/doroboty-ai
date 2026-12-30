import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { browserAudioStore, type AudioStore } from "./audio-store";
import {
  clarifyQuestion,
  localQuestionModel,
  proposeFollowUp,
  proposeQuestions,
  type QuestionModel,
} from "./followup-questions";
import {
  acceptAttempt,
  acceptedText,
  appendFollowUp,
  attemptsLeft,
  canAddFollowUp,
  clearUnavailable,
  editAttempt,
  isAccepted,
  isVoiceComplete,
  markUnavailable,
  nextQuestion,
  recordAttempt,
  requestClarification,
  startSession,
} from "./voice-session";
import {
  voiceOutcomeLabels,
  voiceReasonLabels,
  type SessionEventType,
  type VoiceQuestion,
  type VoiceSession,
  type VoiceUnavailableReason,
} from "./voice-schema";
import {
  VoiceUnavailableError,
  browserVoicePort,
  type VoicePort,
  type VoiceRecording,
} from "./voice-capture";
import { AttemptAudio } from "./voice-audio";
import { formatDuration } from "./voice-view";

const MAX_EMPTY_IN_A_ROW = 3;
const NO_QUESTIONS =
  "Nie udało się ułożyć pytań z Twojego opisu. Opisz swoją pracę pełnymi zdaniami w polu „Co zrobiłem/am sam/a” i spróbuj jeszcze raz.";
const newId = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();
type Busy = "starting" | "recording" | "processing" | "followup" | null;

/**
 * Voice follow-up: the candidate answers questions built from the "own work" text, by voice only.
 * The session is persisted by the caller after every change, so a reload does not restore attempts.
 */
export function VoiceFollowUp({
  own,
  ownReady,
  session,
  disabled,
  showError,
  onChange,
  onEvent,
  onRestart,
  model = localQuestionModel,
  voice = browserVoicePort,
  audio = browserAudioStore(),
}: {
  own: string;
  ownReady: boolean;
  session: VoiceSession | null;
  disabled?: boolean;
  showError?: boolean;
  onChange: (session: VoiceSession) => void;
  onEvent: (event: SessionEventType) => void;
  onRestart: () => void;
  model?: QuestionModel;
  voice?: VoicePort;
  audio?: AudioStore | null;
}) {
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [message, setMessage] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [clarifications, setClarifications] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const live = useRef(session);
  const recording = useRef<{ port: VoiceRecording; question: VoiceQuestion } | null>(null);
  const emptyInARow = useRef(0);
  const focusKey = useRef<string | null>(null);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    live.current = session;
  });
  useEffect(() => {
    if (busy !== "recording") return;
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Date.now() - started), 500);
    return () => window.clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    if (!focusKey.current) return;
    const target = sectionRef.current?.querySelector<HTMLElement>(
      `[data-focus-key="${focusKey.current}"]`,
    );
    if (target) {
      target.focus();
      focusKey.current = null;
    }
  });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recording.current?.port.cancel();
      recording.current = null;
    };
  }, []);

  function unavailable(reason: VoiceUnavailableReason, base: VoiceSession) {
    onEvent(reason);
    onChange(markUnavailable(base, reason, nowIso()));
    setMessage("");
  }

  async function begin() {
    if (!ack || !ownReady || busy) return;
    setBusy("starting");
    setMessage("");
    try {
      const reason = voice.availability();
      const drafts = reason ? [] : await proposeQuestions(model, own);
      if (!mounted.current) return;
      const base = startSession(own, drafts, nowIso(), newId);
      if (reason) unavailable(reason, base);
      else if (drafts.length === 0) setMessage(NO_QUESTIONS);
      else {
        focusKey.current = "question";
        onChange(base);
      }
    } finally {
      setBusy(null);
    }
  }

  async function retry() {
    const current = live.current;
    if (!current || busy) return;
    if (current.questions.length === 0) {
      setBusy("starting");
      try {
        const reason = voice.availability();
        if (reason) return unavailable(reason, current);
        const drafts = await proposeQuestions(model, current.basedOn);
        if (!mounted.current || live.current !== current) return;
        if (drafts.length === 0) return setMessage(NO_QUESTIONS);
        const fresh = startSession(current.basedOn, drafts, nowIso(), newId);
        focusKey.current = "question";
        onChange(fresh);
      } finally {
        setBusy(null);
      }
    } else onChange(clearUnavailable(current));
  }

  async function startRecording(question: VoiceQuestion) {
    if (busy || !live.current) return;
    setBusy("starting");
    setMessage("");
    try {
      // The time limit fires renders later: call the latest stopRecording, whose onChange saves
      // the current field values, not the ones from the render that started the recording.
      const port = await voice.start(() => void latestStop.current());
      // The page was left or the follow-up restarted while the browser asked for the microphone.
      if (!mounted.current || !live.current) {
        port.cancel();
        if (mounted.current) setBusy(null);
        return;
      }
      recording.current = { port, question };
      setElapsed(0);
      setBusy("recording");
    } catch (error) {
      if (!mounted.current) return;
      setBusy(null);
      const base = live.current;
      if (!base) return;
      unavailable(error instanceof VoiceUnavailableError ? error.reason : "recording_failed", base);
    }
  }

  async function stopRecording() {
    const current = recording.current;
    const base = live.current;
    if (!current) return;
    recording.current = null;
    if (!base) {
      current.port.cancel();
      setBusy(null);
      return;
    }
    setBusy("processing");
    try {
      const take = await current.port.stop();
      if (!take.heard) {
        onEvent("empty_recognition");
        emptyInARow.current += 1;
        if (emptyInARow.current >= MAX_EMPTY_IN_A_ROW) {
          emptyInARow.current = 0;
          const latest = live.current;
          if (mounted.current && latest) unavailable("recording_failed", latest);
        } else
          setMessage(
            "Nie rozpoznaliśmy mowy. Ta próba nie została zużyta. Mów bliżej mikrofonu i spróbuj jeszcze raz.",
          );
        return;
      }
      emptyInARow.current = 0;
      if (!audio) throw new VoiceUnavailableError("recording_failed");
      const audioId = newId();
      await audio.put(audioId, take.audio);
      // Build on the session as it is now: a transcript correction may have been saved meanwhile.
      const latest = live.current;
      if (
        !mounted.current ||
        !latest ||
        !latest.questions.some((q) => q.id === current.question.id)
      )
        return;
      const next = clearUnavailable(
        recordAttempt(latest, current.question.id, {
          at: nowIso(),
          durationMs: take.durationMs,
          audioId,
          heard: take.heard,
        }),
      );
      const attempt = next.questions.find((q) => q.id === current.question.id)!.attempts.length;
      focusKey.current = `attempt-${current.question.id}-${attempt}`;
      onChange(next);
      setMessage(
        `Nagrano próbę ${attempt}. Sprawdź transkrypcję, a potem ją przyjmij albo nagraj ponownie.`,
      );
    } catch (error) {
      const latest = live.current;
      if (mounted.current && latest)
        unavailable(
          error instanceof VoiceUnavailableError ? error.reason : "recording_failed",
          latest,
        );
    } finally {
      setBusy(null);
    }
  }

  const latestStop = useRef(stopRecording);
  useEffect(() => {
    latestStop.current = stopRecording;
  });

  function commitEdit(question: VoiceQuestion, n: number) {
    const key = `${question.id}:${n}`;
    const value = edits[key]?.trim();
    const attempt = question.attempts.find((a) => a.n === n);
    if (!value || !attempt || value === attempt.text || !live.current) return live.current;
    const next = editAttempt(live.current, question.id, n, value);
    onChange(next);
    return next;
  }

  async function accept(question: VoiceQuestion, n: number) {
    if (busy) return;
    setBusy("followup");
    try {
      let next = commitEdit(question, n) ?? live.current!;
      next = acceptAttempt(next, question.id, n);
      const accepted = next.questions.find((q) => q.id === question.id)!;
      let extra = false;
      if (accepted.outcome === "answered" && canAddFollowUp(next, accepted)) {
        const draft = await proposeFollowUp(
          model,
          { kind: accepted.kind, text: accepted.text },
          acceptedText(accepted)!,
        );
        if (!mounted.current || !live.current) return;
        if (draft) {
          next = appendFollowUp(next, question.id, draft, newId());
          extra = true;
        }
      }
      focusKey.current = isVoiceComplete(next) ? "done" : "question";
      onChange(next);
      setMessage(
        isVoiceComplete(next)
          ? "Dopytanie ukończone."
          : extra
            ? "Odpowiedź przyjęta. Mamy jedno pytanie uzupełniające."
            : "Odpowiedź przyjęta. Przechodzimy do kolejnego pytania.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function clarify(question: VoiceQuestion) {
    if (!live.current) return;
    const text = await clarifyQuestion(model, { kind: question.kind, text: question.text });
    const base = live.current;
    if (!mounted.current || !base) return;
    setClarifications((prev) => ({ ...prev, [question.id]: text }));
    onChange(requestClarification(base, question.id));
    setMessage("Doprecyzowanie pytania zostało pokazane. Nie zużywa próby.");
  }

  const current = session ? nextQuestion(session) : undefined;
  const complete = session ? isVoiceComplete(session) : false;
  const accepted = session?.questions.filter(isAccepted) ?? [];
  const locked = disabled || busy === "processing" || busy === "followup" || busy === "starting";
  return (
    <section
      ref={sectionRef}
      id="voice-followup"
      tabIndex={-1}
      className="voice-followup"
      aria-labelledby="voice-followup-title"
    >
      <h3 id="voice-followup-title">Dopytanie głosowe</h3>
      <p className="application-help">
        Zadamy 2–3 pytania o Twoją część pracy, ułożone z Twoich słów z pola „Co zrobiłem/am sam/a”.
        Odpowiadasz tylko głosem, masz do 3 prób na każde pytanie.
      </p>
      <div className="voice-notice" role="note">
        <strong>Zanim zaczniesz nagrywać</strong>
        <ul>
          <li>
            Rekruter i hiring manager mogą odsłuchać Twoje nagrania do końca rekrutacji. Przy każdym
            nagraniu widzą numer próby.
          </li>
          <li>
            Nagrania są usuwane po zamknięciu rekrutacji. Transkrypcje i Twoje poprawki zostają w
            aplikacji.
          </li>
          <li>
            W Chrome rozpoznawanie mowy może wykonywać usługa dostawcy przeglądarki. Nie podawaj
            prawdziwych danych poufnych.
          </li>
          <li>
            Możesz powiedzieć „nie mogę powiedzieć, to dane poufne” albo „nie pamiętam”. To
            dozwolone odpowiedzi.
          </li>
        </ul>
      </div>
      {showError && !complete && !session?.unavailable && (
        <p role="alert" className="error-message">
          Dokończ dopytanie głosowe przed wysłaniem aplikacji.
        </p>
      )}
      {!session && (
        <>
          <label className="application-consent">
            <Checkbox
              id="voice-ack"
              checked={ack}
              disabled={disabled}
              onCheckedChange={(value) => setAck(value)}
              aria-label="Rozumiem informację o nagrywaniu"
            />
            <span>Rozumiem, jak będą używane i usuwane nagrania, i chcę zacząć.</span>
          </label>
          <Button
            type="button"
            variant="outline"
            disabled={!ack || !ownReady || locked}
            onClick={begin}
          >
            <Mic aria-hidden="true" />
            {busy === "starting" ? "Przygotowuję pytania…" : "Zacznij dopytanie"}
          </Button>
          {!ownReady && (
            <p className="application-help">
              Najpierw opisz w polu „Co zrobiłem/am sam/a” swoją pracę (min. 20 znaków).
            </p>
          )}
        </>
      )}
      {session?.unavailable && (
        <div role="alert" className="voice-unavailable">
          <p>
            <strong>
              Nie możemy nagrać odpowiedzi ({voiceReasonLabels[session.unavailable.reason]}).
            </strong>{" "}
            Skontaktuj się z prowadzącym sesję. Zdarzenie zostało zapisane. Możesz wysłać aplikację
            bez dopytania, rekruter zobaczy odpowiednie oznaczenie.
          </p>
          <Button type="button" variant="outline" size="sm" disabled={locked} onClick={retry}>
            Spróbuj ponownie
          </Button>
        </div>
      )}
      {session && !session.unavailable && session.questions.length === 0 && (
        <p role="alert" className="error-message">
          Brak pytań do tego opisu. Zacznij dopytanie od nowa poniżej.
        </p>
      )}
      {session && accepted.length > 0 && (
        <ol className="voice-done">
          {accepted.map((q) => (
            <li key={q.id}>
              <p className="voice-done-question">{q.text}</p>
              <p className="scope-text">
                <strong>
                  {q.outcome && q.outcome !== "answered"
                    ? `${voiceOutcomeLabels[q.outcome]}: `
                    : "Przyjęta odpowiedź: "}
                </strong>
                {acceptedText(q)}
              </p>
            </li>
          ))}
        </ol>
      )}
      {session && current && (
        <div className="voice-card" data-focus-key="question" tabIndex={-1}>
          <p className="voice-question-kind">
            Pytanie {session.questions.indexOf(current) + 1} z {session.questions.length}
            {session.questions.length > accepted.length + 1
              ? ". Kolejne pytania pojawią się po przyjęciu tej odpowiedzi."
              : ""}
          </p>
          <p className="application-question voice-card-question">
            <span className="application-question-label">Pytanie</span>
            {current.text}
          </p>
          <div className="voice-controls">
            {busy === "recording" ? (
              <Button type="button" onClick={() => void stopRecording()}>
                <Square aria-hidden="true" />
                Zatrzymaj nagranie
              </Button>
            ) : (
              <Button
                type="button"
                disabled={locked || attemptsLeft(current) <= 0}
                onClick={() => void startRecording(current)}
              >
                <Mic aria-hidden="true" />
                {busy === "processing"
                  ? "Rozpoznaję mowę…"
                  : `Nagraj odpowiedź (próba ${current.attempts.length + 1} z 3)`}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={locked || busy === "recording"}
              onClick={() => void clarify(current)}
            >
              Nie rozumiem pytania
            </Button>
            {busy === "recording" && (
              <span className="voice-timer" aria-hidden="true">
                Nagrywam… {formatDuration(elapsed)}
              </span>
            )}
          </div>
          {clarifications[current.id] && (
            <p className="voice-clarification" role="note">
              <strong>Doprecyzowanie: </strong>
              {clarifications[current.id]}
            </p>
          )}
          {attemptsLeft(current) <= 0 && (
            <p className="application-help">
              Wykorzystano 3 próby. Przyjmij jedną z nich, możesz poprawić źle rozpoznane słowa.
            </p>
          )}
          {current.attempts.length > 0 && (
            <ul className="voice-attempts">
              {current.attempts.map((attempt) => {
                const key = `${current.id}:${attempt.n}`;
                const value = edits[key] ?? attempt.text;
                return (
                  <li key={attempt.n} className="voice-attempt">
                    <p className="voice-attempt-title">
                      Próba {attempt.n} z 3 · {formatDuration(attempt.durationMs)}
                    </p>
                    <AttemptAudio
                      audioId={attempt.audioId}
                      label={`Twoje nagranie, próba ${attempt.n} z 3`}
                      retained
                      store={audio}
                    />
                    <label className="voice-transcript">
                      <span>
                        Transkrypcja próby {attempt.n}. Popraw źle rozpoznane słowa, na przykład
                        nazwy narzędzi. Poprawka nie zużywa próby i jest widoczna dla rekrutera.
                      </span>
                      <Textarea
                        data-focus-key={`attempt-${current.id}-${attempt.n}`}
                        disabled={disabled}
                        maxLength={4000}
                        value={value}
                        onChange={(e) => setEdits({ ...edits, [key]: e.target.value })}
                        onBlur={() => void commitEdit(current, attempt.n)}
                      />
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      disabled={locked || busy === "recording" || !value.trim()}
                      onClick={() => void accept(current, attempt.n)}
                    >
                      Przyjmij tę odpowiedź
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {complete && (
        <p className="voice-complete" data-focus-key="done" tabIndex={-1}>
          Dopytanie ukończone. Rekruter zobaczy transkrypcje i nagrania.
        </p>
      )}
      {session && !disabled && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy !== null}
          onClick={onRestart}
        >
          Zmień opis i zacznij dopytanie od nowa
        </Button>
      )}
      <p role="status" className={message ? "application-help" : "sr-only"}>
        {message}
      </p>
    </section>
  );
}
