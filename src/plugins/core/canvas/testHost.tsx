import { type RenderOptions, render } from "@testing-library/react";
import { createInstance } from "i18next";
import type { ComponentType, ReactNode } from "react";
import { CanvasContext, type CanvasHost } from "./canvasContext";
import en from "./locales/en.json";

const i18n = createInstance({ lng: "en", resources: { en: { translation: en } } });
void i18n.init({ initAsync: false, interpolation: { escapeValue: false } });

export const t: CanvasHost["t"] = (key, values) => i18n.t(key, values ?? {});

type Services = Omit<CanvasHost, "t" | "filePath" | "workspaceRoot" | "openEdits" | "onTextLost">;

/** `render` for parts of a board at /ws/boards/plan.canvas, with the app's `services` around it. */
export function boardRenderer(services: Services, Surfaces: ComponentType) {
  return (ui: ReactNode, over: Partial<CanvasHost> = {}, options: RenderOptions = {}) => {
    const host: CanvasHost = {
      ...services,
      t,
      filePath: "/ws/boards/plan.canvas",
      workspaceRoot: "/ws",
      openEdits: new Set(),
      onTextLost: () => {},
      ...over,
    };
    const wrapper = ({ children }: { children: ReactNode }) => (
      <CanvasContext.Provider value={host}>{children}</CanvasContext.Provider>
    );
    // A root of its own, as in the app: events from a card's markdown reach the
    // board through the DOM, not through the app's React tree.
    render(<Surfaces />);
    return render(ui, { ...options, wrapper });
  };
}
