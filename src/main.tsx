import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./components/App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ErrorFallback } from "./components/ErrorFallback";
import { SettingsProvider } from "./contexts/SettingsProvider";
import { i18n } from "./lib/i18n";
import "./styles/app.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* Captures React render errors. Reporting is a no-op until telemetry is
        initialized (production + opted in); see src/lib/telemetry.ts. */}
    <ErrorBoundary fallback={<ErrorFallback />}>
      <SettingsProvider>
        <App />
      </SettingsProvider>
    </ErrorBoundary>
  </StrictMode>,
);

// Too large for the startup script, and first read when an editor or a dialog opens.
i18n.loadNamespaces("settings");
