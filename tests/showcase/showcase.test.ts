// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderShowcase,
  type AssetHandle,
  type AssetResolver,
  type Id,
  type LayoutId,
  type PublicSnapshot,
  type ResolvedAsset,
} from "../../src/showcase";

function setViewport(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createMixedSnapshot(layout: LayoutId = "editorial", withCover = true): PublicSnapshot {
  return {
    snapshotVersion: 1,
    portfolio: {
      title: "Tide & Timber",
      about: "Selected drawings, poems, field recordings, and zine spreads.",
      layout,
      colorMode: "light",
      accent: "#a84f38",
      cover: withCover ? ("asset-cover" as AssetHandle) : undefined,
    },
    collections: [
      {
        id: "col-visual" as Id,
        title: "Visual",
        description: "Ink and ochre studies.",
        pieces: [
          {
            id: "piece-img" as Id,
            title: "Harbor Sketch",
            kind: "image",
            description: "Charcoal and wash on cotton paper.",
            position: 0,
            assets: ["asset-img" as AssetHandle],
          },
        ],
      },
      {
        id: "col-words" as Id,
        title: "Words",
        description: "Verse and studio notes.",
        pieces: [
          {
            id: "piece-poem" as Id,
            title: "Low Tide",
            kind: "text",
            description: "Two-stanza poem.",
            position: 1,
            assets: ["asset-poem" as AssetHandle],
          },
          {
            id: "piece-md" as Id,
            title: "studio-notes.md",
            kind: "text",
            description: "Process notes in Markdown.",
            position: 2,
            assets: ["asset-md" as AssetHandle],
          },
        ],
      },
      {
        id: "col-sound-print" as Id,
        title: "Sound & Print",
        description: "Recordings and booklets.",
        pieces: [
          {
            id: "piece-audio" as Id,
            title: "Rain on Tin",
            kind: "audio",
            description: "Rain on Tin is a 1:14 recording from Sound & Print.",
            position: 3,
            assets: ["asset-audio" as AssetHandle],
          },
          {
            id: "piece-pdf" as Id,
            title: "Winter Zine",
            kind: "pdf",
            description: "Three-page risograph booklet.",
            position: 4,
            assets: ["asset-pdf" as AssetHandle],
          },
        ],
      },
    ],
  };
}

function createMixedResolver(onRelease?: () => void): AssetResolver {
  const map: Record<string, ResolvedAsset> = {
    "asset-cover": {
      url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      mediaType: "image/png",
      alt: "Cover study",
      release: onRelease,
    },
    "asset-img": {
      url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      mediaType: "image/png",
      alt: "Harbor Sketch drawing",
    },
    "asset-poem": {
      url: "data:text/plain;charset=utf-8,Line%20one",
      mediaType: "text/plain",
      textContent: "Salt on the sill,\nlight in the basin.\n\nThe tide turns quietly.",
    },
    "asset-md": {
      url: "data:text/markdown;charset=utf-8,%23%20Notes",
      mediaType: "text/markdown",
      isMarkdown: true,
      textContent: "# Process Notes\n\nMixed **ochre** with *walnut ink*.\n\n- Paper: 300gsm\n- [Reference](https://example.com)",
    },
    "asset-audio": {
      url: "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=",
      mediaType: "audio/wav",
      durationSeconds: 74,
    },
    "asset-pdf": {
      url: "blob:local-pdf-1",
      mediaType: "application/pdf",
      pdfPages: [
        { pageNumber: 1, text: "Page one: Cover & colophon." },
        { pageNumber: 2, text: "Page two: Field sketches." },
        { pageNumber: 3, text: "Page three: Index." },
      ],
    },
  };
  return (handle) => map[handle] ?? null;
}

describe("Showcase renderer across all 4 layouts, viewports, and content mixes", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  const layouts: LayoutId[] = ["editorial", "gallery-grid", "minimal-list", "cinematic"];
  const viewports = [360, 1280];

  for (const layout of layouts) {
    for (const width of viewports) {
      it(`renders ${layout} layout at ${width}px with mixed and sparse content offline`, async () => {
        setViewport(width);
        const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
          throw new Error("Network access is forbidden in offline showcase");
        });

        const host = document.createElement("div");
        document.body.appendChild(host);
        const releaseSpy = vi.fn();

        // Mixed content
        const controller = renderShowcase(host, {
          snapshot: createMixedSnapshot(layout, true),
          resolveAsset: createMixedResolver(releaseSpy),
        });
        await flushMicrotasks();

        const root = host.querySelector<HTMLElement>(".sc-root");
        expect(root?.dataset.layout).toBe(layout);
        expect(host.querySelector(".sc-title")?.textContent).toBe("Tide & Timber");
        expect(host.querySelector(".sc-about")?.textContent).toContain("Selected drawings");
        expect(host.querySelectorAll(".sc-collection-tab").length).toBe(4); // All + 3 collections
        expect(host.querySelectorAll(".sc-piece-card").length).toBe(5);
        expect(host.querySelector(".sc-hero-cover")).not.toBeNull();

        if (layout === "cinematic") {
          expect(host.querySelector(".sc-piece-card.is-featured")).not.toBeNull();
        }

        controller.unmount();
        expect(releaseSpy).toHaveBeenCalledTimes(1);

        // Sparse content (0 collections/works, missing cover)
        const sparseSnapshot: PublicSnapshot = {
          snapshotVersion: 1,
          portfolio: {
            title: "Quiet Draft",
            about: "",
            layout,
            colorMode: "dark",
            accent: "#3a5a40",
          },
          collections: [],
        };
        const sparseController = renderShowcase(host, {
          snapshot: sparseSnapshot,
          resolveAsset: () => null,
        });
        await flushMicrotasks();

        expect(host.querySelector(".sc-hero-cover")).toBeNull();
        expect(host.querySelector(".sc-empty-state")).not.toBeNull();
        expect(host.querySelector<HTMLElement>(".sc-root")?.dataset.colorMode).toBe("dark");
        expect(fetchSpy).not.toHaveBeenCalled();

        sparseController.unmount();
      });
    }
  }
});

