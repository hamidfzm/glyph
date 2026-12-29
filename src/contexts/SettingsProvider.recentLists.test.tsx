import { listen } from "@tauri-apps/api/event";
import type { getStore } from "@tauri-apps/plugin-store";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useContext } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { SettingsContext } from "@/contexts/SettingsContext";
import { SettingsProvider } from "@/contexts/SettingsProvider";
import type { Settings } from "@/lib/settings";
import { expectConsole } from "@/test/consoleGuard";
import { mockedGetStore, resetSettingsDom } from "@/test/settingsHarness";

// Two windows on one settings.json. The store plugin tells every window about
// each write, the window that made it included.

const STORE_RID = 7;
type Change = { payload: { resourceId: number; key: string; value: unknown } };
let listeners: ((event: Change) => void)[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  resetSettingsDom();
  listeners = [];
  vi.mocked(listen).mockImplementation(((event: string, handler: (event: Change) => void) => {
    if (event === "store://change") listeners.push(handler);
    return Promise.resolve(() => {});
  }) as unknown as typeof listen);
});

function announce(value: unknown, { resourceId = STORE_RID, key = "settings" } = {}) {
  for (const listener of listeners) listener({ payload: { resourceId, key, value } });
}

function sharedStore(behavior: Partial<Settings["behavior"]>) {
  let contents = { behavior } as Partial<Settings>;
  mockedGetStore.mockResolvedValue({
    rid: STORE_RID,
    get: async () => contents,
    set: async (_key: string, value: Partial<Settings>) => {
      contents = value;
      act(() => announce(value));
    },
    save: async () => {},
  } as unknown as Awaited<ReturnType<typeof getStore>>);
  return {
    behavior: () => contents.behavior,
    /** A write no window hears about, since none listens yet. */
    writeUnheard(next: Partial<Settings["behavior"]>) {
      contents = { behavior: next } as Partial<Settings>;
    },
  };
}

function Window({ name }: { name: string }) {
  const { settings, updateSettings, resetSettings } = useContext(SettingsContext);
  const { recentWorkspaces, recentFiles } = settings.behavior;
  return (
    <section aria-label={name}>
      <output>{[...recentWorkspaces, ...recentFiles].join(" ")}</output>
      <span data-testid="font-size">{settings.appearance.fontSize}</span>
      <button type="button" onClick={resetSettings}>
        reset
      </button>
      <button type="button" onClick={() => updateSettings("behavior.recentWorkspaces", [])}>
        clear
      </button>
      <button
        type="button"
        onClick={() =>
          updateSettings("behavior.recentWorkspaces", [`/w/${name}`, ...recentWorkspaces])
        }
      >
        open
      </button>
    </section>
  );
}

async function renderWindows() {
  render(
    <>
      <SettingsProvider>
        <Window name="first" />
      </SettingsProvider>
      <SettingsProvider>
        <Window name="second" />
      </SettingsProvider>
    </>,
  );
  await waitFor(() => expect(listeners).toHaveLength(2));
  const pane = (name: string) => within(screen.getByRole("region", { name }));
  return {
    fontSize: (name: string) => pane(name).getByTestId("font-size").textContent,
    shown: (name: string) => pane(name).getByRole("status").textContent,
    click: (name: string, button: string) =>
      fireEvent.click(pane(name).getByRole("button", { name: button })),
  };
}

it("does not bring back workspaces another window cleared", async () => {
  const store = sharedStore({ recentWorkspaces: ["/w/old"] });
  const { shown, click } = await renderWindows();

  click("second", "clear");
  await waitFor(() => expect(shown("first")).toBe(""));
  click("first", "open");

  await waitFor(() => expect(store.behavior()?.recentWorkspaces).toEqual(["/w/first"]));
});

it("lists a workspace another window opened, and keeps it when opening one here", async () => {
  const store = sharedStore({ recentWorkspaces: [] });
  const { shown, click } = await renderWindows();

  click("second", "open");
  await waitFor(() => expect(shown("first")).toBe("/w/second"));
  click("first", "open");

  await waitFor(() =>
    expect(store.behavior()?.recentWorkspaces).toEqual(["/w/first", "/w/second"]),
  );
});

it("keeps a list this window has not written yet, and follows the other one", async () => {
  sharedStore({ recentWorkspaces: ["/w/old"], recentFiles: [] });
  const { shown, click } = await renderWindows();

  click("first", "open");
  act(() => announce({ behavior: { recentWorkspaces: [], recentFiles: ["/f/new.md"] } }));

  expect(shown("first")).toBe("/w/first /w/old /f/new.md");
  expect(shown("second")).toBe("/f/new.md");
});

it("ignores another store, and another key of this one", async () => {
  sharedStore({ recentWorkspaces: ["/w/old"] });
  const { shown } = await renderWindows();
  const other = { behavior: { recentWorkspaces: ["/w/other"] } };

  act(() => announce(other, { resourceId: 8 }));
  act(() => announce(other, { key: "plugins" }));

  expect(shown("first")).toBe("/w/old");
});

it("takes only the two lists from another window's write", async () => {
  sharedStore({ recentWorkspaces: [] });
  const { shown, fontSize } = await renderWindows();
  const before = fontSize("first");

  act(() =>
    announce({ appearance: { fontSize: 31 }, behavior: { recentWorkspaces: ["/w/other"] } }),
  );

  expect(shown("first")).toBe("/w/other");
  expect(fontSize("first")).toBe(before);
});

it("notices a list cleared before this window started listening", async () => {
  const store = sharedStore({ recentWorkspaces: ["/w/old"] });
  let attach = () => {};
  vi.mocked(listen).mockImplementation(((event: string) =>
    event === "store://change"
      ? new Promise((resolve) => {
          attach = () => resolve(() => {});
        })
      : Promise.resolve(() => {})) as unknown as typeof listen);
  render(
    <SettingsProvider>
      <Window name="late" />
    </SettingsProvider>,
  );
  expect((await screen.findByRole("status")).textContent).toBe("/w/old");

  store.writeUnheard({ recentWorkspaces: [] });
  await act(async () => attach());

  await waitFor(() => expect(screen.getByRole("status").textContent).toBe(""));
});

it("does not take back lists a reset is about to clear", async () => {
  const store = sharedStore({ recentWorkspaces: ["/w/old"] });
  const { shown, click } = await renderWindows();

  click("first", "reset");
  act(() => announce({ behavior: { recentWorkspaces: ["/w/old"] } }));
  expect(shown("first")).toBe("");
  click("first", "open");

  await waitFor(() => expect(store.behavior()?.recentWorkspaces).toEqual(["/w/first"]));
});

it("keeps the lists it loaded when the store cannot be read again", async () => {
  expectConsole(/Failed to reload the recent lists/);
  const get = vi.fn().mockResolvedValueOnce({ behavior: { recentWorkspaces: ["/w/old"] } });
  get.mockRejectedValue(new Error("store closed"));
  mockedGetStore.mockResolvedValue({ rid: STORE_RID, get } as unknown as Awaited<
    ReturnType<typeof getStore>
  >);
  render(
    <SettingsProvider>
      <Window name="only" />
    </SettingsProvider>,
  );

  await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("status").textContent).toBe("/w/old");
});
