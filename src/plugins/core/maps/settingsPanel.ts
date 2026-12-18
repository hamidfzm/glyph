import type { I18nApi, MountContribution } from "@/lib/plugins/types";
import type { BasemapSetting } from "./basemap";
import { MAPS_NAMESPACE } from "./createMapRenderer";

/** The basemap switch, under the Maps row in Settings > Plugins. */
export function createSettingsPanel(i18n: I18nApi, basemap: BasemapSetting): MountContribution {
  const t = (key: string) => i18n.t(`${MAPS_NAMESPACE}:${key}`);

  return {
    id: "settings",
    mount(el, registerCleanup) {
      const label = document.createElement("label");
      label.className = "glyph-map-setting";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = basemap.isOn();
      checkbox.addEventListener("change", () => basemap.set(checkbox.checked));
      const text = document.createElement("span");
      label.append(checkbox, text);

      const applyLabels = () => {
        text.textContent = t("basemapSetting");
      };
      applyLabels();
      registerCleanup(i18n.onLanguageChange(applyLabels));
      // The switch may be flipped in another window while this one shows it.
      registerCleanup(
        basemap.onChange(() => {
          checkbox.checked = basemap.isOn();
        }),
      );
      el.append(label);
    },
  };
}
