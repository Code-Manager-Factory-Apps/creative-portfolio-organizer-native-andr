import { createShowcaseAudioPlayer, formatDuration } from "./audioPlayer";
import { openImageLightbox, type LightboxHandle } from "./lightbox";
import { createPdfViewer } from "./pdfViewer";
import { isSafeMediaUrl, renderSafeMarkdown, sanitizeAccentColor } from "./sanitize";
import { ensureShowcaseStyles } from "./styles";
import type {
  AssetHandle,
  ColorMode,
  Id,
  LayoutId,
  PublicCollection,
  PublicPiece,
  ResolvedAsset,
  ShowcaseController,
  ShowcaseOptions,
  ShowcaseState,
} from "./types";

interface NormalizedPiece {
  piece: PublicPiece;
  collection: PublicCollection;
}

const LAYOUT_LABELS: Record<LayoutId, string> = {
  editorial: "Editorial",
  "gallery-grid": "Gallery grid",
  "minimal-list": "Minimal list",
  cinematic: "Cinematic",
};

const KIND_LABELS: Record<PublicPiece["kind"], string> = {
  image: "Image",
  audio: "Audio",
  text: "Text",
  pdf: "PDF",
  other: "Work",
};

function normalizeWorks(collections: PublicCollection[]): NormalizedPiece[] {
  const result: NormalizedPiece[] = [];
  for (const collection of collections) {
    const visiblePieces = collection.pieces
      .slice()
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    for (const piece of visiblePieces) {
      result.push({ piece, collection });
    }
  }
  return result;
}

function isMarkdownPiece(piece: PublicPiece, asset: ResolvedAsset | null): boolean {
  if (asset?.isMarkdown) return true;
  if (asset?.mediaType === "text/markdown") return true;
  return piece.title.toLowerCase().endsWith(".md");
}

/**
 * Render a public portfolio snapshot into `host` using an asset resolver.
 * Works completely offline with zero Tauri or network dependencies.
 */
