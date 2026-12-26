// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { AssetHandle, Id } from "../../src/contracts";
import {
  createMemoryDesignerPersistence,
  DesignerStore,
  mountDesigner,
  suggestLayout,
} from "../../src/designer";

describe("suggestLayout", () => {
  it("suggests editorial, gallery-grid, cinematic, and minimal-list with reasons", () => {
    const poems = suggestLayout([
      { kind: "text" },
      { kind: "text" },
      { kind: "text" },
      { kind: "image" },
    ]);
    expect(poems.layout).toBe("editorial");
    expect(poems.reason.toLowerCase()).toContain("written");

    const images = suggestLayout([
      { kind: "image" },
      { kind: "image" },
      { kind: "image" },
      { kind: "text" },
    ]);
    expect(images.layout).toBe("gallery-grid");
    expect(images.reason.toLowerCase()).toContain("visual");

    const audio = suggestLayout([
      { kind: "audio" },
      { kind: "audio" },
      { kind: "audio" },
      { kind: "text" },
    ]);
    expect(audio.layout).toBe("cinematic");
    expect(audio.reason.toLowerCase()).toContain("audio");

    const few = suggestLayout([{ kind: "image" }, { kind: "text" }]);
    expect(few.layout).toBe("minimal-list");
    expect(few.reason.toLowerCase()).toContain("focused");
  });
});

