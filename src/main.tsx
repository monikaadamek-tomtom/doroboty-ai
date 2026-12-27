import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./features/prototype/app";
import { RenderErrorBoundary } from "./features/prototype/error-boundary";
import "./app/globals.css";
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RenderErrorBoundary standalone>
      <App />
    </RenderErrorBoundary>
  </StrictMode>,
);
