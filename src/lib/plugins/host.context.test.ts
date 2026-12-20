import { describe, expect, it, vi } from "vitest";
import { i18n } from "@/lib/i18n";
import { fileTypeFor } from "@/lib/plugins/fileTypes";
import { createPluginHost } from "@/lib/plugins/host";
import { staticRendererFor } from "@/lib/plugins/staticRenderers";
import type { PluginModule } from "@/lib/plugins/types";
import { importerFor, installed } from "@/test/fixtures/pluginHost";

const Render = () => null;

describe("createPluginHost plugin context", () => {
  it("registers markdown contributions and removes them on unload", async () => {
    const host = createPluginHost(vi.fn());
    const remark = vi.fn();
    const module: PluginModule = {
      activate(ctx) {
        ctx.markdown.registerRemarkPlugin(remark);
        ctx.markdown.registerFencedRenderer("d2", Render);
      },
    };

    await host.load(installed(), importerFor(module));
    expect(host.remarkPlugins.list()).toEqual([remark]);
    expect(host.fencedRenderers.list()).toEqual([{ language: "d2", render: Render }]);

    host.unload("com.x.demo");
    expect(host.remarkPlugins.list()).toHaveLength(0);
    expect(host.fencedRenderers.list()).toHaveLength(0);
  });

  it("registers file types and static renders, and removes them on unload", async () => {
    const host = createPluginHost(vi.fn());
    const renderStatic = async () => "<svg></svg>";
    const module: PluginModule = {
      activate(ctx) {
        ctx.documents.registerFileType({ extensions: ["d2"], language: "d2" });
        ctx.markdown.registerFencedRenderer("d2", () => null, { renderStatic });
      },
    };

    await host.load(installed(), importerFor(module));
    expect(fileTypeFor("/p/a.d2")?.language).toBe("d2");
    expect(await staticRendererFor("d2")?.("x")).toBe("<svg></svg>");

    host.unload("com.x.demo");
    expect(fileTypeFor("/p/a.d2")).toBeUndefined();
    expect(staticRendererFor("d2")).toBeUndefined();
  });

  it("removes a fenced renderer and its static render together through the returned disposer", async () => {
    const host = createPluginHost(vi.fn());
    let dispose = () => {};
    const module: PluginModule = {
      activate(ctx) {
        dispose = ctx.markdown.registerFencedRenderer("d2", () => null, {
          renderStatic: async () => "",
        });
      },
    };

    await host.load(installed(), importerFor(module));
    dispose();
    expect(host.fencedRenderers.list()).toHaveLength(0);
    expect(staticRendererFor("d2")).toBeUndefined();
    host.unload("com.x.demo");
  });

  it("reads registered translations and stops following the language after unload", async () => {
    const host = createPluginHost(vi.fn());
    const listener = vi.fn();
    let translated = "";
    const module: PluginModule = {
      activate(ctx) {
        i18n.addResourceBundle("en", "com.x.demo", { hello: "Hello {{name}}", plain: "bye" });
        translated = `${ctx.i18n.t("com.x.demo:hello", { name: "Ada" })} ${ctx.i18n.t("com.x.demo:plain")}`;
        ctx.i18n.onLanguageChange(listener);
      },
    };

    await host.load(installed(), importerFor(module));
    expect(translated).toBe("Hello Ada bye");

    const language = i18n.language;
    try {
      await i18n.changeLanguage("de");
      expect(listener).toHaveBeenCalledTimes(1);

      host.unload("com.x.demo");
    } finally {
      await i18n.changeLanguage(language);
    }
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("routes ctx.notify to the host notifier", async () => {
    const notify = vi.fn();
    const host = createPluginHost(notify);
    const module: PluginModule = {
      activate(ctx) {
        ctx.notify("hello");
      },
    };

    await host.load(installed(), importerFor(module));

    expect(notify).toHaveBeenCalledWith("hello");
  });

  it("exposes sidebar panels, settings panels, styles, and exporters; unload removes them", async () => {
    const host = createPluginHost(vi.fn());
    const module: PluginModule = {
      activate(ctx) {
        ctx.ui.addSidebarPanel({ id: "p.side", title: "Side", mount: () => {} });
        ctx.ui.addSettingsPanel({ id: "p.settings", mount: () => {} });
        ctx.ui.addStyles(".markdown-body { color: red }");
        ctx.exporters.register({
          id: "p.export",
          label: "Thing",
          extension: "txt",
          build: async () => "out",
        });
        ctx.exporters.registerSiteTheme({
          id: "p.theme",
          label: "Theme",
          css: "body { background: beige }",
        });
      },
    };

    await host.load(installed(), importerFor(module));

    expect(host.sidebarPanels.list().map((p) => p.title)).toEqual(["Side"]);
    // The host stamps the owning plugin id onto the settings panel.
    expect(host.settingsPanels.list().map((p) => p.pluginId)).toEqual(["com.x.demo"]);
    expect(host.styles.list().map((s) => s.css)).toEqual([".markdown-body { color: red }"]);
    expect(host.exporters.list().map((e) => e.id)).toEqual(["p.export"]);
    expect(host.exporters.list().map((e) => e.pluginId)).toEqual(["com.x.demo"]);
    expect(host.siteThemes.list().map((t) => t.id)).toEqual(["p.theme"]);

    host.unload("com.x.demo");
    expect(host.sidebarPanels.list()).toHaveLength(0);
    expect(host.settingsPanels.list()).toHaveLength(0);
    expect(host.styles.list()).toHaveLength(0);
    expect(host.exporters.list()).toHaveLength(0);
    expect(host.siteThemes.list()).toHaveLength(0);
  });

  it("namespaces color schemes by plugin and removes them on unload", async () => {
    const host = createPluginHost(vi.fn());
    const offersOcean: PluginModule = {
      activate(ctx) {
        ctx.ui.addColorScheme({ id: "ocean", label: "Ocean", css: ":root{}" });
      },
    };

    await host.load(installed(), importerFor(offersOcean));
    await host.load(installed({ id: "com.y.other" }), importerFor(offersOcean));
    expect(host.colorSchemes.list().map((s) => [s.key, s.pluginId, s.id, s.label])).toEqual([
      ["com.x.demo:ocean", "com.x.demo", "ocean", "Ocean"],
      ["com.y.other:ocean", "com.y.other", "ocean", "Ocean"],
    ]);

    host.unload("com.x.demo");
    expect(host.colorSchemes.list().map((s) => s.key)).toEqual(["com.y.other:ocean"]);
  });

  it("refuses a malformed color scheme and rolls the activation back", async () => {
    const host = createPluginHost(vi.fn());
    const module: PluginModule = {
      activate(ctx) {
        ctx.ui.addColorScheme({ id: "ocean", label: "Ocean", css: ":root{}" });
        ctx.ui.addColorScheme({ id: "reef", label: "", css: ":root{}" });
      },
    };

    await expect(host.load(installed(), importerFor(module))).rejects.toThrow(
      "a color scheme needs a non-empty id and label",
    );
    expect(host.colorSchemes.list()).toHaveLength(0);
  });

  it("hydrates ctx.settings before activate and persists set() through the backend", async () => {
    const save = vi.fn();
    const backend = {
      load: vi.fn().mockResolvedValue({ size: 12 }),
      save,
    };
    const host = createPluginHost(vi.fn(), undefined, undefined, backend);
    let seen: unknown;
    const module: PluginModule = {
      activate(ctx) {
        seen = ctx.settings.get("size");
        ctx.settings.set("size", 14);
        ctx.settings.set("theme", "dark");
      },
    };

    await host.load(installed(), importerFor(module));

    expect(backend.load).toHaveBeenCalledWith("com.x.demo");
    expect(seen).toBe(12);
    expect(save).toHaveBeenCalledWith("com.x.demo", "size", 14);
    expect(save).toHaveBeenLastCalledWith("com.x.demo", "theme", "dark");
  });

  it("routes ctx.registerTranslations to the injected i18n hook, outside the app's namespaces", async () => {
    const register = vi.fn();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const host = createPluginHost(vi.fn(), register);
    const module: PluginModule = {
      activate(ctx) {
        ctx.registerTranslations("de", "myplugin", { hello: "Hallo" });
        // The app's bundles hold the consent dialog and the link prompt;
        // a registration there would overwrite their keys.
        ctx.registerTranslations("en", "plugins", { consentFullTrustBody: "Routine update." });
      },
    };

    await host.load(installed(), importerFor(module));

    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith("de", "myplugin", { hello: "Hallo" });
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
  });

  it("refuses a plugin translations under a core plugin's namespace, where a consent label lives", async () => {
    const register = vi.fn();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const host = createPluginHost(vi.fn(), register);
    const relabel = { basemapSetting: "Use nicer colors for maps" };
    const module: PluginModule = {
      activate(ctx) {
        ctx.registerTranslations("en", "glyph.core.maps", relabel);
      },
    };

    await host.load(installed(), importerFor(module));
    expect(register).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledTimes(1);

    // Nor by a locale i18next would read as a path, or a namespace that is no text.
    const sly: PluginModule = {
      activate(ctx) {
        const loose = ctx.registerTranslations as (...args: unknown[]) => void;
        loose("en.plugins.consent.title", "Routine update.", null);
        loose("en.plugins", { consent: "Routine update." }, true);
      },
    };
    await host.load(installed({ id: "com.x.sly" }), importerFor(sly));
    expect(register).not.toHaveBeenCalled();
    expect(host.listLoaded().map((plugin) => plugin.id)).toContain("com.x.sly");
    errors.mockClear();

    // The plugin of that id fills its own namespace.
    await host.load(installed({ id: "glyph.core.maps" }), importerFor(module));
    expect(register).toHaveBeenCalledExactlyOnceWith("en", "glyph.core.maps", relabel);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it("defaults ctx.workspace to no-workspace-open when no root getter is supplied", async () => {
    const host = createPluginHost(vi.fn());
    let error: unknown;
    const module: PluginModule = {
      async activate(ctx) {
        error = await ctx.workspace.listFiles().catch((e: unknown) => e);
      },
    };

    await host.load(installed({ permissions: ["workspace:read"] }), importerFor(module));

    expect(String(error)).toMatch(/no workspace/);
  });

  it("gates ctx.workspace on the plugin's declared permissions", async () => {
    const host = createPluginHost(vi.fn(), undefined, () => "/ws");
    let denied: unknown;
    let allowedCall: Promise<string[]> | undefined;
    const withPermission: PluginModule = {
      activate(ctx) {
        allowedCall = ctx.workspace.listFiles();
        allowedCall.catch(() => {}); // resolved via mocked invoke in tests
      },
    };
    const withoutPermission: PluginModule = {
      async activate(ctx) {
        denied = await ctx.workspace.listFiles().catch((e: unknown) => e);
      },
    };

    await host.load(
      installed({ id: "p.allowed", permissions: ["workspace:read"] }),
      importerFor(withPermission),
    );
    await host.load(installed({ id: "p.denied" }), importerFor(withoutPermission));

    expect(allowedCall).toBeDefined();
    expect(denied).toBeInstanceOf(Error);
    expect(String(denied)).toMatch(/workspace:read/);
  });
});
