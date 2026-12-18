import type { Disposer } from "@/lib/plugins/types";

export type Leaflet = typeof import("leaflet");

/** Loads Leaflet and its stylesheet once, for the first map drawn. */
export function createLeafletLoader(addStyles: (css: string) => Disposer): () => Promise<Leaflet> {
  let loading: Promise<Leaflet> | null = null;

  const load = async () => {
    const [leaflet, { default: styles }] = await Promise.all([
      import("leaflet"),
      import("leaflet/dist/leaflet.css?inline"),
    ]);
    // Added after activate: if the plugin was turned off meanwhile, the
    // registration is torn down at once.
    addStyles(styles);
    return leaflet;
  };

  return () => {
    if (!loading) {
      loading = load();
      // So the next map tries again.
      loading.catch(() => {
        loading = null;
      });
    }
    return loading;
  };
}