describe("DesignerStore and mounted live preview", () => {
  it("updates mounted preview without reload for all settings and survives restart", () => {
    const persistence = createMemoryDesignerPersistence();
    const store1 = new StudioAndDesignerPair(persistence).store;
    const root = document.createElement("div");
    const unmount = mountDesigner(root, store1);

    const getPreview = () => root.querySelector<HTMLElement>('[data-testid="live-preview"]');
    expect(getPreview()).not.toBeNull();
    expect(root.querySelector('[data-testid="suggested-layout"]')?.textContent).toBeTruthy();
    expect(root.querySelector('[data-testid="suggested-reason"]')?.textContent).toBeTruthy();

    // 1. Change layout -> updates preview immediately
    root.querySelector<HTMLButtonElement>('[data-layout-option="cinematic"]')?.click();
    expect(getPreview()?.dataset.layout).toBe("cinematic");

    // 2. Change light/dark mode -> updates preview immediately
    root.querySelector<HTMLButtonElement>('[data-color-mode-option="dark"]')?.click();
    expect(getPreview()?.dataset.colorMode).toBe("dark");

    // 3. Change accent -> updates preview CSS variable immediately
    root.querySelector<HTMLButtonElement>('[data-accent-preset="#2c5282"]')?.click();
    expect(getPreview()?.style.getPropertyValue("--accent")).toBe("#2c5282");

    // 4. Edit title and about -> updates preview immediately
    const titleInput = root.querySelector<HTMLInputElement>('[data-control="title"]')!;
    titleInput.value = "Autumn Folio";
    titleInput.dispatchEvent(new Event("input"));
    expect(getPreview()?.querySelector(".preview-title")?.textContent).toBe("Autumn Folio");

    const aboutInput = root.querySelector<HTMLTextAreaElement>('[data-control="about"]')!;
    aboutInput.value = "Poems and field recordings from October.";
    aboutInput.dispatchEvent(new Event("input"));
    expect(getPreview()?.querySelector(".preview-about")?.textContent).toBe(
      "Poems and field recordings from October.",
    );

    // 5. Reorder pieces -> updates preview order immediately
    const beforeIds = Array.from(
      getPreview()!.querySelectorAll<HTMLElement>(".preview-piece-card"),
    ).map((el) => el.dataset.pieceId);
    expect(beforeIds.length).toBeGreaterThanOrEqual(2);

    const firstWorkItem = root.querySelector<HTMLElement>(
      `.designer-work-item[data-piece-id="${beforeIds[0]}"]`,
    )!;
    firstWorkItem.querySelector<HTMLButtonElement>('[data-action="move-down"]')?.click();

    const afterIds = Array.from(
      getPreview()!.querySelectorAll<HTMLElement>(".preview-piece-card"),
    ).map((el) => el.dataset.pieceId);
    expect(afterIds[0]).toBe(beforeIds[1]);
    expect(afterIds[1]).toBe(beforeIds[0]);

    // 6. Toggle a piece out of the snapshot -> removed from preview immediately
    const hiddenId = afterIds[0]!;
    const toggleBox = root.querySelector<HTMLInputElement>(
      `.designer-work-item[data-piece-id="${hiddenId}"] [data-action="toggle-piece"]`,
    )!;
    toggleBox.checked = false;
    toggleBox.dispatchEvent(new Event("change"));
    expect(
      getPreview()?.querySelector(`.preview-piece-card[data-piece-id="${hiddenId}"]`),
    ).toBeNull();

    // 7. Remove cover -> composed fallback renders immediately
    expect(getPreview()?.querySelector('[data-cover-kind="image"]')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('[data-action="remove-cover"]')?.click();
    expect(getPreview()?.querySelector('[data-cover-kind="image"]')).toBeNull();
    const fallback = getPreview()?.querySelector<HTMLElement>('[data-cover-fallback="composed"]');
    expect(fallback).not.toBeNull();
    expect(fallback?.textContent).toContain("Autumn Folio");

    unmount();

    // Simulate app restart with same persistence
    const store2 = new DesignerStore(persistence);
    const root2 = document.createElement("div");
    const unmount2 = mountDesigner(root2, store2);
    const preview2 = root2.querySelector<HTMLElement>('[data-testid="live-preview"]');

    expect(preview2?.dataset.layout).toBe("cinematic");
    expect(preview2?.dataset.colorMode).toBe("dark");
    expect(preview2?.style.getPropertyValue("--accent")).toBe("#2c5282");
    expect(preview2?.querySelector(".preview-title")?.textContent).toBe("Autumn Folio");
    expect(preview2?.querySelector(".preview-about")?.textContent).toBe(
      "Poems and field recordings from October.",
    );
    expect(preview2?.querySelector('[data-cover-fallback="composed"]')).not.toBeNull();
    expect(
      preview2?.querySelector(`.preview-piece-card[data-piece-id="${hiddenId}"]`),
    ).toBeNull();

    unmount2();
  });

  it("preserves manual layout choice across another import while updating suggestion", () => {
    const persistence = createMemoryDesignerPersistence();
    const store = new DesignerStore(persistence);
    const root = document.createElement("div");
    const unmount = mountDesigner(root, store);

    // User manually chooses "editorial"
    root.querySelector<HTMLButtonElement>('[data-layout-option="editorial"]')?.click();
    expect(store.getState().layoutSource).toBe("manual");
    expect(store.getState().portfolio.layout).toBe("editorial");

    // Another import brings in 8 images, shifting suggestion to gallery-grid
    store.importPieces(
      Array.from({ length: 8 }, (_, i) => ({
        id: `img-${i}` as Id,
        title: `Study ${i + 1}`,
        kind: "image" as const,
        description: "Imported visual study",
        assetHandles: [`asset-img-${i}` as AssetHandle],
      })),
    );

    expect(store.getState().suggestion.layout).toBe("gallery-grid");
    expect(store.getState().portfolio.layout).toBe("editorial");
    expect(
      root.querySelector<HTMLElement>('[data-testid="live-preview"]')?.dataset.layout,
    ).toBe("editorial");
    expect(root.querySelector('[data-testid="suggested-layout"]')?.textContent).toBe(
      "Gallery grid",
    );
    expect(root.querySelector('[data-testid="manual-layout-badge"]')).not.toBeNull();

    // User can opt into the suggested layout explicitly
    root.querySelector<HTMLButtonElement>('[data-action="use-suggested-layout"]')?.click();
    expect(store.getState().layoutSource).toBe("auto");
    expect(store.getState().portfolio.layout).toBe("gallery-grid");
    expect(
      root.querySelector<HTMLElement>('[data-testid="live-preview"]')?.dataset.layout,
    ).toBe("gallery-grid");

    unmount();
  });

  it("auto-updates layout on import when no manual choice was made", () => {
    const persistence = createMemoryDesignerPersistence();
    const store = new DesignerStore(persistence);
    expect(store.getState().layoutSource).toBe("auto");

    store.importPieces(
      Array.from({ length: 8 }, (_, i) => ({
        id: `track-${i}` as Id,
        title: `Track ${i + 1}`,
        kind: "audio" as const,
        description: "Field recording",
      })),
    );

    expect(store.getState().suggestion.layout).toBe("cinematic");
    expect(store.getState().portfolio.layout).toBe("cinematic");
  });
});

class StudioAndDesignerPair {
  readonly store: DesignerStore;
  constructor(persistence: ReturnType<typeof createMemoryDesignerPersistence>) {
    this.store = new DesignerStore(persistence);
  }
}
