import { PageTitle } from "./shell";
import { usePrototype } from "./store";
import { sessionEventLabels } from "./voice-schema";

const eventTime = new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeStyle: "short" });
function SessionEvents() {
  const { state } = usePrototype();
  const events = [...state.sessionEvents].reverse();
  return (
    <section className="prototype-panel prototype-form" aria-labelledby="session-events-title">
      <h2 id="session-events-title">Zdarzenia sesji</h2>
      <p>
        Dane do prowadzenia sesji, nie błędy do naprawienia. Kandydat, który nie mógł nagrać
        odpowiedzi głosowej, widzi prośbę o kontakt z prowadzącym. Tu nie ma treści odpowiedzi.
      </p>
      {events.length === 0 ? (
        <p>Brak zdarzeń.</p>
      ) : (
        <table className="session-events">
          <thead>
            <tr>
              <th scope="col">Czas</th>
              <th scope="col">Kandydat</th>
              <th scope="col">Oferta</th>
              <th scope="col">Zdarzenie</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id}>
                <td>
                  <time dateTime={event.at}>{eventTime.format(new Date(event.at))}</time>
                </td>
                <td>{state.people.find((x) => x.id === event.candidateId)?.name ?? "—"}</td>
                <td>{state.jobs.find((x) => x.id === event.jobId)?.title ?? "—"}</td>
                <td>{sessionEventLabels[event.type]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function CasePage() {
  return (
    <>
      <PageTitle>Materiały case study</PageTitle>
      <SessionEvents />
      <section className="prototype-panel prototype-form">
        <h2>Etap początkowy</h2>
        <p>
          Zespół chce zwiększyć liczbę ukończonych aplikacji. Sprawdź, gdzie użytkownicy rezygnują i
          co dzieje się po wysłaniu zgłoszenia.
        </p>
        <p>
          Dane historyczne są osobnym materiałem dydaktycznym. Twoje działania w prototypie nie
          zmieniają tych wyników.
        </p>
        <a
          className="text-[var(--gui-link)] underline"
          href={`${import.meta.env.BASE_URL}case/baseline.csv`}
          download
        >
          Pobierz dane etapu początkowego
        </a>
      </section>
    </>
  );
}
