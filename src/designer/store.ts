import type { AssetHandle, ColorMode, Id, LayoutId, MediaKind, PublicSnapshot } from "../contracts";
import { createStarterPortfolio } from "../demo/starterPortfolio";
import {
  DEFAULT_ACCENT,
  normalizeAccent,
  normalizeColorMode,
  normalizeLayout,
  projectPublicSnapshot,
} from "../snapshot";
import type { StudioAsset, StudioCollection, StudioPiece, StudioPortfolio } from "../studio/types";
import { suggestLayout, type LayoutSuggestion } from "./layoutSuggestion";

const DESIGNER_STORAGE_KEY = "cpo.designer.state.v1";

export type LayoutSource = "auto" | "manual";

export interface DesignerPersistedData {
  version: 1;
  portfolio: StudioPortfolio;
  layoutSource: LayoutSource;
  selectedPieceIds: Id[] | null;
}

export interface DesignerState extends DesignerPersistedData {
  suggestion: LayoutSuggestion;
}

export interface DesignerPersistence {
  load(): DesignerPersistedData | null;
  save(data: DesignerPersistedData): void;
}

export interface ImportPieceInput {
  id?: Id;
  title: string;
  kind: MediaKind;
  description: string;
  collectionId?: Id;
  assetHandles?: AssetHandle[];
  textContent?: string;
  durationSeconds?: number;
  visible?: boolean;
}

export function createBrowserDesignerPersistence(
  storageKey: string = DESIGNER_STORAGE_KEY,
): DesignerPersistence {
  return {
    load() {
      try {
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as DesignerPersistedData;
        if (!parsed || parsed.version !== 1 || !parsed.portfolio) return null;
        return parsed;
      } catch {
        return null;
      }
    },
    save(data: DesignerPersistedData) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(data));
      } catch {
        // Ignore storage quota errors in restricted environments
      }
    },
  };
}

export function createMemoryDesignerPersistence(
  initial: DesignerPersistedData | null = null,
): DesignerPersistence {
  let snapshot: DesignerPersistedData | null = initial ? structuredClone(initial) : null;
  return {
    load() {
      return snapshot ? structuredClone(snapshot) : null;
    },
    save(data: DesignerPersistedData) {
      snapshot = structuredClone(data);
    },
  };
}

function clonePortfolio(portfolio: StudioPortfolio): StudioPortfolio {
  return structuredClone(portfolio);
}

function buildInitialPortfolio(initialPortfolio?: StudioPortfolio): StudioPortfolio {
  const base = initialPortfolio ? clonePortfolio(initialPortfolio) : createStarterPortfolio();
  return {
    ...base,
    layout: normalizeLayout(base.layout),
    colorMode: normalizeColorMode(base.colorMode),
    accent: normalizeAccent(base.accent || DEFAULT_ACCENT),
  };
}

export type DesignerListener = (state: DesignerState) => void;

export class DesignerStore {
  private state: DesignerState;
  private persistence: DesignerPersistence;
  private listeners = new Set<DesignerListener>();

  constructor(
    persistence: DesignerPersistence = createBrowserDesignerPersistence(),
    initialPortfolio?: StudioPortfolio,
  ) {
    this.persistence = persistence;
    const saved = this.persistence.load();
    const portfolio = saved?.portfolio
      ? buildInitialPortfolio(saved.portfolio)
      : buildInitialPortfolio(initialPortfolio);
    const layoutSource: LayoutSource = saved?.layoutSource === "manual" ? "manual" : "auto";
    const selectedPieceIds = Array.isArray(saved?.selectedPieceIds)
      ? saved.selectedPieceIds
      : null;

    const suggestion = suggestLayout(portfolio.pieces);
    if (!saved && layoutSource === "auto") {
      portfolio.layout = suggestion.layout;
    }

    this.state = {
      version: 1,
      portfolio,
      layoutSource,
      selectedPieceIds,
      suggestion,
    };
  }

  getState(): DesignerState {
    return this.state;
  }

