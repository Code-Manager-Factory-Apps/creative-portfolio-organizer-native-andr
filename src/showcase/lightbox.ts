import { isSafeMediaUrl } from "./sanitize";

export interface LightboxImageItem {
  url: string;
  alt: string;
  caption?: string;
}

export interface LightboxOptions {
  items: LightboxImageItem[];
  initialIndex?: number;
  triggerElement?: HTMLElement | null;
  onClose?: () => void;
}

export interface LightboxHandle {
  close(): void;
  element: HTMLElement;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;

/**
 * Open a zoomable, keyboard-and-touch-accessible image lightbox dialog.
 * Restores focus to the triggering element on close.
 */
export function openImageLightbox(
  host: HTMLElement,
  options: LightboxOptions,
): LightboxHandle {
  const safeItems = options.items.filter((item) => isSafeMediaUrl(item.url));
  const previousFocus =
    options.triggerElement ??
    (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  let currentIndex = Math.max(0, Math.min(options.initialIndex ?? 0, Math.max(0, safeItems.length - 1)));
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let touchStartX: number | null = null;
  let closed = false;

  const backdrop = document.createElement("div");
  backdrop.className = "sc-lightbox-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", "Image lightbox");

  const toolbar = document.createElement("div");
  toolbar.className = "sc-lightbox-toolbar";

  const counter = document.createElement("span");
  counter.className = "sc-lightbox-counter";

  const zoomOutBtn = document.createElement("button");
  zoomOutBtn.type = "button";
  zoomOutBtn.className = "sc-btn";
  zoomOutBtn.textContent = "Zoom out";
  zoomOutBtn.setAttribute("aria-label", "Zoom out");

  const zoomResetBtn = document.createElement("button");
  zoomResetBtn.type = "button";
  zoomResetBtn.className = "sc-btn";
  zoomResetBtn.setAttribute("aria-label", "Reset zoom");

  const zoomInBtn = document.createElement("button");
  zoomInBtn.type = "button";
  zoomInBtn.className = "sc-btn";
  zoomInBtn.textContent = "Zoom in";
  zoomInBtn.setAttribute("aria-label", "Zoom in");

  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "sc-btn";
  prevBtn.textContent = "Previous";
  prevBtn.setAttribute("aria-label", "Previous image");

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "sc-btn";
  nextBtn.textContent = "Next";
  nextBtn.setAttribute("aria-label", "Next image");

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "sc-btn sc-btn-primary";
  closeBtn.textContent = "Close";
  closeBtn.setAttribute("aria-label", "Close lightbox");

  const stage = document.createElement("div");
  stage.className = "sc-lightbox-stage";

  const img = document.createElement("img");
  img.className = "sc-lightbox-img";
  img.draggable = false;

  const captionEl = document.createElement("p");
  captionEl.className = "sc-lightbox-caption";

  const syncTransform = () => {
    img.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    img.dataset.zoom = String(zoom);
    zoomResetBtn.textContent = `${Math.round(zoom * 100)}%`;
    zoomOutBtn.disabled = zoom <= MIN_ZOOM;
    zoomInBtn.disabled = zoom >= MAX_ZOOM;
  };

  const syncItem = () => {
    const item = safeItems[currentIndex];
    if (item) {
      img.src = item.url;
      img.alt = item.alt;
      captionEl.textContent = item.caption ?? item.alt;
    } else {
      img.removeAttribute("src");
      img.alt = "Image unavailable";
      captionEl.textContent = "Image unavailable";
    }
    counter.textContent = safeItems.length > 0 ? `${currentIndex + 1} / ${safeItems.length}` : "0 / 0";
    prevBtn.disabled = safeItems.length <= 1 || currentIndex === 0;
    nextBtn.disabled = safeItems.length <= 1 || currentIndex >= safeItems.length - 1;
    prevBtn.hidden = safeItems.length <= 1;
    nextBtn.hidden = safeItems.length <= 1;
    zoom = 1;
    panX = 0;
    panY = 0;
    syncTransform();
  };

  const setZoom = (nextZoom: number) => {
    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(nextZoom * 100) / 100));
    if (zoom === 1) {
      panX = 0;
      panY = 0;
    }
    syncTransform();
  };

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", handleKeyDown, true);
    backdrop.remove();
    if (previousFocus && previousFocus.isConnected) {
      previousFocus.focus();
    }
    options.onClose?.();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setZoom(zoom + ZOOM_STEP);
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      setZoom(zoom - ZOOM_STEP);
    } else if (event.key === "0") {
      event.preventDefault();
      setZoom(1);
    } else if (event.key === "ArrowLeft" && currentIndex > 0) {
      event.preventDefault();
      currentIndex--;
      syncItem();
    } else if (event.key === "ArrowRight" && currentIndex < safeItems.length - 1) {
      event.preventDefault();
      currentIndex++;
      syncItem();
    } else if (event.key === "Tab") {
      const focusables = Array.from(
        backdrop.querySelectorAll<HTMLElement>("button:not(:disabled)"),
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  zoomInBtn.addEventListener("click", () => setZoom(zoom + ZOOM_STEP));
  zoomOutBtn.addEventListener("click", () => setZoom(zoom - ZOOM_STEP));
  zoomResetBtn.addEventListener("click", () => setZoom(1));
  prevBtn.addEventListener("click", () => {
    if (currentIndex > 0) {
      currentIndex--;
      syncItem();
    }
  });
  nextBtn.addEventListener("click", () => {
    if (currentIndex < safeItems.length - 1) {
      currentIndex++;
      syncItem();
    }
  });
  closeBtn.addEventListener("click", close);

  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop || event.target === stage) {
      close();
    }
  });

  img.addEventListener("dblclick", () => {
    setZoom(zoom > 1 ? 1 : 2);
  });

  stage.addEventListener("touchstart", (event) => {
    if (event.touches.length === 1) {
      touchStartX = event.touches[0].clientX;
    }
  });

  stage.addEventListener("touchend", (event) => {
    if (touchStartX === null || event.changedTouches.length === 0) return;
    const deltaX = event.changedTouches[0].clientX - touchStartX;
    touchStartX = null;
    if (zoom === 1 && Math.abs(deltaX) > 48) {
      if (deltaX < 0 && currentIndex < safeItems.length - 1) {
        currentIndex++;
        syncItem();
      } else if (deltaX > 0 && currentIndex > 0) {
        currentIndex--;
        syncItem();
      }
    }
  });

  toolbar.append(counter, prevBtn, nextBtn, zoomOutBtn, zoomResetBtn, zoomInBtn, closeBtn);
  stage.appendChild(img);
  backdrop.append(toolbar, stage, captionEl);
  host.appendChild(backdrop);

  syncItem();
  document.addEventListener("keydown", handleKeyDown, true);
  closeBtn.focus();

  return {
    close,
    element: backdrop,
  };
}
