import type { AssetHandle, ColorMode, Id, LayoutId, MediaKind } from "../contracts";

export type StudioDestination = "studio" | "import" | "preview" | "share";
export type ActivePortfolioKind = "real" | "demo";
export type PhoneSheetKind = "closed" | "inspector" | "collections";

export interface StudioAsset {
  handle: AssetHandle;
  mediaType: string;
  url: string;
  alt?: string;
}

export interface StudioPiece {
  id: Id;
  title: string;
  collectionId: Id;
  kind: MediaKind;
  assetHandles: AssetHandle[];
  description: string;
  position: number;
  visible: boolean;
  textContent?: string;
  durationSeconds?: number;
}

export interface StudioCollection {
  id: Id;
  title: string;
  description: string;
  pieceIds: Id[];
}

export interface StudioPortfolio {
  id: Id;
  isDemo: boolean;
  title: string;
  about: string;
  layout: LayoutId;
  colorMode: ColorMode;
  accent: string;
  coverAsset?: AssetHandle;
  collections: StudioCollection[];
  pieces: StudioPiece[];
  assets: Record<string, StudioAsset>;
}

export interface PersistedStudioData {
  version: 1;
  hasStarted: boolean;
  demoRemoved: boolean;
  activePortfolioKind: ActivePortfolioKind;
  realPortfolio: StudioPortfolio;
  railWidth: number;
  inspectorWidth: number;
  inspectorCollapsed: boolean;
}

export interface StudioState extends PersistedStudioData {
  destination: StudioDestination;
  selectedCollectionId: Id | null;
  selectedPieceId: Id | null;
  presentationMode: boolean;
  phoneSheet: PhoneSheetKind;
  statusMessage: string;
}

export interface StudioPersistence {
  load(): PersistedStudioData | null;
  save(data: PersistedStudioData): void;
}
