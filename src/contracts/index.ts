/** Versioned wire contracts shared by the UI and native command layer. */
export const CONTRACT_VERSION = 1 as const;
export const APP_ID = "creative-portfolio-organizer" as const;

export type Id = string & { readonly __id: unique symbol };
export type AssetHandle = string & { readonly __assetHandle: unique symbol };
export type LayoutId = "editorial" | "gallery-grid" | "minimal-list" | "cinematic";
export type ColorMode = "light" | "dark" | "system";
export type MediaKind = "image" | "audio" | "text" | "pdf" | "other";

export interface VersionedRecord<T> {
  contractVersion: typeof CONTRACT_VERSION;
  id: Id;
  updatedAt: string;
  data: T;
}

export interface PortfolioRecord {
  title: string;
  about: string;
  collectionIds: Id[];
  pieceIds: Id[];
  coverAsset?: AssetHandle;
  layout: LayoutId;
  colorMode: ColorMode;
  accent: string;
}

export interface CollectionRecord {
  title: string;
  description: string;
  pieceIds: Id[];
}

export interface PieceRecord {
  title: string;
  collectionId: Id;
  kind: MediaKind;
  assetHandles: AssetHandle[];
  description: string;
  position: number;
  visible: boolean;
}

export interface AssetRecord {
  handle: AssetHandle;
  mediaType: string;
  byteLength: number;
  sha256: string;
}

export interface PublicPiece {
  id: Id;
  title: string;
  kind: MediaKind;
  description: string;
  position: number;
  assets: AssetHandle[];
}

export interface PublicCollection {
  id: Id;
  title: string;
  description: string;
  pieces: PublicPiece[];
}

/** Safe-to-render snapshot. It contains display data and opaque handles only. */
export interface PublicSnapshot {
  snapshotVersion: 1;
  portfolio: {
    title: string;
    about: string;
    layout: LayoutId;
    colorMode: ColorMode;
    accent: string;
    cover?: AssetHandle;
  };
  collections: PublicCollection[];
}

export type AppEvent =
  | { version: 1; type: "portfolio.changed"; portfolioId: Id; revision: number }
  | { version: 1; type: "import.progress"; jobId: Id; completed: number; total: number }
  | { version: 1; type: "asset.ready"; handle: AssetHandle; mediaType: string };

export interface FixtureRoundTrip {
  version: 1;
  fixture: PublicSnapshot;
}

/** Native command names are an allowlist; arbitrary invoke strings stay untyped. */
export interface NativeCommands {
  roundtrip_fixture: { input: FixtureRoundTrip; output: FixtureRoundTrip };
}

export type ChangeListener<T> = (records: StoredRecord<T>[]) => void;
export interface StoredRecord<T = Record<string, unknown>> {
  id: string;
  updatedAt: string;
  data: T;
}
export interface PortableBundle<T = Record<string, unknown>> {
  schemaVersion: 1;
  appId: string;
  portfolioId: string;
  portfolioKind: PortfolioKind;
  exportedAt: string;
  records: StoredRecord<T>[];
}
export type PortfolioKind = "demo" | "solo" | "shared";
/** Storage remains behind a replaceable local adapter boundary. */
export interface StorageAdapter<T = Record<string, unknown>> {
  readonly tier: 1 | 2;
  readonly portfolioId: string;
  readonly portfolioKind: PortfolioKind;
  list(): Promise<StoredRecord<T>[]>;
  get(id: string): Promise<StoredRecord<T> | null>;
  upsert(id: string, data: T): Promise<StoredRecord<T>>;
  remove(id: string): Promise<boolean>;
  subscribe(listener: ChangeListener<T>): () => void;
  exportBundle(): Promise<PortableBundle<T>>;
  importBundle(bundle: PortableBundle<T>, mode?: "merge" | "replace"): Promise<number>;
}

export function invokeCommand<K extends keyof NativeCommands>(
  command: K,
  input: NativeCommands[K]["input"],
): Promise<NativeCommands[K]["output"]> {
  return import("@tauri-apps/api/core").then(({ invoke }) => invoke(command, { input }));
}
