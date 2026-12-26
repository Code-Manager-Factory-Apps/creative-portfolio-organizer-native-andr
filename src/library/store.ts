import type { AssetHandle, Id, MediaKind } from "../contracts";
import { generateDescription } from "../import/classify";
import type { IntakeQueueItem } from "../import/types";
import type {
  LibraryAsset,
  LibraryCollection,
  LibraryPersistence,
  LibraryPiece,
  LibraryState,
} from "./types";

const LIBRARY_STORAGE_KEY = "cpo.library.state.v1";

export type LibraryListener = (state: LibraryState) => void;

function randomHex(byteCount = 6): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function createId(prefix: string): Id {
  return `${prefix}-${Date.now()}-${randomHex(4)}` as Id;
}

function createAssetHandle(): AssetHandle {
  return `asset-${Date.now()}-${randomHex(4)}` as AssetHandle;
}

function createEmptyLibraryState(portfolioId: Id = "real-portfolio-1" as Id): LibraryState {
  return {
    version: 1,
    portfolioId,
    collections: [],
    pieces: [],
    assets: {},
    assetHashes: {},
  };
}

/** Persist library state in localStorage when available. */
export function createBrowserLibraryPersistence(
  storageKey: string = LIBRARY_STORAGE_KEY,
): LibraryPersistence {
  return {
    load() {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as LibraryState;
        if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.pieces)) return null;
        return parsed;
      } catch {
        return null;
      }
    },
    save(state: LibraryState) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(state));
      } catch {
        // Ignore quota errors in restricted environments
      }
    },
  };
}

/** In-memory persistence for deterministic tests and simulated restarts. */
export function createMemoryLibraryPersistence(
  initial: LibraryState | null = null,
): LibraryPersistence {
  let snapshot: LibraryState | null = initial ? structuredClone(initial) : null;
  return {
    load() {
      return snapshot ? structuredClone(snapshot) : null;
    },
    save(state: LibraryState) {
      snapshot = structuredClone(state);
    },
  };
}

/** Persistent store for collections, pieces, category overrides, ordering, and deduplicated assets. */
export class LibraryStore {
  private state: LibraryState;
  private persistence: LibraryPersistence;
  private listeners = new Set<LibraryListener>();

  constructor(persistence: LibraryPersistence = createBrowserLibraryPersistence()) {
    this.persistence = persistence;
    this.state = this.persistence.load() ?? createEmptyLibraryState();
  }

  getState(): LibraryState {
    return this.state;
  }