describe("Showcase interactions: navigation, focus restoration, lightbox, audio seeking, PDF paging", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("supports piece navigation, back navigation, and focus restoration", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const controller = renderShowcase(host, {
      snapshot: createMixedSnapshot("editorial", false),
      resolveAsset: createMixedResolver(),
    });
    await flushMicrotasks();

    const firstTrigger = host.querySelector<HTMLButtonElement>('[data-piece-id="piece-img"]');
    expect(firstTrigger).not.toBeNull();
    firstTrigger!.focus();
    firstTrigger!.click();
    await flushMicrotasks();

    expect(controller.getState().activePieceId).toBe("piece-img");
    expect(host.querySelector(".sc-detail-title")?.textContent).toBe("Harbor Sketch");

    // Navigate to next piece
    const nextBtn = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === "Next piece",
    );
    expect(nextBtn).toBeDefined();
    nextBtn!.click();
    await flushMicrotasks();

    expect(controller.getState().activePieceId).toBe("piece-poem");
    expect(host.querySelector(".sc-typeset-text")?.textContent).toContain("Salt on the sill");

    // Back navigation via Escape restores focus to the triggering piece card
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await flushMicrotasks();

    expect(controller.getState().activePieceId).toBeNull();
    const restoredTrigger = host.querySelector<HTMLButtonElement>('[data-piece-id="piece-img"]');
    expect(document.activeElement).toBe(restoredTrigger);

    controller.unmount();
  });

  it("opens zoomable image lightbox with keyboard zoom and restores focus on close", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const controller = renderShowcase(host, {
      snapshot: createMixedSnapshot("gallery-grid"),
      resolveAsset: createMixedResolver(),
    });
    await flushMicrotasks();

    host.querySelector<HTMLButtonElement>('[data-piece-id="piece-img"]')?.click();
    await flushMicrotasks();

    const zoomTrigger = host.querySelector<HTMLButtonElement>(
      '[aria-label="Open zoomable lightbox for Harbor Sketch"]',
    );
    expect(zoomTrigger).not.toBeNull();
    zoomTrigger!.click();
    await flushMicrotasks();

    const dialog = host.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const img = host.querySelector<HTMLImageElement>(".sc-lightbox-img");
    expect(img?.dataset.zoom).toBe("1");

    // Zoom in with + key, reset with 0, close with Escape
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
    expect(img?.dataset.zoom).toBe("1.5");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }));
    expect(img?.dataset.zoom).toBe("1");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(zoomTrigger);

    controller.unmount();
  });

  it("supports accessible audio seeking and keyboard controls", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const controller = renderShowcase(host, {
      snapshot: createMixedSnapshot("minimal-list"),
      resolveAsset: createMixedResolver(),
    });
    await flushMicrotasks();

    host.querySelector<HTMLButtonElement>('[data-piece-id="piece-audio"]')?.click();
    await flushMicrotasks();

    const seek = host.querySelector<HTMLInputElement>('[aria-label="Seek Rain on Tin"]');
    const time = host.querySelector<HTMLElement>(".sc-audio-time");
    expect(seek).not.toBeNull();
    expect(time?.textContent).toBe("0:00 / 1:14");

    seek!.value = "32";
    seek!.dispatchEvent(new Event("input", { bubbles: true }));
    expect(time?.textContent).toBe("0:32 / 1:14");

    // Forward 10s button
    const fwdBtn = host.querySelector<HTMLButtonElement>(
      '[aria-label="Forward Rain on Tin 10 seconds"]',
    );
    fwdBtn?.click();
    expect(time?.textContent).toBe("0:42 / 1:14");

    // Keyboard ArrowLeft (-5s)
    seek!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(time?.textContent).toBe("0:37 / 1:14");

    controller.unmount();
  });

  it("supports paginated PDF viewing via buttons, keyboard, and touch swipe", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const controller = renderShowcase(host, {
      snapshot: createMixedSnapshot("editorial"),
      resolveAsset: createMixedResolver(),
    });
    await flushMicrotasks();

    host.querySelector<HTMLButtonElement>('[data-piece-id="piece-pdf"]')?.click();
    await flushMicrotasks();

    const indicator = host.querySelector(".sc-pdf-indicator");
    const surface = host.querySelector<HTMLElement>(".sc-pdf-surface");
    const nextPageBtn = host.querySelector<HTMLButtonElement>(
      '[aria-label="Next page of Winter Zine"]',
    );
    expect(indicator?.textContent).toBe("Page 1 of 3");
    expect(surface?.textContent).toContain("Cover & colophon");

    nextPageBtn?.click();
    expect(indicator?.textContent).toBe("Page 2 of 3");
    expect(surface?.textContent).toContain("Field sketches");

    // Keyboard ArrowRight to page 3
    const viewer = host.querySelector<HTMLElement>(".sc-pdf-viewer");
    viewer?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(indicator?.textContent).toBe("Page 3 of 3");
    expect(nextPageBtn?.disabled).toBe(true);

    // Touch swipe right to go back to page 2
    surface?.dispatchEvent(
      new TouchEvent("touchstart", {
        touches: [{ clientX: 50 } as Touch],
      }),
    );
    surface?.dispatchEvent(
      new TouchEvent("touchend", {
        changedTouches: [{ clientX: 160 } as Touch],
      }),
    );
    expect(indicator?.textContent).toBe("Page 2 of 3");

    controller.unmount();
  });
});

