import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { CheckCircle2, FileText } from "lucide-react";
import { ConfettiBurst, type ConfettiOrigin } from "@/components/confetti-burst";
import { BackLink } from "@/components/back-link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { JobCard } from "@/features/jobs/job-card";
import { ApplicationOfferPreview } from "@/features/jobs/application-offer-preview";
import { usePrototype } from "./store";
import { captureEvent } from "./analytics";
import {
  applicationQuestion,
  currentPerson,
  isEvidenceUrl,
  MIN_SCOPE_FIELD_LENGTH,
  publishedJobs,
  scopeFields,
  stageLabels,
  type ScopeField,
  type ScopeFields,
} from "./model";
import { ScopeAssistant } from "./scope-assistant";
import { browserAudioStore } from "./audio-store";
import { VoiceFollowUp } from "./voice-followup";
import { isVoiceComplete, voiceAudioIds, type VoiceSession } from "./voice-schema";
import { scopeLabels } from "./scope-view";
import { PageTitle, Empty, NotFound, Notice } from "./shell";
import { CvAttachment } from "./cv-attachment";
import { MatchScore } from "./match-score";
import { RecruitingApplication } from "./recruiting-application";
import { CandidateApplication } from "./candidate-application";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function PersonPicker() {
  const { state, run } = usePrototype();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = params.get("next");
  const audience = params.get("audience");
  const people =
    audience === "candidate" || audience === "employer"
      ? state.people.filter((person) => person.role === audience)
      : state.people;
  const safeNext = next && /^\/(?!\/)/.test(next) && !next.startsWith("/auth") ? next : null;
  return (
    <section className="prototype-section max-w-4xl">
      <h1>Wybierz osobę</h1>
      <p className="mt-4 mb-8 text-muted-foreground">
        Wybierz profil, z którego chcesz korzystać w prototypie. Hasło nie jest potrzebne.
      </p>
      <div className="grid gap-5 sm:grid-cols-2">
        {people.map((person) => (
          <article key={person.id} className="prototype-panel">
            <h2 className="text-xl">{person.name}</h2>
            <p className="my-4 text-muted-foreground">{person.headline}</p>
            <Button
              variant="outline"
              onClick={() => {
                run({ type: "select_person", id: person.id });
                navigate(
                  person.role === "candidate"
                    ? (safeNext ?? "/app")
                    : person.role === "employer"
                      ? "/app/oferty"
                      : "/app/case",
                );
              }}
            >
              Wejdź jako {person.name}
            </Button>
          </article>
        ))}
      </div>
    </section>
  );
}
export function RequireRole({
  role,
  children,
}: {
  role?: "candidate" | "employer" | "operator";
  children: ReactNode;
}) {
  const { state } = usePrototype();
  const person = currentPerson(state);
  if (!person) return <PersonPicker />;
  if (role && person.role !== role)
    return (
      <Empty>
        <p className="mb-4">
          Ten widok jest dostępny dla{" "}
          {role === "candidate" ? "kandydata" : role === "employer" ? "pracodawcy" : "prowadzącego"}
          .
        </p>
        <Link className={buttonVariants({ variant: "outline" })} to="/auth/sign-in">
          Zmień osobę
        </Link>
      </Empty>
    );
  return children;
}
export function WorkspaceHome() {
  const { state } = usePrototype();
  const person = currentPerson(state)!;
  if (person.role === "operator") return <Navigate to="/app/case" replace />;
  const candidate = person.role === "candidate";
  const applications = state.applications.filter((a) =>
    candidate ? a.candidateId === person.id : a.companyId === person.companyId,
  );
  return (
    <>
      <PageTitle>Witaj, {person.name.split(" ")[0]}</PageTitle>
      <div className="grid gap-5 sm:grid-cols-3">
        {[
          ["Aplikacje", applications.length],
          [
            candidate ? "Zapisane oferty" : "Twoje oferty",
            candidate
              ? state.saved.filter((x) => x.candidateId === person.id).length
              : state.jobs.filter((x) => x.companyId === person.companyId).length,
          ],
          [
            "W trakcie procesu",
            applications.filter((x) => !["rejected", "withdrawn", "hired"].includes(x.stage))
              .length,
          ],
        ].map(([label, value]) => (
          <div className="prototype-panel" key={label}>
            <p className="text-muted-foreground">{label}</p>
            <strong className="mt-3 block text-3xl">{value}</strong>
          </div>
        ))}
      </div>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link className={buttonVariants()} to={candidate ? "/oferty" : "/app/kandydaci"}>
          {candidate ? "Przeglądaj oferty" : "Przejrzyj kandydatów"}
        </Link>
        <Link
          className={buttonVariants({ variant: "outline" })}
          to={candidate ? "/app/profil" : "/app/oferty"}
        >
          {candidate ? "Edytuj profil" : "Zarządzaj ofertami"}
        </Link>
      </div>
    </>
  );
}
export function ProfilePage({ preview = false }: { preview?: boolean }) {
  const { state, run } = usePrototype();
  const person = currentPerson(state)!;
  const [message, setMessage] = useState("");
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (
      run({
        type: "profile",
        value: {
          name: String(data.get("name")),
          headline: String(data.get("headline")),
          bio: String(data.get("bio")),
          location: String(data.get("location")),
        },
      })
    )
      setMessage("Profil został zapisany.");
  }
  return (
    <>
      <PageTitle
        action={
          <Link
            to={preview ? "/app/profil" : "/app/profil/podglad"}
            className={buttonVariants({ variant: "outline" })}
          >
            {preview ? "Edytuj profil" : "Podgląd profilu"}
          </Link>
        }
      >
        {preview ? person.name : "Twój profil"}
      </PageTitle>
      {preview ? (
        <div className="prototype-panel space-y-4">
          <h2>{person.headline}</h2>
          <p>{person.location}</p>
          <p>{person.bio}</p>
        </div>
      ) : (
        <form onSubmit={save} className="prototype-panel prototype-form">
          <Field label="Imię i nazwisko">
            <Input name="name" required maxLength={200} defaultValue={person.name} />
          </Field>
          <Field label="Nagłówek zawodowy">
            <Input name="headline" required maxLength={200} defaultValue={person.headline} />
          </Field>
          <Field label="Lokalizacja">
            <Input name="location" required maxLength={200} defaultValue={person.location} />
          </Field>
          <Field label="O mnie">
            <Textarea name="bio" maxLength={12000} defaultValue={person.bio} />
          </Field>
          <Button type="submit">Zapisz profil</Button>
          {message && <p role="status">{message}</p>}
        </form>
      )}
      <section className="prototype-panel mt-6">
        <h2 className="mb-4 flex items-center gap-2">
          <FileText className="size-5" />
          CV
        </h2>
        <CvAttachment candidateId={person.id} fallbackText={person.cv} />
      </section>
    </>
  );
}
export function SavedPage() {
  const { state } = usePrototype();
  const person = currentPerson(state)!;
  const jobs = publishedJobs(state).filter((job) =>
    state.saved.some((x) => x.candidateId === person.id && x.jobId === job.id),
  );
  return (
    <>
      <PageTitle>Zapisane oferty</PageTitle>
      {jobs.length ? (
        jobs.map((job) => <JobCard key={job.id} job={job} saved />)
      ) : (
        <Empty>
          <p className="mb-4">Nie masz jeszcze zapisanych ofert.</p>
          <Link className={buttonVariants({ variant: "outline" })} to="/oferty">
            Przeglądaj oferty
          </Link>
        </Empty>
      )}
    </>
  );
}
const SCOPE_HINTS: Record<ScopeField, string> = {
  own: "Opisz własne działania: co dokładnie zaprojektowałeś/aś, napisałeś/aś albo zdecydowałeś/aś. Pisz „zrobiłem” lub „zrobiłam”, a nie „zrobiliśmy”.",
  others:
    "Zespół, klient albo dostawca: kto robił resztę i czego Ty nie robiłeś/aś. To pokazuje, gdzie kończy się Twój zakres.",
  impact:
    "Kto korzystał z tego, co zrobiłeś/aś, od kiedy i jak to sprawdziłeś/aś. Podaj fakty, o które da się dopytać, a nie procenty bez źródła. Opisz własną część, nie efekt całego projektu. Możesz napisać „nie wiem” albo „nie mierzyliśmy”, z krótkim powodem.",
};
export function ApplyPage() {
  const { slug } = useParams();
  const { state, run } = usePrototype();
  const person = currentPerson(state)!;
  const navigate = useNavigate();
  const job = publishedJobs(state).find((x) => x.slug === slug);
  const draft = state.drafts.find((x) => x.jobId === job?.id && x.candidateId === person.id);
  const notes = draft?.notes ?? "";
  const generated = draft?.generated ?? "";
  // A draft saved with the former free-text form keeps its answer; it is shown only for reference.
  const legacyAnswer = draft?.answer ?? "";
  const [fields, setFields] = useState<ScopeFields>({
    own: draft?.scope?.own ?? "",
    others: draft?.scope?.others ?? "",
    impact: draft?.scope?.impact ?? "",
  });
  const [evidenceUrl, setEvidenceUrl] = useState(draft?.scope?.evidenceUrl ?? "");
  const voiceSession = draft?.voice ?? null;
  const [restartOpen, setRestartOpen] = useState(false);
  const [voiceMissing, setVoiceMissing] = useState(false);
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState("");
  const [attempted, setAttempted] = useState(false);
  const sendButton = useRef<HTMLButtonElement>(null);
  const submittedOnce = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [confettiOrigin, setConfettiOrigin] = useState<ConfettiOrigin | null>(null);
  useEffect(() => {
    if (!submitted) return;
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 900;
    const timeout = window.setTimeout(() => navigate("/app/aplikacje?wyslano=1"), delay);
    return () => window.clearTimeout(timeout);
  }, [submitted, navigate]);
  const fieldLength = (field: ScopeField) => fields[field].trim().length;
  const fieldInvalid = (field: ScopeField) =>
    attempted && fieldLength(field) < MIN_SCOPE_FIELD_LENGTH;
  const urlInvalid = attempted && !isEvidenceUrl(evidenceUrl);
  const question = job ? applicationQuestion(job) : "";
  const scopeDraft = { ...fields, evidenceUrl };
  // Voice callbacks finish after awaits, renders later; they must save the current field values.
  const latestScope = useRef(scopeDraft);
  useEffect(() => {
    latestScope.current = scopeDraft;
  });
  const consentInvalid = attempted && !consent;
  // The own-work text is frozen once the questions are built from it.
  const ownLocked = voiceSession !== null && !submitted;
  const voiceDone =
    voiceSession !== null &&
    (isVoiceComplete(voiceSession) || voiceSession.unavailable !== undefined);
  if (!job) return <NotFound />;
  const existing = state.applications.find(
    (x) => x.jobId === job.id && x.candidateId === person.id,
  );
  if (existing && !submitted)
    return (
      <section className="prototype-section">
        <Notice>Aplikacja na tę ofertę została już wysłana.</Notice>
        <Link to={`/app/aplikacje/${existing.id}`} className={buttonVariants()}>
          Zobacz aplikację
        </Link>
      </section>
    );
  function persistVoice(next: VoiceSession) {
    // The text the questions are built from is saved together with the session.
    run({
      type: "draft",
      jobId: job!.id,
      notes,
      generated,
      answer: legacyAnswer,
      scope: latestScope.current,
    });
    run({ type: "voice_session", jobId: job!.id, session: next });
  }
  function restartVoice() {
    void browserAudioStore()?.deleteMany(voiceAudioIds(voiceSession ?? undefined));
    run({ type: "voice_session", jobId: job!.id, session: null });
    setRestartOpen(false);
    setConsent(false);
    setMessage("Dopytanie usunięto razem z nagraniami. Możesz zmienić opis i zacząć od nowa.");
  }
  function captureBlocked(reason: string) {
    captureEvent("application_submit_blocked", {
      persona_role: person.role,
      job_id: job!.id,
      reason,
    });
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (submittedOnce.current) return;
    setAttempted(true);
    const invalid = scopeFields.find((field) => fieldLength(field) < MIN_SCOPE_FIELD_LENGTH);
    if (invalid || !isEvidenceUrl(evidenceUrl)) {
      captureBlocked(invalid ? "scope_incomplete" : "evidence_url_invalid");
      document.getElementById(invalid ? `scope-${invalid}` : "scope-evidence")?.focus();
      return;
    }
    if (!voiceDone) {
      captureBlocked("voice_incomplete");
      setVoiceMissing(true);
      document.getElementById("voice-followup")?.focus();
      return;
    }
    if (!consent) {
      captureBlocked("consent_missing");
      document.getElementById("application-consent")?.focus();
      return;
    }
    if (
      run({
        type: "submit",
        jobId: job!.id,
        notes,
        generated,
        answer: legacyAnswer,
        scope: scopeDraft,
        consent,
      })
    ) {
      submittedOnce.current = true;
      setSubmitted(true);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const rect = sendButton.current?.getBoundingClientRect();
        if (rect)
          setConfettiOrigin({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
      }
    }
  }
  return (
    <section className="pp-container application-page">
      <BackLink to={`/oferty/${job.slug}`}>Wróć do oferty</BackLink>
      <header className="application-header">
        <h1>Aplikuj na ofertę</h1>
        <p>Sprawdź ofertę i opisz, co zrobiłeś w podobnym projekcie.</p>
      </header>
      <div className="application-layout">
        <ApplicationOfferPreview job={job} />
        <form
          noValidate
          onSubmit={submit}
          className="record-sheet application-form"
          aria-labelledby="application-form-title"
        >
          <header className="application-form-intro">
            <h2 id="application-form-title">Twoja aplikacja</h2>
            <p>
              Aplikujesz jako <strong>{person.name}</strong>.
            </p>
          </header>
          <section className="application-form-section" aria-labelledby="application-cv-title">
            <h3 id="application-cv-title">Twoje CV</h3>
            <p className="application-help">Do aplikacji dołączymy CV z Twojego profilu.</p>
            <CvAttachment
              candidateId={person.id}
              fallbackText={person.cv}
              layout="row"
              contextLabel="CV z Twojego profilu"
            />
          </section>
          <section
            className="application-form-section application-answer"
            aria-labelledby="application-scope-title"
          >
            <h3 id="application-scope-title">Zakres Twojej pracy</h3>
            <p className="application-question">
              <span className="application-question-label">Pytanie od rekrutera</span>
              {question}
            </p>
            <p className="application-help">
              Pytanie przygotowane z pomocą AI i zatwierdzone przez rekrutera.
            </p>
            {legacyAnswer && !draft?.scope && (
              <details className="application-legacy">
                <summary>Wcześniejsza wersja szkicu</summary>
                <p>{legacyAnswer}</p>
              </details>
            )}
            {scopeFields.map((field) => (
              <div className="application-scope-field" key={field}>
                <Field label={scopeLabels[field]}>
                  <Textarea
                    id={`scope-${field}`}
                    disabled={submitted}
                    readOnly={field === "own" && ownLocked}
                    required
                    minLength={MIN_SCOPE_FIELD_LENGTH}
                    maxLength={12000}
                    aria-invalid={fieldInvalid(field) || undefined}
                    aria-describedby={`scope-${field}-hint scope-${field}-help`}
                    value={fields[field]}
                    onChange={(e) => {
                      setFields({ ...fields, [field]: e.target.value });
                      setConsent(false);
                    }}
                  />
                </Field>
                <p id={`scope-${field}-hint`} className="application-help">
                  {SCOPE_HINTS[field]}
                  {field === "own" && ownLocked
                    ? " Pole jest zablokowane, bo pytania głosowe powstały z tego opisu. Aby go zmienić, zacznij dopytanie od nowa."
                    : ""}
                </p>
                <p
                  id={`scope-${field}-help`}
                  role={fieldInvalid(field) ? "alert" : undefined}
                  className={
                    fieldInvalid(field) ? "error-message" : "text-sm text-muted-foreground"
                  }
                >
                  {fieldInvalid(field)
                    ? `To pole jest za krótkie. Wpisz co najmniej ${MIN_SCOPE_FIELD_LENGTH} znaków (obecnie: ${fieldLength(field)}).`
                    : `Minimum ${MIN_SCOPE_FIELD_LENGTH} znaków. Obecnie: ${fieldLength(field)}.`}
                </p>
              </div>
            ))}
            <div className="application-scope-field">
              <Field label="Link lub próbka pracy (opcjonalnie)">
                <Input
                  id="scope-evidence"
                  type="url"
                  inputMode="url"
                  disabled={submitted}
                  maxLength={500}
                  placeholder="https://"
                  aria-invalid={urlInvalid || undefined}
                  aria-describedby="scope-evidence-help"
                  value={evidenceUrl}
                  onChange={(e) => {
                    setEvidenceUrl(e.target.value);
                    setConsent(false);
                  }}
                />
              </Field>
              <p
                id="scope-evidence-help"
                role={urlInvalid ? "alert" : undefined}
                className={urlInvalid ? "error-message" : "application-help"}
              >
                {urlInvalid
                  ? "Podaj adres zaczynający się od http:// lub https://."
                  : "Link do pracy, próbka projektu albo strona, na której da się sprawdzić Twój wkład. Nie jest wymagany od każdego."}
              </p>
            </div>
            <ScopeAssistant
              value={fields}
              question={question}
              evidenceUrl={evidenceUrl}
              disabled={submitted || ownLocked}
              disabledReason={
                ownLocked
                  ? "Asystent stylu jest wyłączony, bo trwa dopytanie głosowe z Twojego opisu."
                  : undefined
              }
              onApply={(next) => {
                // The questions are built from "own"; it never changes while they exist.
                setFields(ownLocked ? { ...next, own: fields.own } : next);
                setConsent(false);
              }}
            />
            <VoiceFollowUp
              own={fields.own}
              ownReady={fieldLength("own") >= MIN_SCOPE_FIELD_LENGTH}
              session={voiceSession}
              disabled={submitted}
              showError={voiceMissing && !voiceDone}
              onChange={(next) => {
                persistVoice(next);
                setConsent(false);
              }}
              onEvent={(event) => run({ type: "session_event", jobId: job.id, event })}
              onRestart={() => setRestartOpen(true)}
            />
            <ConfirmDialog
              open={restartOpen}
              onOpenChange={setRestartOpen}
              title="Zacząć dopytanie od nowa?"
              description="Pytania i wszystkie nagrania zostaną usunięte, a pole „Co zrobiłem sam” znów będzie można zmienić. Nowe pytania powstaną z nowego opisu."
              label="Usuń i zacznij od nowa"
              pending={false}
              onConfirm={restartVoice}
            />
          </section>
          <div className="application-form-section application-submit">
            <label className="application-consent">
              <Checkbox
                id="application-consent"
                disabled={submitted}
                checked={consent}
                onCheckedChange={(v) => setConsent(v)}
                aria-invalid={consentInvalid || undefined}
                aria-describedby={consentInvalid ? "application-consent-error" : undefined}
                aria-label="Zatwierdzam treść i przesłanie aplikacji"
              />
              <span>
                Zatwierdzam treść trzech pól zakresu pracy, odpowiedzi głosowe i przesłanie profilu
                oraz przykładowego CV pracodawcy. Rekruter i hiring manager mogą odsłuchać nagrania.
              </span>
            </label>
            {consentInvalid && (
              <p id="application-consent-error" className="error-message" role="alert">
                Zatwierdź treść aplikacji i jej przesłanie pracodawcy.
              </p>
            )}
            <div className="application-actions">
              <Button
                ref={sendButton}
                type="submit"
                disabled={submitted}
                className="application-send"
              >
                {submitted && <CheckCircle2 aria-hidden="true" />}
                {submitted ? "Wysłano!" : "Wyślij aplikację"}
              </Button>
              <Button
                type="button"
                disabled={submitted}
                variant="outline"
                onClick={() => {
                  if (
                    run({
                      type: "draft",
                      jobId: job.id,
                      notes,
                      generated,
                      answer: legacyAnswer,
                      scope: scopeDraft,
                    })
                  ) {
                    // Captured here: the voice step also saves the draft without the candidate asking.
                    captureEvent("application_draft_saved", {
                      persona_role: person.role,
                      job_id: job.id,
                    });
                    setMessage("Szkic został zapisany.");
                  }
                }}
              >
                Zapisz szkic
              </Button>
            </div>
            <p
              role="status"
              className={submitted || !message ? "sr-only" : "application-save-status"}
            >
              {submitted ? "Wysłano aplikację. Otwieramy listę Twoich aplikacji." : message}
            </p>
            <p className="application-help">
              Prototyp: aplikacja zostaje w tym przeglądarkowym scenariuszu.
            </p>
          </div>
        </form>
      </div>
      <ConfettiBurst origin={confettiOrigin} />
    </section>
  );
}
export function ApplicationsPage({ employer = false }: { employer?: boolean }) {
  const { state } = usePrototype();
  const person = currentPerson(state)!;
  const [query, setQuery] = useState("");
  const [params] = useSearchParams();
  const applications = state.applications.filter(
    (x) =>
      (employer ? x.companyId === person.companyId : x.candidateId === person.id) &&
      `${x.candidateName} ${x.jobTitle}`
        .toLocaleLowerCase("pl")
        .includes(query.toLocaleLowerCase("pl")),
  );
  return (
    <>
      <PageTitle>{employer ? "Kandydaci" : "Moje aplikacje"}</PageTitle>
      {params.has("wyslano") && (
        <Notice>
          <CheckCircle2 className="inline size-5" /> Aplikacja została wysłana.
        </Notice>
      )}
      <Field label={employer ? "Szukaj kandydata lub oferty" : "Szukaj oferty"}>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} />
      </Field>
      <div className="mt-6 space-y-4">
        {applications.length ? (
          applications.map((a) => (
            <article className="prototype-panel" key={a.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <Link
                    className="text-xl font-semibold text-[var(--gui-link)]"
                    to={`${employer ? "/app/kandydaci" : "/app/aplikacje"}/${a.id}`}
                  >
                    {employer ? a.candidateName : a.jobTitle}
                  </Link>
                  <p className="my-3 text-muted-foreground">
                    {employer
                      ? a.jobTitle
                      : state.companies.find((x) => x.id === a.companyId)?.name}
                  </p>
                  <p>{stageLabels[a.stage]}</p>
                </div>
                <MatchScore score={a.score} />
              </div>
              {employer && <p className="mt-4 text-muted-foreground">{a.summary}</p>}
            </article>
          ))
        ) : (
          <Empty>Brak aplikacji spełniających kryteria.</Empty>
        )}
      </div>
    </>
  );
}
export function ApplicationDetail({ employer = false }: { employer?: boolean }) {
  const { id } = useParams();
  const { state } = usePrototype();
  const person = currentPerson(state)!;
  const application = state.applications.find(
    (x) =>
      x.id === id && (employer ? x.companyId === person.companyId : x.candidateId === person.id),
  );
  if (!application) return <NotFound />;
  if (employer) return <RecruitingApplication key={application.id} application={application} />;
  return <CandidateApplication key={application.id} application={application} />;
}