  subscribe(listener: LibraryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit(next: LibraryState): void {
    this.state = next;
    this.persistence.save(next);
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  hasAssetHash(sha256: string): boolean {
    return Boolean(this.state.assetHashes[sha256]);
  }

  getOrderedCollections(): LibraryCollection[] {
    return [...this.state.collections].sort((a, b) => a.position - b.position);
  }

  getOrderedPieces(collectionId: Id | null = null): LibraryPiece[] {
    const sorted = [...this.state.pieces].sort((a, b) => a.position - b.position);
    if (!collectionId) return sorted;
    return sorted.filter((p) => p.collectionId === collectionId);
  }

  /** Atomically publish a completed intake item into the library without duplicating media. */
  ingestImportedItem(item: IntakeQueueItem): {
    status: "imported" | "duplicate" | "skipped";
    piece?: LibraryPiece;
    collection?: LibraryCollection;
  } {
    if (item.status !== "done" || !item.suggestion || !item.sha256) {
      return { status: "skipped" };
    }

    if (this.state.assetHashes[item.sha256]) {
      return { status: "duplicate" };
    }

    const suggestion = item.suggestion;
    const existingCol = this.state.collections.find(
      (c) => c.title.trim().toLowerCase() === suggestion.collectionName.trim().toLowerCase(),
    );

    const collection: LibraryCollection = existingCol
      ? existingCol
      : {
          id: createId("col"),
          title: suggestion.collectionName,
          description: `Works in ${suggestion.collectionName}.`,
          pieceIds: [],
          position: this.state.collections.length,
        };

    const handle = createAssetHandle();
    const asset: LibraryAsset = {
      handle,
      mediaType: item.source.mimeType ?? "application/octet-stream",
      byteLength: item.source.sizeBytes,
      sha256: item.sha256,
      url: item.thumbnailUrl ?? item.source.previewUrl ?? "",
      alt: suggestion.title,
      width: item.source.width,
      height: item.source.height,
      durationSeconds: item.source.durationSeconds,
    };

    const pieceId = createId("piece");
    const piece: LibraryPiece = {
      id: pieceId,
      title: suggestion.title,
      collectionId: collection.id,
      kind: suggestion.kind,
      assetHandles: [handle],
      description: suggestion.description,
      position: this.state.pieces.length,
      visible: true,
      textContent: item.source.textContent,
      durationSeconds: item.source.durationSeconds,
      suggestedTitle: suggestion.title,
      suggestedDescription: suggestion.description,
      suggestedCollectionName: suggestion.collectionName,
      suggestedKind: suggestion.kind,
      overrides: {},
    };

    const nextCollections = existingCol
      ? this.state.collections.map((c) =>
          c.id === collection.id ? { ...c, pieceIds: [...c.pieceIds, pieceId] } : c,
        )
      : [...this.state.collections, { ...collection, pieceIds: [pieceId] }];

    this.commit({
      ...this.state,
      collections: nextCollections,
      pieces: [...this.state.pieces, piece],
      assets: { ...this.state.assets, [handle]: asset },
      assetHashes: { ...this.state.assetHashes, [item.sha256]: handle },
    });

    return { status: "imported", piece, collection };
  }

  createCollection(title: string, description = ""): LibraryCollection {
    const cleanTitle = title.trim() || "Untitled Collection";
    const collection: LibraryCollection = {
      id: createId("col"),
      title: cleanTitle,
      description: description.trim() || `Works in ${cleanTitle}.`,
      pieceIds: [],
      position: this.state.collections.length,
    };
    this.commit({
      ...this.state,
      collections: [...this.state.collections, collection],
    });
    return collection;
  }

  renameCollection(collectionId: Id, newTitle: string): void {
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;

    const collections = this.state.collections.map((c) =>
      c.id === collectionId ? { ...c, title: cleanTitle } : c,
    );

    const pieces = this.state.pieces.map((piece) => {
      if (piece.collectionId !== collectionId || piece.overrides.description) return piece;
      const primaryAsset = piece.assetHandles[0] ? this.state.assets[piece.assetHandles[0]] : undefined;
      return {
        ...piece,
        description: generateDescription({
          title: piece.title,
          kind: piece.kind,
          collectionName: cleanTitle,
          textContent: piece.textContent,
          width: primaryAsset?.width,
          height: primaryAsset?.height,
          durationSeconds: piece.durationSeconds ?? primaryAsset?.durationSeconds,
        }),
      };
    });

    this.commit({ ...this.state, collections, pieces });
  }

  /** Merge sourceId into targetId, preserving piece order and refreshing untouched captions. */
  mergeCollections(sourceId: Id, targetId: Id): void {
    if (sourceId === targetId) return;
    const source = this.state.collections.find((c) => c.id === sourceId);
    const target = this.state.collections.find((c) => c.id === targetId);
    if (!source || !target) return;

    const mergedPieceIds = [...target.pieceIds];
    for (const pid of source.pieceIds) {
      if (!mergedPieceIds.includes(pid)) {
        mergedPieceIds.push(pid);
      }
    }

    const collections = this.state.collections
      .filter((c) => c.id !== sourceId)
      .map((c, idx) =>
        c.id === targetId
          ? { ...c, pieceIds: mergedPieceIds, position: idx }
          : { ...c, position: idx },
      );

    const pieces = this.state.pieces.map((piece) => {
      if (piece.collectionId !== sourceId) return piece;
      const primaryAsset = piece.assetHandles[0] ? this.state.assets[piece.assetHandles[0]] : undefined;
      const nextDescription = piece.overrides.description
        ? piece.description
        : generateDescription({
            title: piece.title,
            kind: piece.kind,
            collectionName: target.title,
            textContent: piece.textContent,
            width: primaryAsset?.width,
            height: primaryAsset?.height,
            durationSeconds: piece.durationSeconds ?? primaryAsset?.durationSeconds,
          });
      return {
        ...piece,
        collectionId: targetId,
        description: nextDescription,
      };
    });

    this.commit({ ...this.state, collections, pieces });
  }

  updatePieceTitle(pieceId: Id, title: string): void {
    const clean = title.trim();
    if (!clean) return;
    const pieces = this.state.pieces.map((p) =>
      p.id === pieceId
        ? { ...p, title: clean, overrides: { ...p.overrides, title: true } }
        : p,
    );
    this.commit({ ...this.state, pieces });
  }

  updatePieceDescription(pieceId: Id, description: string): void {
    const pieces = this.state.pieces.map((p) =>
      p.id === pieceId
        ? { ...p, description, overrides: { ...p.overrides, description: true } }
        : p,
    );
    this.commit({ ...this.state, pieces });
  }

  overridePieceCategory(pieceId: Id, kind: MediaKind): void {
    const pieces = this.state.pieces.map((p) => {
      if (p.id !== pieceId) return p;
      const colTitle =
        this.state.collections.find((c) => c.id === p.collectionId)?.title ?? "Collected Works";
      const primaryAsset = p.assetHandles[0] ? this.state.assets[p.assetHandles[0]] : undefined;
      const nextDescription = p.overrides.description
        ? p.description
        : generateDescription({
            title: p.title,
            kind,
            collectionName: colTitle,
            textContent: p.textContent,
            width: primaryAsset?.width,
            height: primaryAsset?.height,
            durationSeconds: p.durationSeconds ?? primaryAsset?.durationSeconds,
          });
      return {
        ...p,
        kind,
        description: nextDescription,
        overrides: { ...p.overrides, kind: true },
      };
    });
    this.commit({ ...this.state, pieces });
  }

  movePieceToCollection(pieceId: Id, targetCollectionId: Id): void {
    const targetCol = this.state.collections.find((c) => c.id === targetCollectionId);
    const piece = this.state.pieces.find((p) => p.id === pieceId);
    if (!targetCol || !piece || piece.collectionId === targetCollectionId) return;

    const collections = this.state.collections.map((c) => {
      if (c.id === piece.collectionId) {
        return { ...c, pieceIds: c.pieceIds.filter((id) => id !== pieceId) };
      }
      if (c.id === targetCollectionId) {
        return c.pieceIds.includes(pieceId) ? c : { ...c, pieceIds: [...c.pieceIds, pieceId] };
      }
      return c;
    });

    const pieces = this.state.pieces.map((p) => {
      if (p.id !== pieceId) return p;
      const primaryAsset = p.assetHandles[0] ? this.state.assets[p.assetHandles[0]] : undefined;
      const nextDescription = p.overrides.description
        ? p.description
        : generateDescription({
            title: p.title,
            kind: p.kind,
            collectionName: targetCol.title,
            textContent: p.textContent,
            width: primaryAsset?.width,
            height: primaryAsset?.height,
            durationSeconds: p.durationSeconds ?? primaryAsset?.durationSeconds,
          });
      return {
        ...p,
        collectionId: targetCollectionId,
        description: nextDescription,
        overrides: { ...p.overrides, collectionId: true },
      };
    });

    this.commit({ ...this.state, collections, pieces });
  }

  reorderPiece(pieceId: Id, direction: "up" | "down"): void {
    const sorted = this.getOrderedPieces();
    const index = sorted.findIndex((p) => p.id === pieceId);
    if (index === -1) return;
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= sorted.length) return;
    this.movePieceToPosition(pieceId, target);
  }

  movePieceToPosition(pieceId: Id, targetIndex: number): void {
    const sorted = this.getOrderedPieces();
    const currentIndex = sorted.findIndex((p) => p.id === pieceId);
    if (currentIndex === -1) return;
    const clampedTarget = Math.max(0, Math.min(sorted.length - 1, targetIndex));
    if (clampedTarget === currentIndex) return;

    const reordered = [...sorted];
    const [moved] = reordered.splice(currentIndex, 1);
    reordered.splice(clampedTarget, 0, moved);

    const pieces = reordered.map((p, idx) => ({ ...p, position: idx }));

    // Also keep each collection's pieceIds aligned with global piece ordering
    const collections = this.state.collections.map((col) => ({
      ...col,
      pieceIds: pieces.filter((p) => p.collectionId === col.id).map((p) => p.id),
    }));

    this.commit({ ...this.state, collections, pieces });
  }

  togglePieceVisibility(pieceId: Id, visible: boolean): void {
    const pieces = this.state.pieces.map((p) => (p.id === pieceId ? { ...p, visible } : p));
    this.commit({ ...this.state, pieces });
  }
}
