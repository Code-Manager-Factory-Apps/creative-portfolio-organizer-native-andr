import type { LayoutId, MediaKind } from "../contracts";

export interface LayoutSuggestion {
  layout: LayoutId;
  reason: string;
  counts: Record<MediaKind, number>;
  total: number;
}

export interface SuggestiblePiece {
  kind: MediaKind;
  visible?: boolean;
}

export const LAYOUT_LABELS: Record<LayoutId, string> = {
  editorial: "Editorial",
  "gallery-grid": "Gallery grid",
  "minimal-list": "Minimal list",
  cinematic: "Cinematic",
};

/**
 * Suggests the best portfolio layout from the content mix and explains why.
 * Runs entirely on-device using deterministic media-kind counts.
 */
export function suggestLayout(pieces: readonly SuggestiblePiece[]): LayoutSuggestion {
  const counts: Record<MediaKind, number> = {
    image: 0,
    audio: 0,
    text: 0,
    pdf: 0,
    other: 0,
  };

  const visiblePieces = pieces.filter((p) => p.visible !== false);
  const pool = visiblePieces.length > 0 ? visiblePieces : pieces;

  for (const piece of pool) {
    counts[piece.kind] = (counts[piece.kind] ?? 0) + 1;
  }

  const total = pool.length;

  if (total === 0) {
    return {
      layout: "minimal-list",
      reason: "Minimal list keeps an empty or starting portfolio clean until you add works.",
      counts,
      total,
    };
  }

  if (total <= 2) {
    return {
      layout: "minimal-list",
      reason: `Minimal list works best for a focused set of ${total} ${total === 1 ? "work" : "works"}.`,
      counts,
      total,
    };
  }

  if (counts.image / total >= 0.5 && counts.image > counts.text && counts.image > counts.audio) {
    return {
      layout: "gallery-grid",
      reason: `Gallery grid highlights your ${counts.image} visual ${
        counts.image === 1 ? "work" : "works"
      } with balanced tiles and captions.`,
      counts,
      total,
    };
  }

  if (counts.text / total >= 0.5 && counts.text >= counts.image && counts.text >= counts.audio) {
    return {
      layout: "editorial",
      reason: `Editorial gives your ${counts.text} written ${
        counts.text === 1 ? "piece" : "pieces"
      } a serif reading measure and preserved line breaks.`,
      counts,
      total,
    };
  }

  if (counts.audio / total >= 0.5 && counts.audio >= counts.image && counts.audio >= counts.text) {
    return {
      layout: "cinematic",
      reason: `Cinematic pairs your ${counts.audio} audio ${
        counts.audio === 1 ? "recording" : "recordings"
      } with a full-width stage and large playback controls.`,
      counts,
      total,
    };
  }

  return {
    layout: "minimal-list",
    reason: `Minimal list keeps a mixed set of ${total} works scannable with titles, previews, and durations.`,
    counts,
    total,
  };
}
