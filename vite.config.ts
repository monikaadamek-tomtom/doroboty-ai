import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// Identifies the build in the manual error report: the host's commit SHA when it provides one.
const buildId = (process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "local").slice(
  0,
  12,
);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
