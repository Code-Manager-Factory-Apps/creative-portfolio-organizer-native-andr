import type { AssetHandle, ColorMode, Id, LayoutId, MediaKind } from "../contracts";
import { createStarterPortfolio } from "../demo/starterPortfolio";
import type {
  ActivePortfolioKind,
  PersistedStudioData,
  PhoneSheetKind,
  StudioDestination,
  StudioPersistence,
  StudioPiece,
  StudioPortfolio,
  StudioState,
} from "./types";

const STORAGE_KEY = "cpo.studio.state.v1";

export const MIN_RAIL_WIDTH = 180;
export const MAX_RAIL_WIDTH = 360;
export const MIN_INSPECTOR_WIDTH = 240;
export const MAX_INSPECTOR_WIDTH = 420;

export function createEmptyRealPortfolio(): StudioPortfolio {
  const defaultCollectionId = "real-col-general" as Id;
  return {
    id: "real-portfolio-1" as Id,
    isDemo: false,
    title: "My Portfolio",
    about: "Selected poems, visual studies, and recordings.",
    layout: "editorial",
    colorMode: "light",
    accent: "#a84f38",
    collections: [
      {
        id: defaultCollectionId,
        title: "Collected Works",
        description: "Your own works appear here.",
        pieceIds: [],
      },
    ],
    pieces: [],
    assets: {},
  };
}

export function createBrowserPersistence(): StudioPersistence {
  return {
    load() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as PersistedStudioData;
        if (!parsed || parsed.version !== 1 || !parsed.realPortfolio) return null;
        return parsed;
      } catch {
        return null;
      }
    },
    save(data: PersistedStudioData) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch {
        // Ignore storage quota errors in restricted environments
      }
    },
  };
}

