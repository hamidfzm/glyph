import { render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
// A workspace root turns on the clamp that refuses references escaping it;
// without one the components run in single-file mode, where a local src
// arrives once the backend has mirrored its path.
import { renderInWorkspace } from "@/test/renderInWorkspace";
import { useAudioComponent, useMediaSourceComponent, useVideoComponent } from "./MediaComponent";

describe("the Linux media key", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is on every URL a player loads a local file from, and not on the poster", () => {
    vi.stubGlobal("__GLYPH_MEDIA_KEY__", "c0ffee");
    const { result } = renderHook(() => ({
      Video: useVideoComponent("/notes/doc.md"),
      Audio: useAudioComponent("/notes/doc.md"),
      Source: useMediaSourceComponent("/notes/doc.md"),
    }));
    const { Video, Audio, Source } = result.current;
    const { container } = renderInWorkspace(
      <>
        <Video src="clip.mp4" poster="cover.png">
          <Source src="clip.webm" />
        </Video>
        <Audio src="tone.ogg" />
      </>,
      "/notes",
    );
    const played = Array.from(container.querySelectorAll("video, source, audio"), (el) =>
      el.getAttribute("src"),
    );
    expect(played).toEqual([
      "asset://localhost//notes/clip.mp4?key=c0ffee",
      "asset://localhost//notes/clip.webm?key=c0ffee",
      "asset://localhost//notes/tone.ogg?key=c0ffee",
    ]);
    expect(container.querySelector("video")?.getAttribute("poster")).toBe(
      "asset://localhost//notes/cover.png",
    );
  });
});

describe("useVideoComponent", () => {
  it("resolves a relative src through the asset protocol", async () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const { container } = render(<Video src="media/clip.mp4" />);
    await waitFor(() =>
      expect(container.querySelector("video")?.getAttribute("src")).toMatch(
        /^asset:\/\/localhost\//,
      ),
    );
    expect(container.querySelector("video")?.getAttribute("src")).toContain(
      "/notes/media/clip.mp4",
    );
  });

  it("keeps a remote src unchanged", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const { container } = render(<Video src="https://example.com/clip.mp4" />);
    expect(container.querySelector("video")?.getAttribute("src")).toBe(
      "https://example.com/clip.mp4",
    );
  });

  it("renders with controls and preload=none", async () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const { container } = render(<Video src="clip.mp4" />);
    await waitFor(() => expect(container.querySelector("video")).not.toBeNull());
    const video = container.querySelector("video");
    expect(video?.getAttribute("preload")).toBe("none");
    expect(video?.hasAttribute("controls")).toBe(true);
  });

  it("resolves the poster frame and carries the source path for exporters", async () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const { container } = render(<Video src="clip.mp4" poster="cover.png" />);
    await waitFor(() =>
      expect(container.querySelector("video")?.getAttribute("poster")).toContain(
        "/notes/cover.png",
      ),
    );
    expect(container.querySelector("video")?.getAttribute("data-media-path")).toContain(
      "/notes/clip.mp4",
    );
  });

  it("renders nothing when the src escapes the workspace root", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const { container } = renderInWorkspace(<Video src="../../secrets/clip.mp4" />, "/notes");
    expect(container.querySelector("video")).toBeNull();
  });

  it("drops a poster that escapes the workspace root but keeps the video", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const { container } = renderInWorkspace(
      <Video src="clip.mp4" poster="../../secrets/cover.png" />,
      "/notes",
    );
    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.hasAttribute("poster")).toBe(false);
  });

  it("renders nothing when a refused src is left with only whitespace children", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const { container } = renderInWorkspace(
      <Video src="../../secrets/clip.mp4"> </Video>,
      "/notes",
    );
    expect(container.querySelector("video")).toBeNull();
  });

  it("keeps a video whose only playable source is a child", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const node = {
      children: [{ type: "element", tagName: "source", properties: { src: "clip.webm" } }],
    };
    const { container } = renderInWorkspace(
      <Video node={node as never}>
        <source src="clip.webm" />
      </Video>,
      "/notes",
    );
    expect(container.querySelector("video")).not.toBeNull();
  });

  it("looks past the whitespace between the tags to find a playable source", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const node = {
      children: [
        { type: "text", value: " " },
        { type: "element", tagName: "source", properties: { src: "clip.webm" } },
      ],
    };
    const { container } = renderInWorkspace(
      <Video node={node as never}>
        <source src="clip.webm" />
      </Video>,
      "/notes",
    );
    expect(container.querySelector("video")).not.toBeNull();
  });

  it("does not treat the whitespace itself as something to play", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const node = { children: [{ type: "text", value: "\n" }] };
    const { container } = renderInWorkspace(
      <Video src="../../secrets/clip.mp4" node={node as never}>
        {" "}
      </Video>,
      "/notes",
    );
    expect(container.querySelector("video")).toBeNull();
  });

  it("renders nothing when every child source escapes the workspace root too", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const node = {
      children: [
        { type: "element", tagName: "source", properties: { src: "../../secrets/clip.webm" } },
      ],
    };
    const { container } = renderInWorkspace(
      <Video src="../../secrets/clip.mp4" node={node as never}>
        <source src="../../secrets/clip.webm" />
      </Video>,
      "/notes",
    );
    expect(container.querySelector("video")).toBeNull();
  });
});

