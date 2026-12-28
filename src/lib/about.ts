import { getVersion } from "@tauri-apps/api/app";
import { message } from "@tauri-apps/plugin-dialog";
import type { TFunction } from "i18next";

/** The About box, which macOS draws itself. */
export async function showAbout(t: TFunction<"menu">): Promise<void> {
  const version = await getVersion();
  await message(t("aboutText", { version }), { title: t("about") });
}