export function createMemoryPersistence(initial: PersistedStudioData | null = null): StudioPersistence {
  let snapshot: PersistedStudioData | null = initial ? structuredClone(initial) : null;
  return {
    load() {
      return snapshot ? structuredClone(snapshot) : null;
    },
    save(data: PersistedStudioData) {
      snapshot = structuredClone(data);
    },
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export type StudioListener = (state: StudioState) => void;

export class StudioStore {
  private state: StudioState;
  private demoPortfolio: StudioPortfolio;
  private listeners = new Set<StudioListener>();
  private persistence: StudioPersistence;

  constructor(persistence: StudioPersistence = createBrowserPersistence()) {
    this.persistence = persistence;
    this.demoPortfolio = createStarterPortfolio();
    const saved = this.persistence.load();
    const realPortfolio = saved?.realPortfolio ?? createEmptyRealPortfolio();
    const demoRemoved = saved?.demoRemoved ?? false;
    const activeKind: ActivePortfolioKind =
      saved?.activePortfolioKind === "demo" && !demoRemoved ? "demo" : "real";

    this.state = {
      version: 1,
      hasStarted: saved?.hasStarted ?? false,
      demoRemoved,
      activePortfolioKind: activeKind,
      realPortfolio,
      railWidth: clamp(saved?.railWidth ?? 240, MIN_RAIL_WIDTH, MAX_RAIL_WIDTH),
      inspectorWidth: clamp(saved?.inspectorWidth ?? 300, MIN_INSPECTOR_WIDTH, MAX_INSPECTOR_WIDTH),
      inspectorCollapsed: saved?.inspectorCollapsed ?? false,
      destination: "studio",
      selectedCollectionId: null,
      selectedPieceId: null,
      presentationMode: false,
      phoneSheet: "closed",
      statusMessage: "",
    };
  }

  getState(): StudioState {
    return this.state;
  }

  getActivePortfolio(): StudioPortfolio {
    if (this.state.activePortfolioKind === "demo" && !this.state.demoRemoved) {
      return this.demoPortfolio;
    }
    return this.state.realPortfolio;
  }

  subscribe(listener: StudioListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(persist = true): void {
    if (persist) {
      const data: PersistedStudioData = {
        version: 1,
        hasStarted: this.state.hasStarted,
        demoRemoved: this.state.demoRemoved,
        activePortfolioKind: this.state.activePortfolioKind,
        realPortfolio: this.state.realPortfolio,
        railWidth: this.state.railWidth,
        inspectorWidth: this.state.inspectorWidth,
        inspectorCollapsed: this.state.inspectorCollapsed,
      };
      this.persistence.save(data);
    }
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  navigateTo(destination: StudioDestination): void {
    this.state = {
      ...this.state,
      hasStarted: true,
      destination,
      presentationMode: destination === "preview" ? this.state.presentationMode : false,
      phoneSheet: "closed",
    };
    this.emit();
  }

  startEmpty(): void {
    this.state = {
      ...this.state,
      hasStarted: true,
      activePortfolioKind: "real",
      destination: "studio",
      selectedCollectionId: null,
      selectedPieceId: null,
      statusMessage: "Started an empty portfolio on this device.",
    };
    this.emit();
  }

  exploreSample(): void {
    if (this.state.demoRemoved) {
      this.demoPortfolio = createStarterPortfolio();
    }
    this.state = {
      ...this.state,
      hasStarted: true,
      demoRemoved: false,
      activePortfolioKind: "demo",
      destination: "studio",
      selectedCollectionId: null,
      selectedPieceId: null,
      statusMessage: "Viewing the removable sample portfolio.",
    };
    this.emit();
  }

  switchPortfolio(kind: ActivePortfolioKind): void {
    if (kind === "demo" && this.state.demoRemoved) return;
    this.state = {
      ...this.state,
      hasStarted: true,
      activePortfolioKind: kind,
      selectedCollectionId: null,
      selectedPieceId: null,
      phoneSheet: "closed",
    };
    this.emit();
  }

  removeDemo(): void {
    this.state = {
      ...this.state,
      hasStarted: true,
      demoRemoved: true,
      activePortfolioKind: "real",
      selectedCollectionId: null,
      selectedPieceId: null,
      phoneSheet: "closed",
      statusMessage: "Sample portfolio removed. Your own work is untouched.",
    };
    this.emit();
  }

  selectCollection(collectionId: Id | null): void {
    this.state = {
      ...this.state,
      selectedCollectionId: collectionId,
      selectedPieceId: null,
      phoneSheet: "closed",
    };
    this.emit(false);
  }

  selectPiece(pieceId: Id | null): void {
    this.state = {
      ...this.state,
      selectedPieceId: pieceId,
      phoneSheet: "closed",
    };
    this.emit(false);
  }

  goBack(): void {
    if (this.state.phoneSheet !== "closed") {
      this.state = { ...this.state, phoneSheet: "closed" };
      this.emit(false);
      return;
    }
    if (this.state.selectedPieceId) {
      this.state = { ...this.state, selectedPieceId: null };
      this.emit(false);
    }
  }

  setPhoneSheet(phoneSheet: PhoneSheetKind): void {
    this.state = { ...this.state, phoneSheet };
    this.emit(false);
  }

  setPresentationMode(enabled: boolean): void {
    this.state = {
      ...this.state,
      presentationMode: enabled,
      destination: enabled ? "preview" : this.state.destination,
      phoneSheet: "closed",
    };
    this.emit(false);
  }

  toggleInspector(): void {
    this.state = {
      ...this.state,
      inspectorCollapsed: !this.state.inspectorCollapsed,
    };
    this.emit();
  }

  setRailWidth(width: number): void {
    this.state = {
      ...this.state,
      railWidth: clamp(Math.round(width), MIN_RAIL_WIDTH, MAX_RAIL_WIDTH),
    };
    this.emit();
  }

  setInspectorWidth(width: number): void {
    this.state = {
      ...this.state,
      inspectorWidth: clamp(Math.round(width), MIN_INSPECTOR_WIDTH, MAX_INSPECTOR_WIDTH),
    };
    this.emit();
  }

  updatePortfolioMeta(patch: {
    title?: string;
    about?: string;
    layout?: LayoutId;
    colorMode?: ColorMode;
    accent?: string;
  }): void {
    const active = this.getActivePortfolio();
    const updated: StudioPortfolio = { ...active, ...patch };
    if (active.isDemo) {
      this.demoPortfolio = updated;
      this.emit(false);
    } else {
      this.state = { ...this.state, realPortfolio: updated };
      this.emit();
    }
  }

  updatePiece(
    pieceId: Id,
    patch: Partial<Pick<StudioPiece, "title" | "description" | "visible" | "collectionId">>,
  ): void {
    const active = this.getActivePortfolio();
    const pieces = active.pieces.map((p) => (p.id === pieceId ? { ...p, ...patch } : p));
    const updated: StudioPortfolio = { ...active, pieces };
    if (active.isDemo) {
      this.demoPortfolio = updated;
      this.emit(false);
    } else {
      this.state = { ...this.state, realPortfolio: updated };
      this.emit();
    }
  }

  movePiece(pieceId: Id, direction: "up" | "down"): void {
    const active = this.getActivePortfolio();
    const sorted = [...active.pieces].sort((a, b) => a.position - b.position);
    const index = sorted.findIndex((p) => p.id === pieceId);
    if (index === -1) return;
    const target = direction === "up" ? index - 1 : index + 1;
    if (target < 0 || target >= sorted.length) return;
    const swapped = [...sorted];
    const current = swapped[index];
    swapped[index] = swapped[target];
    swapped[target] = current;
    const reindexed = swapped.map((p, idx) => ({ ...p, position: idx }));
    const updated: StudioPortfolio = { ...active, pieces: reindexed };
    if (active.isDemo) {
      this.demoPortfolio = updated;
      this.emit(false);
    } else {
      this.state = { ...this.state, realPortfolio: updated };
      this.emit();
    }
  }

  addRealPiece(input: {
    title: string;
    kind: MediaKind;
    description: string;
    textContent?: string;
  }): StudioPiece {
    const real = this.state.realPortfolio;
    const colId = real.collections[0]?.id ?? ("real-col-general" as Id);
    const id = `real-piece-${Date.now()}-${real.pieces.length + 1}` as Id;
    const handle = `real-asset-${real.pieces.length + 1}` as AssetHandle;
    const newPiece: StudioPiece = {
      id,
      title: input.title.trim() || "Untitled piece",
      collectionId: colId,
      kind: input.kind,
      assetHandles: [handle],
      description: input.description.trim() || "Added in Studio.",
      position: real.pieces.length,
      visible: true,
      textContent: input.textContent,
    };
    const collections = real.collections.map((c) =>
      c.id === colId ? { ...c, pieceIds: [...c.pieceIds, id] } : c,
    );
    const updatedReal: StudioPortfolio = {
      ...real,
      collections,
      pieces: [...real.pieces, newPiece],
    };
    this.state = {
      ...this.state,
      hasStarted: true,
      activePortfolioKind: "real",
      realPortfolio: updatedReal,
      destination: "studio",
      selectedPieceId: id,
      statusMessage: `Added "${newPiece.title}" to your portfolio.`,
    };
    this.emit();
    return newPiece;
  }
}
