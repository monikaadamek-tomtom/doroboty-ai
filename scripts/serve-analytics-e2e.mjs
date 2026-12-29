// Serves a separate production build with a fake PostHog key so the browser tests can check the
// consent banner and the exact events. The regular build has no key and sends nothing.
import { build, preview } from "vite";

process.env.VITE_POSTHOG_KEY = "phc_e2e_not_a_real_key";
process.env.VITE_POSTHOG_HOST = "https://eu.i.posthog.com";
const outDir = "dist-analytics";
await build({ logLevel: "error", build: { outDir, emptyOutDir: true } });
const server = await preview({
  logLevel: "error",
  build: { outDir },
  preview: { host: "127.0.0.1", port: 3108, strictPort: true },
});
server.printUrls();
