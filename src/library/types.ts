import type { AssetHandle, Id, MediaKind } from "../contracts";

export interface LibraryAsset {
  handle: AssetHandle;
  mediaType: string;
  byteLength: number;
  sha256: string;
  url: string;
  alt?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
}

export interface FieldOverrides {
  title?: boolean;
  description?: boolean;
  collectionId?: boolean;
  kind?: boolean;
}

export interface LibraryPiece {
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
  suggestedTitle?: string;
  suggestedDescription?: string;
  suggestedCollectionName?: string;
  suggestedKind?: MediaKind;
  overrides: FieldOverrides;
}

export interface LibraryCollection {
  id: Id;
  title: string;
  description: string;
  pieceIds: Id[];
  position: number;
}

export interface LibraryState {
  version: 1;
  portfolioId: Id;
  collections: LibraryCollection[];
  pieces: LibraryPiece[];
  assets: Record<string, LibraryAsset>;
  assetHashes: Record<string, AssetHandle>;
}

export interface LibraryPersistence {
  load(): LibraryState | null;
  save(state: LibraryState): void;
}
