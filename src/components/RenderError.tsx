import { useTranslation } from "react-i18next";

/**
 * Stands in for the one piece of content whose render threw (see ErrorBoundary).
 * The attribute is how an export finds it and refuses (see refuseRenderError).
 */
export function RenderError() {
  const { t } = useTranslation("common");
  return (
    <p
      role="alert"
      data-render-error=""
      className="flex-1 p-4 text-center text-[var(--color-text-secondary)]"
    >
      {t("error.content")}
    </p>
  );
}
