import { useEffect, useState } from "react";
import type { AudioStore } from "./audio-store";

/** Player for one stored recording, with explicit text when it is gone. */
export function AttemptAudio({
  audioId,
  label,
  retained,
  store,
}: {
  audioId: string;
  label: string;
  /** False after the recruitment closed: the recording was deliberately deleted. */
  retained: boolean;
  store: AudioStore | null;
}) {
  const [loaded, setLoaded] = useState<{ audioId: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!retained || !store) return;
    let cancelled = false;
    let url: string | null = null;
    store
      .get(audioId)
      .then((blob) => {
        if (cancelled) return;
        url = blob ? URL.createObjectURL(blob) : null;
        setLoaded({ audioId, url });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ audioId, url: null });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [audioId, retained, store]);
  if (!retained)
    return <p className="voice-audio-note">Nagranie usunięto po zamknięciu rekrutacji.</p>;
  if (!store) return <p className="voice-audio-note">Nagranie niedostępne w tej przeglądarce.</p>;
  if (!loaded || loaded.audioId !== audioId)
    return <p className="voice-audio-note">Wczytywanie nagrania…</p>;
  if (!loaded.url)
    return <p className="voice-audio-note">Nagranie niedostępne w tej przeglądarce.</p>;
  return (
    <audio className="voice-audio" controls preload="none" src={loaded.url} aria-label={label} />
  );
}
