import type { ColorMode, LayoutId, PublicSnapshot } from "../contracts";

export interface ComposedCoverFallback {
  kind: "composed";
  monogram: string;
  title: string;
  subtitle: string;
  accent: string;
  colorMode: ColorMode;
  layout: LayoutId;
  collectionCount: number;
  pieceCount: number;
}

function buildMonogram(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "P";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
}

/**
 * Produces a deterministic composed cover model when no cover image is set.
 * Uses only public snapshot fields and never references external assets.
 */
export function composeCoverFallback(snapshot: PublicSnapshot): ComposedCoverFallback {
  const pieceCount = snapshot.collections.reduce((sum, col) => sum + col.pieces.length, 0);
  const collectionCount = snapshot.collections.length;
  const title = snapshot.portfolio.title || "Untitled Portfolio";
  const subtitle =
    snapshot.portfolio.about ||
    `${pieceCount} ${pieceCount === 1 ? "work" : "works"} across ${collectionCount} ${
      collectionCount === 1 ? "collection" : "collections"
    }`;

  return {
    kind: "composed",
    monogram: buildMonogram(title),
    title,
    subtitle,
    accent: snapshot.portfolio.accent,
    colorMode: snapshot.portfolio.colorMode,
    layout: snapshot.portfolio.layout,
    collectionCount,
    pieceCount,
  };
}

/**
 * Renders the composed fallback cover into a safe DOM element without innerHTML.
 */
export function renderComposedCoverElement(fallback: ComposedCoverFallback): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "cover-fallback";
  wrapper.dataset.coverFallback = "composed";
  wrapper.dataset.layout = fallback.layout;
  wrapper.dataset.colorMode = fallback.colorMode;
  wrapper.style.setProperty(
    "--accent",
    /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(fallback.accent.trim()) ? fallback.accent.trim() : "#a84f38",
  );
  wrapper.setAttribute("role", "img");
  wrapper.setAttribute("aria-label", `Composed cover for ${fallback.title}`);

  const monogram = document.createElement("span");
  monogram.className = "cover-fallback-monogram";
  monogram.setAttribute("aria-hidden", "true");
  monogram.textContent = fallback.monogram;

  const meta = document.createElement("div");
  meta.className = "cover-fallback-meta";

  const eyebrow = document.createElement("span");
  eyebrow.className = "cover-fallback-eyebrow";
  eyebrow.textContent = `${fallback.pieceCount} ${
    fallback.pieceCount === 1 ? "work" : "works"
  } · ${fallback.collectionCount} ${
    fallback.collectionCount === 1 ? "collection" : "collections"
  }`;

  const titleEl = document.createElement("strong");
  titleEl.className = "cover-fallback-title";
  titleEl.textContent = fallback.title;

  const subtitleEl = document.createElement("p");
  subtitleEl.className = "cover-fallback-subtitle";
  subtitleEl.textContent = fallback.subtitle;

  meta.append(eyebrow, titleEl, subtitleEl);
  wrapper.append(monogram, meta);
  return wrapper;
}
