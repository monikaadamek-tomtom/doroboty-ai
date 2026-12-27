import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { isEvidenceUrl, scopeFields, type ScopeField, type ScopeFields } from "./model";
import { ScopeView, scopeLabels } from "./scope-view";
import {
  resolvedFields,
  reviewStyle,
  setHunkStatus,
  type Hunk,
  type Review,
  type StyleModel,
} from "./style-assistant";

const flagText = {
  ok: "",
  confirm: "Do potwierdzenia",
  blocked: "Odrzucona automatycznie",
} as const;

function HunkRow({
  hunk,
  onStatus,
}: {
  hunk: Hunk;
  onStatus: (status: "accepted" | "rejected") => void;
}) {
  const blocked = hunk.flag === "blocked";
  const label = scopeLabels[hunk.field];
  return (
    <li className="scope-hunk" data-flag={hunk.flag} data-status={hunk.status}>
      <p className="scope-hunk-field">
        {label}
        {hunk.flag !== "ok" && <strong className="scope-hunk-flag">{flagText[hunk.flag]}</strong>}
      </p>
      <p className="scope-hunk-diff">
        <del>{hunk.before.trim() === "" ? "(brak)" : hunk.before}</del>
        <span aria-hidden="true"> → </span>
        <span className="sr-only"> zamiana na </span>
        <ins>{hunk.after.trim() === "" ? "(usunięto)" : hunk.after}</ins>
      </p>
      {hunk.reason && <p className="scope-hunk-reason">{hunk.reason}</p>}
      <div className="scope-hunk-actions">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocked}
          aria-pressed={hunk.status === "accepted"}
          aria-label={`${hunk.flag === "confirm" ? "Potwierdzam i akceptuję" : "Akceptuj"} zmianę w polu ${label}`}
          onClick={() => onStatus("accepted")}
        >
          {hunk.flag === "confirm" ? "Potwierdzam i akceptuję" : "Akceptuj"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocked}
          aria-pressed={hunk.status === "rejected"}
          aria-label={`Odrzuć zmianę w polu ${label}`}
          onClick={() => onStatus("rejected")}
        >
          Odrzuć
        </Button>
        <span className="scope-hunk-state">
          {hunk.status === "accepted"
            ? "Zaakceptowano"
            : hunk.status === "rejected"
              ? "Odrzucono"
              : "Czeka na decyzję"}
        </span>
      </div>
    </li>
  );
}

/**
 * Style assistant for the scope fields. It only proposes edits to the candidate's own wording:
 * every change is shown as a diff, new numbers are rejected and new names need confirmation.
 */
export function ScopeAssistant({
  value,
  question,
  evidenceUrl,
  disabled,
  disabledReason,
  onApply,
  model,
}: {
  value: ScopeFields;
  question: string;
  evidenceUrl: string;
  disabled?: boolean;
  disabledReason?: string;
  onApply: (fields: ScopeFields) => void;
  model?: StyleModel;
}) {
  const [review, setReview] = useState<Review | null>(null);
  const [base, setBase] = useState<ScopeFields | null>(null);
  const [message, setMessage] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const stale =
    base !== null && scopeFields.some((field: ScopeField) => value[field] !== base[field]);
  // A disabled assistant (for example while "own" is locked by the voice follow-up) hides an open
  // proposal, so it cannot be applied to a field the candidate cannot edit.
  const open = review !== null && base !== null && !stale && !disabled;
  const resolved = open ? resolvedFields(base, review) : value;
  const hunks = open ? review.hunks : [];
  const accepted = hunks.filter((hunk) => hunk.status === "accepted").length;
  const pending = hunks.filter(
    (hunk) => hunk.flag !== "blocked" && hunk.status === "pending",
  ).length;

  function propose() {
    const next = reviewStyle(value, model);
    if (next.hunks.length === 0) {
      setReview(null);
      setBase(null);
      setMessage("Nie znaleziono nic do poprawy w stylu. Twój tekst zostaje bez zmian.");
      return;
    }
    setReview(next);
    setBase({ ...value });
    const blocked = next.hunks.filter((hunk) => hunk.flag === "blocked").length;
    setMessage(
      `Znaleziono zmian: ${next.hunks.length}.${blocked ? ` Odrzucono automatycznie: ${blocked}.` : ""} Żadna nie jest zastosowana, dopóki jej nie zaakceptujesz.`,
    );
  }
  function close(text: string) {
    setReview(null);
    setBase(null);
    setMessage(text);
    trigger.current?.focus();
  }

  return (
    <section className="scope-assistant" aria-labelledby="scope-assistant-title">
      <h3 id="scope-assistant-title">Asystent stylu (opcjonalny)</h3>
      <p className="application-help">
        Poprawia tylko styl, interpunkcję i porządek w każdym polu osobno. Nie zmienia zakresu, nie
        przenosi treści między polami i nie dopisuje faktów ani liczb. Decydujesz o każdej zmianie.
      </p>
      <Button ref={trigger} type="button" variant="outline" disabled={disabled} onClick={propose}>
        {open || stale ? "Zaproponuj poprawki jeszcze raz" : "Popraw styl i porządek"}
      </Button>
      {disabled && disabledReason && <p className="application-help">{disabledReason}</p>}
      <p
        role="status"
        className={
          message && !(disabled && review !== null && !stale)
            ? "application-help scope-assistant-status"
            : "sr-only"
        }
      >
        {stale
          ? "Tekst zmienił się po przygotowaniu propozycji, więc propozycja wygasła. Poproś o nową."
          : disabled && review !== null
            ? ""
            : message}
      </p>
      {open && (
        <>
          <ul className="scope-hunks" aria-label="Proponowane zmiany">
            {hunks.map((hunk) => (
              <HunkRow
                key={hunk.id}
                hunk={hunk}
                onStatus={(status) => setReview(setHunkStatus(review, hunk.id, status))}
              />
            ))}
          </ul>
          <div className="scope-preview">
            <ScopeView
              heading="Tak zobaczy to firma"
              scope={{
                question,
                ...resolved,
                // Only a link that would pass on submit is shown as a link.
                evidenceUrl:
                  evidenceUrl.trim() && isEvidenceUrl(evidenceUrl) ? evidenceUrl.trim() : undefined,
              }}
            />
          </div>
          <div className="application-actions">
            <Button
              type="button"
              onClick={() => {
                onApply(resolved);
                close(
                  accepted
                    ? `Zastosowano zaakceptowane zmiany: ${accepted}.`
                    : "Nie zastosowano żadnych zmian.",
                );
              }}
            >
              {accepted ? `Zastosuj zaakceptowane (${accepted})` : "Zamknij bez zmian"}
            </Button>
            {accepted > 0 && (
              <Button type="button" variant="outline" onClick={() => close("Zamknięto bez zmian.")}>
                Odrzuć wszystko
              </Button>
            )}
            {pending > 0 && (
              <span className="application-help">Zmiany bez decyzji nie zostaną zastosowane.</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