  subscribe(listener: DesignerListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  projectSnapshot(): PublicSnapshot {
    return projectPublicSnapshot(this.state.portfolio, {
      selectedPieceIds: this.state.selectedPieceIds ?? undefined,
    });
  }

  private commit(nextPortfolio: StudioPortfolio, patch: Partial<DesignerPersistedData> = {}): void {
    const suggestion = suggestLayout(nextPortfolio.pieces);
    const nextPersisted: DesignerPersistedData = {
      version: 1,
      portfolio: nextPortfolio,
      layoutSource: patch.layoutSource ?? this.state.layoutSource,
      selectedPieceIds:
        patch.selectedPieceIds !== undefined
          ? patch.selectedPieceIds
          : this.state.selectedPieceIds,
    };

    this.state = {
      ...nextPersisted,
      suggestion,
    };
    this.persistence.save(nextPersisted);
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  setTitle(title: string): void {
    this.commit({
      ...this.state.portfolio,
      title,
    });
  }

  setAbout(about: string): void {
    this.commit({
      ...this.state.portfolio,
      about,
    });
  }

  /** Manually selects a layout; this choice survives subsequent imports. */
  setLayout(layout: LayoutId): void {
    this.commit(
      {
        ...this.state.portfolio,
        layout: normalizeLayout(layout),
      },
      { layoutSource: "manual" },
    );
  }

  /** Reverts to the automatically suggested layout for the current content mix. */
  useSuggestedLayout(): void {
    const suggestion = suggestLayout(this.state.portfolio.pieces);
    this.commit(
      {
        ...this.state.portfolio,
        layout: suggestion.layout,
      },
      { layoutSource: "auto" },
    );
  }

  setColorMode(colorMode: ColorMode): void {
    this.commit({
      ...this.state.portfolio,
      colorMode: normalizeColorMode(colorMode),
    });
  }

  setAccent(accent: string): void {
    this.commit({
      ...this.state.portfolio,
      accent: normalizeAccent(accent),
    });
  }

  setCover(coverAsset?: AssetHandle): void {
    const next = { ...this.state.portfolio };
    if (coverAsset && coverAsset.trim().length > 0) {
      next.coverAsset = coverAsset;
    } else {
      delete next.coverAsset;
    }
    this.commit(next);
  }

  removeCover(): void {
    this.setCover(undefined);
  }

  setPieceSelected(pieceId: Id, selected: boolean): void {
    const pieces = this.state.portfolio.pieces.map((piece) =>
      piece.id === pieceId ? { ...piece, visible: selected } : piece,
    );
    let nextSelectedIds = this.state.selectedPieceIds;
    if (nextSelectedIds !== null) {
      const set = new Set(nextSelectedIds);
      if (selected) {
        set.add(pieceId);
      } else {
        set.delete(pieceId);
      }
      nextSelectedIds = [...set];
    }
    this.commit({ ...this.state.portfolio, pieces }, { selectedPieceIds: nextSelectedIds });
  }

  movePiece(pieceId: Id, direction: "up" | "down"): void {
    const sorted = [...this.state.portfolio.pieces].sort((a, b) => a.position - b.position);
    const piece = sorted.find((p) => p.id === pieceId);
    if (!piece) return;

    const sameCollection = sorted.filter((p) => p.collectionId === piece.collectionId);
    const pool = sameCollection.length > 1 ? sameCollection : sorted;
    const index = pool.findIndex((p) => p.id === pieceId);
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= pool.length) return;

    const neighbor = pool[targetIndex];
    const reindexed = sorted
      .map((p) => {
        if (p.id === piece.id) return { ...p, position: neighbor.position };
        if (p.id === neighbor.id) return { ...p, position: piece.position };
        return p;
      })
      .sort((a, b) => a.position - b.position)
      .map((p, idx) => ({ ...p, position: idx }));

    this.commit({ ...this.state.portfolio, pieces: reindexed });
  }

  reorderPieces(orderedIds: readonly Id[]): void {
    const orderMap = new Map<Id, number>();
    orderedIds.forEach((id, idx) => orderMap.set(id, idx));
    const sorted = [...this.state.portfolio.pieces].sort((a, b) => {
      const aIdx = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
      const bIdx = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
      if (aIdx !== bIdx) return aIdx - bIdx;
      return a.position - b.position;
    });
    const reindexed = sorted.map((piece, idx) => ({ ...piece, position: idx }));
    this.commit({ ...this.state.portfolio, pieces: reindexed });
  }

  /**
   * Appends newly imported works and updates the layout suggestion.
   * If layoutSource is "manual", the user's manual layout choice is preserved.
   */
  importPieces(
    inputs: readonly ImportPieceInput[],
    extraAssets: Record<string, StudioAsset> = {},
  ): void {
    const portfolio = this.state.portfolio;
    const fallbackColId =
      portfolio.collections[0]?.id ?? ("imported-collection" as Id);

    const existingCollections: StudioCollection[] =
      portfolio.collections.length > 0
        ? portfolio.collections.map((c) => ({ ...c, pieceIds: [...c.pieceIds] }))
        : [
            {
              id: fallbackColId,
              title: "Collected Works",
              description: "Imported works.",
              pieceIds: [],
            },
          ];

    const startPos = portfolio.pieces.length;
    const addedPieces: StudioPiece[] = inputs.map((input, idx) => {
      const id = (input.id ?? `imported-piece-${startPos + idx + 1}`) as Id;
      const colId = input.collectionId ?? fallbackColId;
      const targetCol = existingCollections.find((c) => c.id === colId) ?? existingCollections[0];
      targetCol.pieceIds.push(id);

      return {
        id,
        title: input.title,
        collectionId: targetCol.id,
        kind: input.kind,
        assetHandles: input.assetHandles ?? [],
        description: input.description,
        position: startPos + idx,
        visible: input.visible ?? true,
        textContent: input.textContent,
        durationSeconds: input.durationSeconds,
      };
    });

    const nextPieces = [...portfolio.pieces, ...addedPieces];
    const nextSuggestion = suggestLayout(nextPieces);
    const nextLayout =
      this.state.layoutSource === "manual" ? portfolio.layout : nextSuggestion.layout;

    this.commit({
      ...portfolio,
      layout: nextLayout,
      collections: existingCollections,
      pieces: nextPieces,
      assets: { ...portfolio.assets, ...extraAssets },
    });
  }
}
