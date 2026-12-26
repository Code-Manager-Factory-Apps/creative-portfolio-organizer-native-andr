// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { classifyIntake, ImportQueue } from "../../src/import";
import type { IntakeSource } from "../../src/import";
import {
  createMemoryLibraryPersistence,
  LibraryStore,
  mountIntakeLibraryWorkspace,
} from "../../src/library";

describe("Offline classification and descriptions", () => {
  it("classifies image, poem, and audio recording with natural non-filler descriptions", () => {
    const poem = classifyIntake({
      name: "harbor-dawn.txt",
      mimeType: "text/plain",
      textContent: "Salt on the wooden rail\nThree gulls above the pier\nCold tea in my hands\nThe ferry horn clears the mist",
    });
    expect(poem.kind).toBe("text");
    expect(poem.collectionName).toBe("Poetry");
    expect(poem.description).toContain("Salt on the wooden rail");
    expect(poem.description.toLowerCase()).not.toContain("lorem ipsum");

    const image = classifyIntake({
      name: "cobalt_wash.png",
      mimeType: "image/png",
      width: 1600,
      height: 1200,
    });
    expect(image.kind).toBe("image");
    expect(image.collectionName).toBe("Digital Paintings");
    expect(image.description).toContain("1600×1200");

    const audio = classifyIntake({
      name: "rain_on_tin.wav",
      mimeType: "audio/wav",
      durationSeconds: 74,
    });
    expect(audio.kind).toBe("audio");
    expect(audio.collectionName).toBe("Audio Experiments");
    expect(audio.description).toBe("Rain On Tin is a 1:14 recording from Audio Experiments.");
  });
});

describe("ImportQueue retry, cancellation, and safety", () => {
  it("supports cancelling an active import, retrying a failed/cancelled one, and rejecting path traversal", async () => {
    let shouldFail = true;
    const library = new LibraryStore(createMemoryLibraryPersistence());
    const queue = new ImportQueue({
      concurrency: 1,
      hasKnownHash: (sha) => library.hasAssetHash(sha),
      onItemReady: (item) => library.ingestImportedItem(item),
    });

    const flakySource: IntakeSource = {
      id: "flaky-1",
      name: "morning-sketch.png",
      mimeType: "image/png",
      sizeBytes: 128,
      read: async () => {
        if (shouldFail) {
          throw new Error("Temporary read error");
        }
        return {
          bytes: new Uint8Array([1, 2, 3, 4]),
          previewUrl: "data:image/png;base64,AAAA",
          width: 800,
          height: 600,
        };
      },
    };

    const cancellableSource: IntakeSource = {
      id: "cancel-1",
      name: "long-tape.wav",
      mimeType: "audio/wav",
      sizeBytes: 256,
      read: (signal) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve({ bytes: new Uint8Array([5, 6, 7]), durationSeconds: 45 });
          }, 50);
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    };

    const unsafeSource: IntakeSource = {
      id: "unsafe-1",
      name: "../etc/passwd",
      mimeType: "text/plain",
      sizeBytes: 16,
      textContent: "blocked",
    };

    const [flakyItem, cancelItem, unsafeItem] = queue.enqueueSources([
      flakySource,
      cancellableSource,
      unsafeSource,
    ]);

    expect(queue.cancel(cancelItem.id)).toBe(true);
    await queue.whenIdle();

    const afterFirstPass = queue.getItems();
    expect(afterFirstPass.find((i) => i.id === flakyItem.id)?.status).toBe("failed");
    expect(afterFirstPass.find((i) => i.id === cancelItem.id)?.status).toBe("cancelled");
    expect(afterFirstPass.find((i) => i.id === unsafeItem.id)?.status).toBe("failed");
    expect(library.getState().pieces).toHaveLength(0);

    shouldFail = false;
    expect(queue.retry(flakyItem.id)).toBe(true);
    await queue.whenIdle();

    expect(queue.getItems().find((i) => i.id === flakyItem.id)?.status).toBe("done");
    expect(library.getState().pieces).toHaveLength(1);
    expect(library.getState().pieces[0].title).toBe("Morning Sketch");
  });
});

