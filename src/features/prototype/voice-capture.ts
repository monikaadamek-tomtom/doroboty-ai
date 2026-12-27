import { VOICE_MAX_DURATION_MS, type VoiceUnavailableReason } from "./voice-schema";

export type VoiceTake = {
  audio: Blob;
  durationMs: number;
  /** Recognized speech; empty when nothing was understood. */
  heard: string;
};
export interface VoiceRecording {
  stop(): Promise<VoiceTake>;
  cancel(): void;
}
export class VoiceUnavailableError extends Error {
  constructor(readonly reason: VoiceUnavailableReason) {
    super(reason);
  }
}
/** Port for capturing and transcribing one spoken answer. */
export interface VoicePort {
  /** Null when recording and recognition can start, otherwise the reason they cannot. */
  availability(): VoiceUnavailableReason | null;
  /** Rejects with VoiceUnavailableError. */
  start(onAutoStop?: () => void): Promise<VoiceRecording>;
}

type RecognitionResult = { 0: { transcript: string }; isFinal: boolean; length: number };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecognitionConstructor = new () => Recognition;
function recognitionConstructor(): RecognitionConstructor | null {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Upper bound on recognition restarts in one recording, against a tight error loop. */
const MAX_RESTARTS = 30;

function mapMediaError(error: unknown): VoiceUnavailableReason {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "permission_denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "no_microphone";
  return "recording_failed";
}

/** Browser implementation: MediaRecorder for the audio, Web Speech API (pl-PL) for the text. */
export const browserVoicePort: VoicePort = {
  availability() {
    if (!navigator.mediaDevices?.getUserMedia) return "no_microphone";
    if (typeof MediaRecorder === "undefined") return "recording_failed";
    if (!recognitionConstructor()) return "no_speech_recognition";
    return null;
  },
  async start(onAutoStop) {
    const reason = browserVoicePort.availability();
    if (reason) throw new VoiceUnavailableError(reason);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      throw new VoiceUnavailableError(mapMediaError(error));
    }
    const release = () => stream.getTracks().forEach((track) => track.stop());
    const chunks: Blob[] = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch {
      release();
      throw new VoiceUnavailableError("recording_failed");
    }
    const recognition = new (recognitionConstructor()!)();
    recognition.lang = "pl-PL";
    recognition.continuous = true;
    recognition.interimResults = false;
    let heard = "";
    let recognitionError = "";
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++)
        if (event.results[i].isFinal) heard += `${event.results[i][0].transcript} `;
    };
    recognition.onerror = (event) => {
      recognitionError = event.error ?? "error";
    };
    // Chrome ends continuous recognition on its own (initial silence, network errors, long
    // sessions) while the recorder keeps going. Restart it until the recording is stopped, so the
    // transcript covers the whole answer. Permission errors end it for good.
    let active = true;
    let restarts = 0;
    let resolveEnded: () => void = () => {};
    const recognitionEnded = new Promise<void>((resolve) => {
      resolveEnded = resolve;
    });
    recognition.onend = () => {
      const denied =
        recognitionError === "not-allowed" || recognitionError === "service-not-allowed";
      if (active && !denied && recorder.state === "recording" && restarts < MAX_RESTARTS) {
        restarts += 1;
        try {
          recognition.start();
          return;
        } catch {
          // cannot restart: keep what was recognized so far
        }
      }
      resolveEnded();
    };
    const recorderStopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    const startedAt = Date.now();
    recorder.start();
    try {
      recognition.start();
    } catch {
      recorder.stop();
      release();
      throw new VoiceUnavailableError("no_speech_recognition");
    }
    let stopping: Promise<VoiceTake> | null = null;
    const finish = () =>
      (stopping ??= (async () => {
        active = false;
        window.clearTimeout(timer);
        if (recorder.state !== "inactive") recorder.stop();
        try {
          recognition.stop();
        } catch {
          // already stopped
        }
        await Promise.race([
          Promise.all([recorderStopped, recognitionEnded]),
          new Promise((resolve) => window.setTimeout(resolve, 4000)),
        ]);
        release();
        if (recognitionError === "not-allowed" || recognitionError === "service-not-allowed")
          throw new VoiceUnavailableError("no_speech_recognition");
        const type = recorder.mimeType || "audio/webm";
        return {
          audio: new Blob(chunks, { type }),
          durationMs: Math.min(VOICE_MAX_DURATION_MS, Date.now() - startedAt),
          heard: heard.replace(/\s+/g, " ").trim(),
        };
      })());
    const timer = window.setTimeout(() => {
      onAutoStop?.();
    }, VOICE_MAX_DURATION_MS);
    return {
      stop: finish,
      cancel() {
        active = false;
        window.clearTimeout(timer);
        try {
          recognition.abort();
        } catch {
          // ignore
        }
        if (recorder.state !== "inactive") recorder.stop();
        release();
      },
    };
  },
};
