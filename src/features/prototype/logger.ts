import posthog from "posthog-js";

// The only log lines sent to PostHog Logs; the browser console is not forwarded.
// Attributes carry fixed values only, never error messages or text typed by a person.
type Level = "info" | "warn" | "error";

export function sendLog(level: Level, message: string, attributes?: Record<string, string>) {
  if (posthog.__loaded) posthog.logger[level](message, attributes);
}