export function renderShowcase(
  host: HTMLElement,
  options: ShowcaseOptions,
): ShowcaseController {
  ensureShowcaseStyles(host.ownerDocument);

  const { snapshot, resolveAsset } = options;
  const allWorks = normalizeWorks(snapshot.collections);

  let activeCollectionId: Id | null = options.initialCollectionId ?? null;
  let activePieceId: Id | null = options.initialPieceId ?? null;
  let layout: LayoutId = snapshot.portfolio.layout;
  let colorMode: ColorMode = snapshot.portfolio.colorMode;
  let lastTriggerPieceId: Id | null = null;
  let activeLightbox: LightboxHandle | null = null;
  let unmounted = false;
  let renderGeneration = 0;

  const assetCache = new Map<AssetHandle, ResolvedAsset | null>();
  const releaseCallbacks = new Set<() => void>();

  const resolveCached = async (handle: AssetHandle): Promise<ResolvedAsset | null> => {
    if (assetCache.has(handle)) {
      return assetCache.get(handle) ?? null;
    }
    const resolved = await resolveAsset(handle);
    if (unmounted) {
      resolved?.release?.();
      return null;
    }
    assetCache.set(handle, resolved);
    if (resolved?.release) {
      releaseCallbacks.add(resolved.release);
    }
    return resolved;
  };

  const root = document.createElement("div");
  root.className = "sc-root";
  root.dataset.layout = layout;
  root.dataset.colorMode = colorMode;
  root.style.setProperty("--sc-accent", sanitizeAccentColor(snapshot.portfolio.accent));

  const container = document.createElement("div");
  container.className = "sc-container";
  root.appendChild(container);
  host.replaceChildren(root);

  const getFilteredWorks = (): NormalizedPiece[] => {
    if (!activeCollectionId) return allWorks;
    return allWorks.filter((entry) => entry.collection.id === activeCollectionId);
  };

  const closeActiveLightbox = () => {
    if (activeLightbox) {
      activeLightbox.close();
      activeLightbox = null;
    }
  };

  const handleGlobalKeyDown = (event: KeyboardEvent) => {
    if (unmounted) return;
    if (event.key === "Escape" && !activeLightbox && activePieceId) {
      event.preventDefault();
      closePiece();
    }
  };
  document.addEventListener("keydown", handleGlobalKeyDown);

  const renderHero = async (gen: number, target: HTMLElement) => {
    const hero = document.createElement("header");
    hero.className = "sc-hero";

    const info = document.createElement("div");
    const eyebrow = document.createElement("p");
    eyebrow.className = "sc-eyebrow";
    const collectionCount = snapshot.collections.length;
    const workCount = allWorks.length;
    eyebrow.textContent = `${LAYOUT_LABELS[layout]} · ${collectionCount} ${
      collectionCount === 1 ? "collection" : "collections"
    } · ${workCount} ${workCount === 1 ? "work" : "works"}`;

    const title = document.createElement("h1");
    title.className = "sc-title";
    title.textContent = snapshot.portfolio.title || "Untitled Portfolio";

    const about = document.createElement("p");
    about.className = "sc-about";
    about.textContent = snapshot.portfolio.about;

    info.append(eyebrow, title);
    if (snapshot.portfolio.about.trim()) {
      info.appendChild(about);
    }
    hero.appendChild(info);

    if (snapshot.portfolio.cover) {
      const coverAsset = await resolveCached(snapshot.portfolio.cover);
      if (gen !== renderGeneration || unmounted) return;
      if (coverAsset && isSafeMediaUrl(coverAsset.url) && coverAsset.mediaType.startsWith("image/")) {
        hero.classList.add("has-cover");
        const img = document.createElement("img");
        img.className = "sc-hero-cover";
        img.src = coverAsset.url;
        img.alt = coverAsset.alt ?? `${snapshot.portfolio.title} cover`;
        hero.appendChild(img);
      }
    }

    target.appendChild(hero);
  };

  const renderCollectionsNav = (target: HTMLElement) => {
    if (snapshot.collections.length === 0) return;

    const nav = document.createElement("nav");
    nav.className = "sc-collections-nav";
    nav.setAttribute("aria-label", "Portfolio collections");
    nav.setAttribute("role", "tablist");

    const tabs: HTMLButtonElement[] = [];

    const makeTab = (id: Id | null, label: string, count: number) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sc-collection-tab";
      btn.setAttribute("role", "tab");
      const selected = activeCollectionId === id;
      btn.setAttribute("aria-selected", String(selected));
      btn.textContent = `${label} (${count})`;
      btn.addEventListener("click", () => {
        openCollection(id);
      });
      tabs.push(btn);
      return btn;
    };

    nav.appendChild(makeTab(null, "All works", allWorks.length));
    for (const col of snapshot.collections) {
      const count = col.pieces.length;
      nav.appendChild(makeTab(col.id, col.title, count));
    }

    nav.addEventListener("keydown", (event) => {
      const currentIdx = tabs.indexOf(document.activeElement as HTMLButtonElement);
      if (currentIdx === -1) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        const next = tabs[(currentIdx + 1) % tabs.length];
        next.focus();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        const prev = tabs[(currentIdx - 1 + tabs.length) % tabs.length];
        prev.focus();
      }
    });

    target.appendChild(nav);

    if (activeCollectionId) {
      const activeCol = snapshot.collections.find((c) => c.id === activeCollectionId);
      if (activeCol?.description.trim()) {
        const intro = document.createElement("p");
        intro.className = "sc-collection-intro";
        intro.textContent = activeCol.description;
        target.appendChild(intro);
      }
    }
  };

  const renderGridOrList = async (gen: number, target: HTMLElement) => {
    const works = getFilteredWorks();
    if (works.length === 0) {
      const empty = document.createElement("div");
      empty.className = "sc-empty-state";
      empty.textContent = "No visible works in this view yet.";
      target.appendChild(empty);
      return;
    }

    const section = document.createElement("section");
    section.className = "sc-works";
    section.setAttribute("aria-label", "Portfolio works");

    const resolvedFirstAssets = await Promise.all(
      works.map(({ piece }) =>
        piece.assets[0] ? resolveCached(piece.assets[0]) : Promise.resolve(null),
      ),
    );
    if (gen !== renderGeneration || unmounted) return;

    works.forEach(({ piece, collection }, idx) => {
      const asset = resolvedFirstAssets[idx];
      const card = document.createElement("article");
      card.className = "sc-piece-card";
      if (layout === "cinematic" && idx === 0) {
        card.classList.add("is-featured");
      }

      const trigger = document.createElement("button");
      trigger.type = "button";
      trigger.className = "sc-piece-trigger";
      trigger.dataset.pieceId = piece.id;
      trigger.setAttribute("aria-label", `Open ${piece.title}`);

      if (piece.kind === "image" && asset && isSafeMediaUrl(asset.url)) {
        const img = document.createElement("img");
        img.className = "sc-piece-thumb";
        img.src = asset.url;
        img.alt = asset.alt ?? piece.title;
        trigger.appendChild(img);
      } else if (piece.kind === "text" && asset?.textContent) {
        const preview = document.createElement("div");
        preview.className = "sc-piece-preview-box";
        preview.textContent = asset.textContent.slice(0, 180);
        trigger.appendChild(preview);
      } else if (piece.kind === "pdf" && asset?.pdfPages?.[0]?.imageUrl && isSafeMediaUrl(asset.pdfPages[0].imageUrl)) {
        const img = document.createElement("img");
        img.className = "sc-piece-thumb";
        img.src = asset.pdfPages[0].imageUrl;
        img.alt = `${piece.title} page 1`;
        trigger.appendChild(img);
      }

      const body = document.createElement("div");
      body.className = "sc-piece-body";

      const meta = document.createElement("div");
      meta.className = "sc-piece-meta";
      const kindSpan = document.createElement("span");
      kindSpan.textContent = `${collection.title} · ${KIND_LABELS[piece.kind]}`;
      meta.appendChild(kindSpan);

      if (piece.kind === "audio" && typeof asset?.durationSeconds === "number") {
        const durSpan = document.createElement("span");
        durSpan.textContent = formatDuration(asset.durationSeconds);
        meta.appendChild(durSpan);
      } else if (piece.kind === "pdf" && asset?.pdfPages?.length) {
        const pagesSpan = document.createElement("span");
        pagesSpan.textContent = `${asset.pdfPages.length} ${
          asset.pdfPages.length === 1 ? "page" : "pages"
        }`;
        meta.appendChild(pagesSpan);
      }

      const h2 = document.createElement("h2");
      h2.className = "sc-piece-title";
      h2.textContent = piece.title;

      const desc = document.createElement("p");
      desc.className = "sc-piece-desc";
      desc.textContent = piece.description;

      body.append(meta, h2);
      if (piece.description.trim()) {
        body.appendChild(desc);
      }

      if (layout === "cinematic" && idx === 0 && piece.kind === "audio") {
        const cta = document.createElement("span");
        cta.className = "sc-btn sc-btn-primary";
        cta.textContent = "Listen to featured work";
        body.appendChild(cta);
      }

      trigger.appendChild(body);
      trigger.addEventListener("click", () => {
        openPiece(piece.id, trigger);
      });

      card.appendChild(trigger);
      section.appendChild(card);
    });

    target.appendChild(section);
  };

  const renderPieceDetail = async (gen: number, target: HTMLElement) => {
    const works = getFilteredWorks();
    const index = works.findIndex((w) => w.piece.id === activePieceId);
    const entry = index >= 0 ? works[index] : allWorks.find((w) => w.piece.id === activePieceId);

    if (!entry) {
      activePieceId = null;
      await render(gen);
      return;
    }

    const { piece, collection } = entry;
    const detail = document.createElement("article");
    detail.className = "sc-detail";
    detail.setAttribute("aria-label", piece.title);

    const nav = document.createElement("div");
    nav.className = "sc-detail-nav";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "sc-btn";
    backBtn.textContent = "Back to portfolio";
    backBtn.setAttribute("aria-label", "Back to portfolio");
    backBtn.addEventListener("click", () => closePiece());

    const navGroup = document.createElement("div");
    navGroup.className = "sc-detail-nav-group";

    const prevPiece = index > 0 ? works[index - 1].piece : null;
    const nextPiece = index >= 0 && index < works.length - 1 ? works[index + 1].piece : null;

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "sc-btn";
    prevBtn.textContent = "Previous piece";
    prevBtn.disabled = !prevPiece;
    if (prevPiece) {
      prevBtn.addEventListener("click", () => openPiece(prevPiece.id));
    }

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "sc-btn";
    nextBtn.textContent = "Next piece";
    nextBtn.disabled = !nextPiece;
    if (nextPiece) {
      nextBtn.addEventListener("click", () => openPiece(nextPiece.id));
    }

    navGroup.append(prevBtn, nextBtn);
    nav.append(backBtn, navGroup);

    const header = document.createElement("header");
    header.className = "sc-detail-header";
    const eyebrow = document.createElement("p");
    eyebrow.className = "sc-eyebrow";
    eyebrow.textContent = `${collection.title} · ${KIND_LABELS[piece.kind]}`;
    const title = document.createElement("h1");
    title.className = "sc-detail-title";
    title.textContent = piece.title;
    const desc = document.createElement("p");
    desc.className = "sc-about";
    desc.textContent = piece.description;
    header.append(eyebrow, title);
    if (piece.description.trim()) {
      header.appendChild(desc);
    }

    const stage = document.createElement("div");
    stage.className = "sc-detail-stage";

    const primaryHandle = piece.assets[0];
    const primaryAsset = primaryHandle ? await resolveCached(primaryHandle) : null;
    if (gen !== renderGeneration || unmounted) return;

    if (piece.kind === "image") {
      if (primaryAsset && isSafeMediaUrl(primaryAsset.url)) {
        const wrap = document.createElement("div");
        wrap.className = "sc-detail-image-wrap";

        const img = document.createElement("img");
        img.className = "sc-detail-image";
        img.src = primaryAsset.url;
        img.alt = primaryAsset.alt ?? piece.title;

        const zoomBtn = document.createElement("button");
        zoomBtn.type = "button";
        zoomBtn.className = "sc-btn sc-btn-primary";
        zoomBtn.textContent = "Open zoomable lightbox";
        zoomBtn.setAttribute("aria-label", `Open zoomable lightbox for ${piece.title}`);

        const launchLightbox = async (triggerEl: HTMLElement) => {
          const imageEntries = works.filter((w) => w.piece.kind === "image");
          const resolvedImages = await Promise.all(
            imageEntries.map(async (w) => {
              const handle = w.piece.assets[0];
              const resolved = handle ? await resolveCached(handle) : null;
              return resolved && isSafeMediaUrl(resolved.url)
                ? {
                    id: w.piece.id,
                    url: resolved.url,
                    alt: resolved.alt ?? w.piece.title,
                    caption: `${w.piece.title}${w.piece.description ? ` — ${w.piece.description}` : ""}`,
                  }
                : null;
            }),
          );
          const validItems = resolvedImages.filter(
            (item): item is NonNullable<typeof item> => item !== null,
          );
          const initialIndex = Math.max(
            0,
            validItems.findIndex((item) => item.id === piece.id),
          );
          closeActiveLightbox();
          activeLightbox = openImageLightbox(root, {
            items: validItems,
            initialIndex,
            triggerElement: triggerEl,
            onClose: () => {
              activeLightbox = null;
            },
          });
        };

        img.addEventListener("click", () => {
          void launchLightbox(zoomBtn);
        });
        zoomBtn.addEventListener("click", () => {
          void launchLightbox(zoomBtn);
        });

        wrap.append(img, zoomBtn);
        stage.appendChild(wrap);
      } else {
        const missing = document.createElement("p");
        missing.textContent = "Image preview is unavailable offline.";
        stage.appendChild(missing);
      }
    } else if (piece.kind === "audio") {
      const player = createShowcaseAudioPlayer({
        title: piece.title,
        src: primaryAsset?.url ?? "",
        durationHintSeconds: primaryAsset?.durationSeconds,
      });
      stage.appendChild(player);
    } else if (piece.kind === "text") {
      const content = primaryAsset?.textContent ?? "";
      if (isMarkdownPiece(piece, primaryAsset)) {
        const mdContainer = document.createElement("div");
        mdContainer.className = "sc-markdown-body";
        mdContainer.appendChild(renderSafeMarkdown(content));
        stage.appendChild(mdContainer);
      } else {
        const textContainer = document.createElement("div");
        textContainer.className = "sc-typeset-text";
        textContainer.textContent = content || piece.description;
        stage.appendChild(textContainer);
      }
    } else if (piece.kind === "pdf") {
      const pdfViewer = createPdfViewer({
        title: piece.title,
        pages: primaryAsset?.pdfPages ?? [],
        fallbackText: primaryAsset?.textContent ?? piece.description,
      });
      stage.appendChild(pdfViewer);
    } else {
      const fallback = document.createElement("p");
      fallback.textContent = primaryAsset?.textContent ?? piece.description;
      stage.appendChild(fallback);
    }

    detail.append(nav, header, stage);
    target.appendChild(detail);
    backBtn.focus();
  };

  const render = async (gen = ++renderGeneration) => {
    if (unmounted) return;
    root.dataset.layout = layout;
    root.dataset.colorMode = colorMode;

    const fragment = document.createDocumentFragment();
    if (activePieceId) {
      await renderPieceDetail(gen, fragment as unknown as HTMLElement);
    } else {
      await renderHero(gen, fragment as unknown as HTMLElement);
      if (gen !== renderGeneration || unmounted) return;
      renderCollectionsNav(fragment as unknown as HTMLElement);
      await renderGridOrList(gen, fragment as unknown as HTMLElement);
    }

    if (gen !== renderGeneration || unmounted) return;
    container.replaceChildren(fragment);

    if (!activePieceId && lastTriggerPieceId) {
      const escapedId =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(lastTriggerPieceId)
          : lastTriggerPieceId.replace(/["\\]/g, "\\$&");
      const trigger = container.querySelector<HTMLElement>(
        `[data-piece-id="${escapedId}"]`,
      );
      lastTriggerPieceId = null;
      trigger?.focus();
    }
  };

  const setLayout = (nextLayout: LayoutId) => {
    layout = nextLayout;
    void render();
  };

  const setColorMode = (nextMode: ColorMode) => {
    colorMode = nextMode;
    root.dataset.colorMode = nextMode;
  };

  const openCollection = (collectionId: Id | null) => {
    activeCollectionId = collectionId;
    activePieceId = null;
    closeActiveLightbox();
    void render();
  };

  const openPiece = (pieceId: Id, triggerElement?: HTMLElement | null) => {
    if (triggerElement) {
      lastTriggerPieceId = pieceId;
    } else if (!lastTriggerPieceId) {
      lastTriggerPieceId = pieceId;
    }
    activePieceId = pieceId;
    closeActiveLightbox();
    void render();
  };

  const closePiece = () => {
    closeActiveLightbox();
    if (activePieceId) {
      activePieceId = null;
      void render();
    } else {
      options.onBack?.();
    }
  };

  const unmount = () => {
    if (unmounted) return;
    unmounted = true;
    closeActiveLightbox();
    document.removeEventListener("keydown", handleGlobalKeyDown);
    for (const release of releaseCallbacks) {
      release();
    }
    releaseCallbacks.clear();
    assetCache.clear();
    host.replaceChildren();
  };

  const getState = (): ShowcaseState => ({
    activeCollectionId,
    activePieceId,
    lightboxOpen: activeLightbox !== null,
    layout,
    colorMode,
  });

  void render();

  return {
    unmount,
    setLayout,
    setColorMode,
    openCollection,
    openPiece,
    closePiece,
    getState,
  };
}
