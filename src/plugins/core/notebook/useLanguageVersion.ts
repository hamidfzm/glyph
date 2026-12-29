import { useEffect, useState } from "react";
import type { I18nApi } from "@/lib/plugins/types";

/**
 * Counts the app's language switches. A component that reads its strings
 * through `ctx.i18n.t` while rendering calls this to render again after one.
 */
export function useLanguageVersion(i18n: Pick<I18nApi, "onLanguageChange">): number {
  const [version, setVersion] = useState(0);
  useEffect(() => i18n.onLanguageChange(() => setVersion((v) => v + 1)), [i18n]);
  return version;
}
