import type { AssetHandle, PublicCollection, PublicPiece, PublicSnapshot } from "../contracts";
import { composeCoverFallback, renderComposedCoverElement } from "../snapshot";

export interface PreviewRenderOptions {
  resolveAssetUrl?: (handle: AssetHandle) => string | undefined;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderPreviewPiece(
  piece: PublicPiece,
  resolveAssetUrl?: (handle: AssetHandle) => string | undefined,
): HTMLElement {
  const card = el("article", "preview-piece-card");
  card.dataset.pieceId = piece.id;
  card.dataset.kind = piece.kind;

  const primaryHandle = piece.assets[0];
  const resolvedUrl = primaryHandle && resolveAssetUrl ? resolveAssetUrl(primaryHandle) : undefined;

  if (piece.kind === "image" && resolvedUrl) {
    const img = document.createElement("img");
    img.className = "preview-piece-image";
    img.src = resolvedUrl;
    img.alt = piece.title;
    card.append(img);
  } else if (piece.kind === "audio" && resolvedUrl) {
    const audio = document.createElement("audio");
    audio.className = "preview-piece-audio";
    audio.controls = true;
    audio.src = resolvedUrl;
    audio.setAttribute("aria-label", `Play ${piece.title}`);
    card.append(audio);
  }

  const body = el("div", "preview-piece-body");
  body.append(el("span", "preview-piece-kind", piece.kind.toUpperCase()));
  body.append(el("h3", "preview-piece-title", piece.title));
  if (piece.description) {
    body.append(el("p", "preview-piece-description", piece.description));
  }
  card.append(body);
  return card;
}

function renderPreviewCollection(
  collection: PublicCollection,
  layout: PublicSnapshot["portfolio"]["layout"],
  resolveAssetUrl?: (handle: AssetHandle) => string | undefined,
): HTMLElement {
  const section = el("section", "preview-collection");
  section.dataset.collectionId = collection.id;

  const heading = el("header", "preview-collection-header");
  heading.append(el("h2", "preview-collection-title", collection.title));
  if (collection.description) {
    heading.append(el("p", "preview-collection-description", collection.description));
  }
  section.append(heading);

  const list = el("div", "preview-pieces-grid");
  list.dataset.layout = layout;
  const sortedPieces = [...collection.pieces].sort((a, b) => a.position - b.position);
  for (const piece of sortedPieces) {
    list.append(renderPreviewPiece(piece, resolveAssetUrl));
  }
  section.append(list);
  return section;
}

/**
 * Renders a PublicSnapshot into a live DOM tree.
 * Consumes only allowlisted snapshot fields and an opaque asset resolver.
 */
export function renderSnapshotPreview(
  snapshot: PublicSnapshot,
  options: PreviewRenderOptions = {},
): HTMLElement {
  const { portfolio, collections } = snapshot;
  const root = el("section", "designer-preview");
  root.dataset.testid = "live-preview";
  root.dataset.layout = portfolio.layout;
  root.dataset.colorMode = portfolio.colorMode;
  root.style.setProperty(
    "--accent",
    /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(portfolio.accent.trim()) ? portfolio.accent.trim() : "#a84f38",
  );
  root.setAttribute("aria-label", `Live preview of ${portfolio.title}`);

  // Cover or composed fallback
  const coverSlot = el("div", "preview-cover-slot");
  const coverUrl =
    portfolio.cover && options.resolveAssetUrl
      ? options.resolveAssetUrl(portfolio.cover)
      : undefined;

  if (portfolio.cover && coverUrl) {
    const img = document.createElement("img");
    img.className = "preview-cover-image";
    img.dataset.coverKind = "image";
    img.src = coverUrl;
    img.alt = `${portfolio.title} cover`;
    coverSlot.append(img);
  } else {
    const fallback = composeCoverFallback(snapshot);
    coverSlot.append(renderComposedCoverElement(fallback));
  }
  root.append(coverSlot);

  // Header
  const header = el("header", "preview-header");
  header.append(el("h1", "preview-title", portfolio.title));
  if (portfolio.about) {
    header.append(el("p", "preview-about", portfolio.about));
  }
  root.append(header);

  // Collections & Works
  if (collections.length === 0) {
    root.append(
      el("p", "preview-empty", "Select at least one work to include in your public portfolio."),
    );
  } else {
    const body = el("div", "preview-collections");
    for (const collection of collections) {
      body.append(renderPreviewCollection(collection, portfolio.layout, options.resolveAssetUrl));
    }
    root.append(body);
  }

  return root;
}
