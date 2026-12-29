import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { initialState, purgeableAudioIds, transition, type Action, type State } from "./model";
import { browserAudioStore } from "./audio-store";
import { captureAction } from "./analytics";
import { sendLog } from "./logger";
import {
  STORAGE_KEY,
  parseState,
  readState,
  saveState,
  serializeState,
  type StoragePort,
} from "./storage";
function browserStorage(): StoragePort | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
function useStore() {
  const [loaded] = useState(() => readState(browserStorage()));
  const [state, setState] = useState(loaded.state);
  const [issue, setIssue] = useState(loaded.issue);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(loaded.blocked);
  // Another tab saved the scenario after this one loaded it. While set, this tab does not
  // write, so it cannot silently overwrite the other tab's changes.
  const [conflict, setConflict] = useState(false);
  // Bumped when another tab's save is loaded so open forms are rebuilt from it.
  const [revision, setRevision] = useState(0);
  const latest = useRef(state);
  const blockedRef = useRef(loaded.blocked);
  const conflictRef = useRef(false);
  // Recordings of closed recruitments and stale orphans are deleted after every change.
  async function sweepRecordings() {
    const audio = browserAudioStore();
    if (!audio || blockedRef.current || conflictRef.current) return;
    try {
      const ids = purgeableAudioIds(latest.current, await audio.list());
      if (ids.length && !blockedRef.current && !conflictRef.current) await audio.deleteMany(ids);
    } catch {
      // Recordings are best effort; the next change tries again.
    }
  }
  function resolveConflict() {
    conflictRef.current = false;
    setConflict(false);
  }
  // Take over what the other tab saved; unsaved changes made here since then are dropped.
  function adoptOtherTab() {
    const other = readState(browserStorage());
    if (other.blocked || other.issue) {
      setError(
        "Zapis z drugiej karty jest nieczytelny. Pobierz go w ustawieniach danych albo zachowaj zmiany z tej karty.",
      );
      return;
    }
    latest.current = other.state;
    setState(other.state);
    setRevision((n) => n + 1);
    setError("");
    resolveConflict();
    void sweepRecordings();
  }
  // Overwrite the other tab's save with the state of this tab.
  function keepThisTab() {
    commit(latest.current, true);
  }
  function commit(next: State, replace = false) {
    latest.current = next;
    setState(next);
    setError("");
    if ((blocked || conflictRef.current) && !replace) return;
    try {
      saveState(browserStorage(), next);
      setIssue("");
      if (replace) {
        setBlocked(false);
        blockedRef.current = false;
        resolveConflict();
      }
      void sweepRecordings();
    } catch (e) {
      setIssue((e as Error).message);
      sendLog("error", "scenario save failed", { error_type: (e as Error).name });
    }
  }
  function run(action: Action) {
    const before = latest.current;
    try {
      commit(transition(before, action));
      captureAction(before, latest.current, action);
      return true;
    } catch (e) {
      sendLog("warn", "scenario action rejected", {
        action: action.type,
        error_type: e instanceof Error ? e.name : typeof e,
      });
      setError(
        e instanceof Error && e.name !== "ZodError"
          ? e.message
          : "Sprawdź poprawność i długość wprowadzonych danych.",
      );
      return false;
    }
  }
  function importState(raw: string) {
    try {
      const next = parseState(raw);
      commit(next, true);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }
  useEffect(() => {
    document.documentElement.classList.remove("dark");
    void sweepRecordings();
    function onStorage(e: StorageEvent) {
      const storage = browserStorage();
      if (!storage || e.storageArea !== storage || blockedRef.current) return;
      // key === null means another tab cleared all local storage.
      if (e.key !== null && e.key !== STORAGE_KEY) return;
      if (e.newValue === serializeState(latest.current)) return;
      conflictRef.current = true;
      setConflict(true);
      sendLog("warn", "scenario storage conflict");
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return {
    state,
    issue,
    error,
    blocked,
    conflict,
    revision,
    adoptOtherTab,
    keepThisTab,
    original: loaded.original,
    run,
    importState,
    clearError: () => setError(""),
    reset: () => {
      commit(initialState(), true);
      void browserAudioStore()?.clear();
    },
  };
}
type Store = ReturnType<typeof useStore>;
const Context = createContext<Store | null>(null);
export function PrototypeProvider({ children }: { children: ReactNode }) {
  const store = useStore();
  return <Context.Provider value={store}>{children}</Context.Provider>;
}
export function usePrototype() {
  const store = useContext(Context);
  if (!store) throw new Error("PrototypeProvider is required");
  return store;
}
