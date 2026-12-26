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

const VALID_LAYOUTS = new Set<LayoutId>([
  "editorial",
  "gallery-grid",
  "minimal-list",
  "cinematic",
]);

const VALID_COLOR_MODES = new Set<ColorMode>(["light", "dark", "system"]);
const VALID_KINDS = new Set<MediaKind>(["image", "audio", "text", "pdf", "other"]);
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const DEFAULT_ACCENT = "#a84f38";

/** Input piece shape accepted by snapshot projection; extra/private fields are ignored. */
export interface SnapshotSourcePiece {
  id: Id;
  title: string;
  collectionId: Id;
  kind: MediaKind;
  assetHandles: readonly AssetHandle[];
  description: string;
  position: number;
  visible: boolean;
}

/** Input collection shape accepted by snapshot projection; extra/private fields are ignored. */
export interface SnapshotSourceCollection {
  id: Id;
  title: string;
  description: string;
  pieceIds?: readonly Id[];
}

/** Input portfolio shape accepted by snapshot projection; extra/private fields are ignored. */
export interface SnapshotSourcePortfolio {
  title: string;
  about: string;
  layout: LayoutId;
  colorMode: ColorMode;
  accent: string;
  coverAsset?: AssetHandle;
  collections: readonly SnapshotSourceCollection[];
  pieces: readonly SnapshotSourcePiece[];
}

export interface ProjectSnapshotOptions {
  /** Optional explicit allowlist of piece IDs to include in the public snapshot. */
  selectedPieceIds?: ReadonlySet<Id> | readonly Id[];
}

export function normalizeAccent(accent: string | undefined): string {
  const trimmed = (accent ?? "").trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : DEFAULT_ACCENT;
}

export function normalizeLayout(layout: string | undefined): LayoutId {
  return VALID_LAYOUTS.has(layout as LayoutId) ? (layout as LayoutId) : "editorial";
}

export function normalizeColorMode(colorMode: string | undefined): ColorMode {
  return VALID_COLOR_MODES.has(colorMode as ColorMode) ? (colorMode as ColorMode) : "light";
}

function normalizeKind(kind: string | undefined): MediaKind {
  return VALID_KINDS.has(kind as MediaKind) ? (kind as MediaKind) : "other";
}

function toSelectedSet(
  selectedPieceIds: ReadonlySet<Id> | readonly Id[] | undefined,
): ReadonlySet<Id> | null {
  if (!selectedPieceIds) return null;
  return selectedPieceIds instanceof Set ? selectedPieceIds : new Set(selectedPieceIds);
}

/**
 * Projects a portfolio's selected, visible works into an allowlisted PublicSnapshot.
 * Private fields, hidden pieces, and unreferenced metadata never enter the output.
 */
export function projectPublicSnapshot(
  source: SnapshotSourcePortfolio,
  options: ProjectSnapshotOptions = {},
): PublicSnapshot {
  const selectedSet = toSelectedSet(options.selectedPieceIds);

  const visiblePieces = source.pieces
    .filter((piece) => {
      if (!piece.visible) return false;
      if (selectedSet && !selectedSet.has(piece.id)) return false;
      return true;
    })
    .sort((a, b) => a.position - b.position);

  const piecesByCollection = new Map<Id, PublicPiece[]>();
  for (const piece of visiblePieces) {
    const publicPiece: PublicPiece = {
      id: piece.id,
      title: String(piece.title ?? "").trim() || "Untitled",
      kind: normalizeKind(piece.kind),
      description: String(piece.description ?? "").trim(),
      position: Number.isFinite(piece.position) ? piece.position : 0,
      assets: Array.isArray(piece.assetHandles)
        ? piece.assetHandles.filter((h): h is AssetHandle => typeof h === "string" && h.length > 0)
        : [],
    };
    const bucket = piecesByCollection.get(piece.collectionId);
    if (bucket) {
      bucket.push(publicPiece);
    } else {
      piecesByCollection.set(piece.collectionId, [publicPiece]);
    }
  }

  const collections: PublicCollection[] = [];
  for (const col of source.collections) {
    const pieces = piecesByCollection.get(col.id);
    if (!pieces || pieces.length === 0) continue;
    collections.push({
      id: col.id,
      title: String(col.title ?? "").trim() || "Collection",
      description: String(col.description ?? "").trim(),
      pieces,
    });
  }

  const cover =
    typeof source.coverAsset === "string" && source.coverAsset.trim().length > 0
      ? source.coverAsset
      : undefined;

  return {
    snapshotVersion: 1,
    portfolio: {
      title: String(source.title ?? "").trim() || "Untitled Portfolio",
      about: String(source.about ?? "").trim(),
      layout: normalizeLayout(source.layout),
      colorMode: normalizeColorMode(source.colorMode),
      accent: normalizeAccent(source.accent),
      ...(cover ? { cover } : {}),
    },
    collections,
  };
}