describe("useAudioComponent", () => {
  it("resolves a relative src and carries no poster", async () => {
    const { result } = renderHook(() => useAudioComponent("/notes/doc.md"));
    const Audio = result.current;
    const { container } = render(<Audio src="memo.mp3" />);
    await waitFor(() =>
      expect(container.querySelector("audio")?.getAttribute("src")).toContain("/notes/memo.mp3"),
    );
    const audio = container.querySelector("audio");
    expect(audio?.hasAttribute("poster")).toBe(false);
    expect(audio?.getAttribute("preload")).toBe("none");
  });
});

describe("useMediaSourceComponent", () => {
  it("resolves its own src", async () => {
    const { result } = renderHook(() => useMediaSourceComponent("/notes/doc.md"));
    const Source = result.current;
    const { container } = render(<Source src="media/clip.webm" type="video/webm" />);
    await waitFor(() =>
      expect(container.querySelector("source")?.getAttribute("src")).toContain(
        "/notes/media/clip.webm",
      ),
    );
    expect(container.querySelector("source")?.getAttribute("data-media-path")).toContain(
      "/notes/media/clip.webm",
    );
  });

  it("renders nothing when its src escapes the workspace root", () => {
    const { result } = renderHook(() => useMediaSourceComponent("/notes/doc.md"));
    const Source = result.current;
    const { container } = renderInWorkspace(<Source src="../../secrets/clip.webm" />, "/notes");
    expect(container.querySelector("source")).toBeNull();
  });

  it("names the media for print, where no player can run", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const { container } = renderInWorkspace(<Video src="clips/demo.mp4" />, "/notes");
    const name = container.querySelector(".markdown-media-print");

    expect(name?.textContent).toBe("demo.mp4");
    // The exporters strip this and emit their own name, so a document never
    // carries the name twice.
    expect(name?.hasAttribute("data-export-ignore")).toBe(true);
  });

  it("prints a remote source by its URL", () => {
    const { result } = renderHook(() => useAudioComponent("/notes/doc.md"));
    const Audio = result.current;
    const { container } = renderInWorkspace(
      <Audio src="https://example.com/a/memo.mp3" />,
      "/notes",
    );
    expect(container.querySelector(".markdown-media-print")?.textContent).toBe(
      "https://example.com/a/memo.mp3",
    );
  });

  it("prints no name for an element whose only source is a child", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const node = {
      children: [{ type: "element", tagName: "source", properties: { src: "clip.webm" } }],
    };
    const { container } = renderInWorkspace(
      <Video node={node as never}>
        <source src="clip.webm" />
      </Video>,
      "/notes",
    );
    // An empty span would print as a stray blank line.
    expect(container.querySelector(".markdown-media-print")).toBeNull();
  });

  it("prints no name for a refused src, even when a child source plays", () => {
    const { result } = renderHook(() => useVideoComponent("/notes/doc.md"));
    const Video = result.current;
    const node = {
      children: [{ type: "element", tagName: "source", properties: { src: "clip.webm" } }],
    };
    const { container } = renderInWorkspace(
      <Video src="../../secrets/clip.mp4" node={node as never}>
        <source src="clip.webm" />
      </Video>,
      "/notes",
    );

    // The refused path is not what plays, so naming it on paper would be a lie.
    expect(container.querySelector("video")).not.toBeNull();
    expect(container.querySelector(".markdown-media-print")).toBeNull();
  });
});