describe("Showcase security: hostile text and unsafe URLs remain inert", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("keeps HTML/script payloads, javascript: links, and unsafe asset URLs inert", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const hostileSnapshot: PublicSnapshot = {
      snapshotVersion: 1,
      portfolio: {
        title: "<script>window.__xss = 1</script>Safe Title",
        about: '<img src=x onerror="window.__xss=2">About text',
        layout: "editorial",
        colorMode: "light",
        accent: "red; background-image: url(javascript:alert(1))",
        cover: "asset-bad-cover" as AssetHandle,
      },
      collections: [
        {
          id: "col-hostile" as Id,
          title: "<svg onload=alert(1)>Notes",
          description: "Desc",
          pieces: [
            {
              id: "piece-hostile-md" as Id,
              title: "hostile.md",
              kind: "text",
              description: '<iframe src="javascript:alert(1)"></iframe>',
              position: 0,
              assets: ["asset-hostile-md" as AssetHandle],
            },
          ],
        },
      ],
    };

    const controller = renderShowcase(host, {
      snapshot: hostileSnapshot,
      resolveAsset: (handle) => {
        if (handle === "asset-bad-cover") {
          return {
            url: "javascript:alert(1)",
            mediaType: "image/png",
          };
        }
        if (handle === "asset-hostile-md") {
          return {
            url: "data:text/markdown;charset=utf-8,hi",
            mediaType: "text/markdown",
            isMarkdown: true,
            textContent:
              '# <script>alert(1)</script>\n\n[Click me](javascript:alert) and [Safe](https://example.org)\n\n<img src=x onerror=alert(1)>',
          };
        }
        return null;
      },
    });
    await flushMicrotasks();

    // Unsafe cover URL is rejected, accent falls back to safe hex
    expect(host.querySelector(".sc-hero-cover")).toBeNull();
    expect(host.querySelector<HTMLElement>(".sc-root")?.style.getPropertyValue("--sc-accent")).toBe(
      "#a84f38",
    );

    // Open hostile markdown piece
    host.querySelector<HTMLButtonElement>('[data-piece-id="piece-hostile-md"]')?.click();
    await flushMicrotasks();

    expect(host.querySelectorAll("script").length).toBe(0);
    expect(host.querySelectorAll("iframe").length).toBe(0);
    expect(host.querySelectorAll("img").length).toBe(0);
    expect(host.querySelectorAll("svg").length).toBe(0);

    const links = Array.from(host.querySelectorAll("a"));
    expect(links.length).toBe(1);
    expect(links[0].href).toBe("https://example.org/");
    expect(links[0].rel).toBe("noopener noreferrer");

    const inertLinks = host.querySelectorAll(".sc-inert-link");
    expect(inertLinks.length).toBe(1);
    expect(inertLinks[0].textContent).toBe("Click me");

    controller.unmount();
  });
});
