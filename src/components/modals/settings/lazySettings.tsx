import { type ComponentProps, lazy, Suspense } from "react";
import { i18n } from "@/lib/i18n";

// The settings UI (modal shell, its tabs including the plugin marketplace, and
// form controls) isn't needed at launch and most sessions never open it, so
// keep it out of the main bundle and load it on demand. Suspense is wrapped
// here so callers use this as a drop-in replacement without thinking about the
// lazy/Suspense plumbing. AppModals only mounts this when the modal is actually
// open, so the chunk loads on first open. Its text is on the way since startup.
const SettingsModalLazy = lazy(async () => {
  const [m] = await Promise.all([import("./SettingsModal"), i18n.loadNamespaces("settings")]);
  return { default: m.SettingsModal };
});

export function SettingsModal(props: ComponentProps<typeof SettingsModalLazy>) {
  return (
    <Suspense fallback={null}>
      <SettingsModalLazy {...props} />
    </Suspense>
  );
}
