// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createStarterPortfolio, DEMO_PORTFOLIO_ID } from "../../src/demo/starterPortfolio";
import { mountStudio } from "../../src/studio/app";
import { createMemoryPersistence, StudioStore } from "../../src/studio/store";

function setViewport(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
}

describe("Starter demo portfolio", () => {
  it("contains original art, verse, and playable WAV audio", () => {
    const demo = createStarterPortfolio();
    expect(demo.id).toBe(DEMO_PORTFOLIO_ID);
    expect(demo.isDemo).toBe(true);
    expect(demo.collections.map((c) => c.title)).toEqual(["Verse", "Visual Studies", "Field Audio"]);

    const kinds = new Set(demo.pieces.map((p) => p.kind));
    expect(kinds.has("text")).toBe(true);
    expect(kinds.has("image")).toBe(true);
    expect(kinds.has("audio")).toBe(true);

    const audioPiece = demo.pieces.find((p) => p.kind === "audio");
    expect(audioPiece).toBeDefined();
    const audioAsset = audioPiece ? demo.assets[audioPiece.assetHandles[0]] : undefined;
    expect(audioAsset?.url.startsWith("data:audio/wav;base64,")).toBe(true);

    const allText = demo.pieces.map((p) => `${p.title} ${p.description} ${p.textContent ?? ""}`).join(" ");
    expect(allText.toLowerCase()).not.toContain("lorem ipsum");
  });
});

describe("StudioStore persistence and demo removal", () => {
  it("removes the demo while leaving real work intact across restart", () => {
    const persistence = createMemoryPersistence();

    // First session: add a real piece, explore demo, then remove demo
    const store1 = new StudioStore(persistence);
    store1.addRealPiece({
      title: "Cedar Notebook",
      kind: "text",
      description: "First real poem",
      textContent: "Morning light on the cedar table.",
    });
    store1.exploreSample();
    expect(store1.getActivePortfolio().isDemo).toBe(true);

    store1.removeDemo();
    expect(store1.getState().demoRemoved).toBe(true);
    expect(store1.getActivePortfolio().isDemo).toBe(false);
    expect(store1.getActivePortfolio().pieces).toHaveLength(1);
    expect(store1.getActivePortfolio().pieces[0].title).toBe("Cedar Notebook");

    // Simulated app restart with the same persistence
    const store2 = new StudioStore(persistence);
    expect(store2.getState().demoRemoved).toBe(true);
    expect(store2.getActivePortfolio().isDemo).toBe(false);
    expect(store2.getActivePortfolio().pieces).toHaveLength(1);
    expect(store2.getActivePortfolio().pieces[0].title).toBe("Cedar Notebook");
  });
});

describe("Responsive Studio UI at 360px and 1280px", () => {
  it("lets a first-time user start empty, browse/remove sample, and reach Import, Preview, and Share at 1280px", () => {
    setViewport(1280);
    const root = document.createElement("div");
    const store = new StudioStore(createMemoryPersistence());
    const unmount = mountStudio(root, store);

    // First-time user sees Add work, Start empty, Explore sample
    expect(root.querySelector('[data-action="go-import"]')).not.toBeNull();
    expect(root.querySelector('[data-action="start-empty"]')).not.toBeNull();
    const exploreBtn = root.querySelector<HTMLButtonElement>('[data-action="explore-sample"]');
    expect(exploreBtn).not.toBeNull();

    // Explore sample and verify demo banner + pieces
    exploreBtn?.click();
    expect(root.querySelector(".demo-banner")).not.toBeNull();
    expect(root.querySelectorAll(".piece-card").length).toBe(5);

    // Open an audio piece and verify accessible audio player controls
    const audioCard = root.querySelector<HTMLButtonElement>('[data-piece-id="demo-piece-porch-chime"]');
    audioCard?.click();
    const playBtn = root.querySelector<HTMLButtonElement>('[aria-label="Play Porch Chime Sketch"]');
    expect(playBtn).not.toBeNull();
    expect(root.querySelector('[aria-label="Seek Porch Chime Sketch"]')).not.toBeNull();

    // Navigate to Import, Preview, Share via desktop nav
    root.querySelector<HTMLButtonElement>('[data-nav="import"]')?.click();
    expect(root.querySelector('[aria-label="Import work"]')).not.toBeNull();

    root.querySelector<HTMLButtonElement>('[data-nav="preview"]')?.click();
    root.querySelector<HTMLButtonElement>('[data-action="enter-presentation"]')?.click();
    expect(root.querySelector<HTMLElement>(".studio-shell")?.dataset.presentation).toBe("true");

    // Escape exits presentation mode
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(root.querySelector<HTMLElement>(".studio-shell")?.dataset.presentation).toBe("false");

    root.querySelector<HTMLButtonElement>('[data-nav="share"]')?.click();
    expect(root.querySelector('[aria-label="Share and export"]')).not.toBeNull();

    // Keyboard resize rail via separator
    const railHandle = root.querySelector<HTMLButtonElement>('[aria-label="Resize collection rail"]');
    const beforeWidth = store.getState().railWidth;
    railHandle?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    expect(store.getState().railWidth).toBe(beforeWidth + 16);

    // Remove sample
    root.querySelector<HTMLButtonElement>('[data-nav="studio"]')?.click();
    root.querySelector<HTMLButtonElement>('[data-action="remove-demo"]')?.click();
    expect(store.getState().demoRemoved).toBe(true);
    expect(root.querySelector(".demo-banner")).toBeNull();

    unmount();
  });

  it("supports phone navigation stack, bottom nav, and bottom sheet at 360px", () => {
    setViewport(360);
    const root = document.createElement("div");
    const store = new StudioStore(createMemoryPersistence());
    const unmount = mountStudio(root, store);

    // Start empty on phone
    root.querySelector<HTMLButtonElement>('[data-action="start-empty"]')?.click();
    expect(store.getState().hasStarted).toBe(true);

    // Reach Import, Preview, Share via phone bottom nav
    root.querySelector<HTMLButtonElement>('[data-phone-nav="import"]')?.click();
    expect(store.getState().destination).toBe("import");

    root.querySelector<HTMLButtonElement>('[data-phone-nav="preview"]')?.click();
    expect(store.getState().destination).toBe("preview");

    root.querySelector<HTMLButtonElement>('[data-phone-nav="share"]')?.click();
    expect(store.getState().destination).toBe("share");

    // Explore sample and drill into a piece, then use phone Back button
    store.exploreSample();
    root.querySelector<HTMLButtonElement>('[data-piece-id="demo-piece-rain-poem"]')?.click();
    expect(store.getState().selectedPieceId).toBe("demo-piece-rain-poem");
    const backBtn = root.querySelector<HTMLButtonElement>('[aria-label="Back to collection"]');
    expect(backBtn).not.toBeNull();
    backBtn?.click();
    expect(store.getState().selectedPieceId).toBeNull();

    // Open phone bottom sheet and close with Escape
    store.setPhoneSheet("inspector");
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(store.getState().phoneSheet).toBe("closed");

    unmount();
  });
});
