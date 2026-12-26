import type {
  AssetHandle,
  ColorMode,
  Id,
  LayoutId,
  MediaKind,
  PublicCollection,
  PublicPiece,
  PublicSnapshot,
} from "../contracts";

export type {
  AssetHandle,
  ColorMode,
  Id,
  LayoutId,
  MediaKind,
  PublicCollection,
  PublicPiece,
  PublicSnapshot,
};

/** Inert, pre-rendered PDF page representation. */
export interface PdfPagePreview {
  pageNumber: number;
  imageUrl?: string;
  text?: string;
  width?: number;
  height?: number;
}

/** Resolved asset payload returned by an AssetResolver for preview or export. */
export interface ResolvedAsset {
  url: string;
  mediaType: string;
  alt?: string;
  textContent?: string;
  isMarkdown?: boolean;
  durationSeconds?: number;
  pdfPages?: PdfPagePreview[];
  /** Optional cleanup hook (for example, revoking an object URL). */
  release?: () => void;
}

/** Pure resolver abstraction: preview resolves private handles, export resolves embedded data. */
export type AssetResolver = (
  handle: AssetHandle,
) => Promise<ResolvedAsset | null> | ResolvedAsset | null;

export interface ShowcaseState {
  activeCollectionId: Id | null;
  activePieceId: Id | null;
  lightboxOpen: boolean;
  layout: LayoutId;
  colorMode: ColorMode;
}

export interface ShowcaseOptions {
  snapshot: PublicSnapshot;
  resolveAsset: AssetResolver;
  onBack?: () => void;
  initialCollectionId?: Id | null;
  initialPieceId?: Id | null;
  presentationMode?: boolean;
}

export interface ShowcaseController {
  unmount(): void;
  setLayout(layout: LayoutId): void;
  setColorMode(mode: ColorMode): void;
  openCollection(collectionId: Id | null): void;
  openPiece(pieceId: Id, triggerElement?: HTMLElement | null): void;
  closePiece(): void;
  getState(): ShowcaseState;
}