describe("End-to-end intake, collection editing, and restart persistence", () => {
  it("imports image, poem, and recording, retries a failed file, changes a guess, merges collections, edits a caption, and survives restart without duplicates", async () => {
    const persistence = createMemoryLibraryPersistence();
    const root = document.createElement("div");

    const library1 = new LibraryStore(persistence);
    const workspace = mountIntakeLibraryWorkspace(root, { library: library1 });

    let failAudioOnce = true;
    const imageSrc: IntakeSource = {
      id: "img-1",
      name: "cedar-study.png",
      mimeType: "image/png",
      sizeBytes: 1024,
      bytes: new Uint8Array([10, 20, 30]),
      previewUrl: "data:image/png;base64,iVBORw0KGgo=",
      width: 1200,
      height: 900,
    };

    const poemSrc: IntakeSource = {
      id: "poem-1",
      name: "night-ferry.txt",
      mimeType: "text/plain",
      sizeBytes: 220,
      textContent: "Lanterns on the slip\nWater dark as slate\nThe last bell rings\nWe step aboard late",
    };

    const audioSrc: IntakeSource = {
      id: "audio-1",
      name: "rain-on-tin.wav",
      mimeType: "audio/wav",
      sizeBytes: 4096,
      read: async () => {
        if (failAudioOnce) {
          throw new Error("Simulated stream interruption");
        }
        return {
          bytes: new Uint8Array([70, 80, 90]),
          previewUrl: "data:audio/wav;base64,UklGRg==",
          durationSeconds: 74,
        };
      },
    };

    workspace.queue.enqueueSources([imageSrc, poemSrc, audioSrc]);
    await workspace.queue.whenIdle();

    // Image & poem succeeded; audio failed and shows Retry button in UI
    expect(library1.getState().pieces).toHaveLength(2);
    const retryBtn = root.querySelector<HTMLButtonElement>('[data-action="retry-item"]');
    expect(retryBtn).not.toBeNull();

    // Retry the failed recording
    failAudioOnce = false;
    retryBtn?.click();
    await workspace.queue.whenIdle();

    expect(library1.getState().pieces).toHaveLength(3);

    // Verify all 3 collections were auto-created: Visual Studies, Poetry, Audio Experiments
    const initialCols = library1.getOrderedCollections();
    expect(initialCols.map((c) => c.title)).toEqual([
      "Visual Studies",
      "Poetry",
      "Audio Experiments",
    ]);

    // Change a guess (override category of the image piece to "other" and edit its caption)
    const imagePiece = library1.getOrderedPieces().find((p) => p.title === "Cedar Study");
    expect(imagePiece).toBeDefined();
    if (!imagePiece) throw new Error("Expected Cedar Study piece");

    const kindSelect = root.querySelector<HTMLSelectElement>(
      `[data-testid="piece-kind-${imagePiece.id}"]`,
    );
    expect(kindSelect).not.toBeNull();
    if (kindSelect) {
      kindSelect.value = "other";
      kindSelect.dispatchEvent(new Event("change"));
    }

    const captionInput = root.querySelector<HTMLTextAreaElement>(
      `[data-testid="piece-caption-${imagePiece.id}"]`,
    );
    expect(captionInput).not.toBeNull();
    if (captionInput) {
      captionInput.value = "Charcoal and ink study from the boathouse.";
      captionInput.dispatchEvent(new Event("change"));
    }

    // Create a custom collection, rename it, and merge Audio Experiments into Poetry
    const createInput = root.querySelector<HTMLInputElement>(
      '[data-testid="create-collection-input"]',
    );
    const createForm = root.querySelector<HTMLFormElement>(".collection-create-form");
    if (createInput && createForm) {
      createInput.value = "Scratchpad";
      createForm.dispatchEvent(new Event("submit"));
    }
    const scratchCol = library1
      .getOrderedCollections()
      .find((c) => c.title === "Scratchpad");
    expect(scratchCol).toBeDefined();
    if (scratchCol) {
      library1.renameCollection(scratchCol.id, "Field Notes");
    }

    const poetryCol = library1.getOrderedCollections().find((c) => c.title === "Poetry");
    const audioCol = library1
      .getOrderedCollections()
      .find((c) => c.title === "Audio Experiments");
    expect(poetryCol).toBeDefined();
    expect(audioCol).toBeDefined();
    if (poetryCol && audioCol) {
      library1.mergeCollections(audioCol.id, poetryCol.id);
    }

    // Reorder the last piece up to index 1
    const beforeOrder = library1.getOrderedPieces().map((p) => p.id);
    library1.reorderPiece(beforeOrder[2], "up");
    const expectedOrder = [beforeOrder[0], beforeOrder[2], beforeOrder[1]];
    expect(library1.getOrderedPieces().map((p) => p.id)).toEqual(expectedOrder);

    workspace.destroy();

    // Simulate app restart with the same persistence
    const library2 = new LibraryStore(persistence);
    const restartedPieces = library2.getOrderedPieces();
    expect(restartedPieces.map((p) => p.id)).toEqual(expectedOrder);

    const restartedImage = restartedPieces.find((p) => p.id === imagePiece.id);
    expect(restartedImage?.kind).toBe("other");
    expect(restartedImage?.description).toBe("Charcoal and ink study from the boathouse.");
    expect(restartedImage?.overrides.kind).toBe(true);
    expect(restartedImage?.overrides.description).toBe(true);

    // Merged collection membership preserved
    const restartedCols = library2.getOrderedCollections();
    expect(restartedCols.some((c) => c.title === "Audio Experiments")).toBe(false);
    expect(restartedCols.some((c) => c.title === "Field Notes")).toBe(true);
    const restartedPoetry = restartedCols.find((c) => c.title === "Poetry");
    expect(restartedPoetry?.pieceIds).toHaveLength(2);

    // All 3 media assets preserved, and re-importing the same image is deduplicated
    expect(Object.keys(library2.getState().assets)).toHaveLength(3);

    const queue2 = new ImportQueue({
      hasKnownHash: (sha) => library2.hasAssetHash(sha),
      onItemReady: (item) => library2.ingestImportedItem(item),
    });
    const [dupItem] = queue2.enqueueSources([imageSrc]);
    await queue2.whenIdle();

    expect(queue2.getItems().find((i) => i.id === dupItem.id)?.status).toBe("duplicate");
    expect(library2.getState().pieces).toHaveLength(3);
    expect(Object.keys(library2.getState().assets)).toHaveLength(3);
  });
});
