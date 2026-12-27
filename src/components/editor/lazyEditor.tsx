import { type ComponentProps, lazy, Suspense } from "react";
import { i18n } from "@/lib/i18n";

// CodeMirror is heavy (about 240 KB gzip). Only load it when a tab actually enters
// edit or split mode: readers who never edit shouldn't pay for it. Suspense
// is wrapped here so callers can use these as drop-in replacements for the
// underlying components without thinking about lazy/Suspense plumbing.
// The editor reads its find panel's text once, so that has to be there first.
const loadText = () => i18n.loadNamespaces("settings");

const MarkdownEditorLazy = lazy(async () => {
  const [m] = await Promise.all([import("./MarkdownEditor"), loadText()]);
  return { default: m.MarkdownEditor };
});

const SplitViewLazy = lazy(async () => {
  const [m] = await Promise.all([import("./SplitView"), loadText()]);
  return { default: m.SplitView };
});

export function MarkdownEditor(props: ComponentProps<typeof MarkdownEditorLazy>) {
  return (
    <Suspense fallback={null}>
      <MarkdownEditorLazy {...props} />
    </Suspense>
  );
}

export function SplitView(props: ComponentProps<typeof SplitViewLazy>) {
  return (
    <Suspense fallback={null}>
      <SplitViewLazy {...props} />
    </Suspense>
  );
}
