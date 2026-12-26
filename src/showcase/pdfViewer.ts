import { isSafeMediaUrl } from "./sanitize";
import type { PdfPagePreview } from "./types";

export interface PdfViewerOptions {
  title: string;
  pages: PdfPagePreview[];
  fallbackText?: string;
}

/**
 * Inert, paginated PDF viewer.
 * Renders pre-extracted page images or text without executing PDF scripts or network requests.
 */
export function createPdfViewer(options: PdfViewerOptions): HTMLElement {
  const pages =
    options.pages.length > 0
      ? [...options.pages].sort((a, b) => a.pageNumber - b.pageNumber)
      : [
          {
            pageNumber: 1,
            text:
              options.fallbackText?.trim() ||
              "PDF document ready. Page previews will appear here once rendered.",
          },
        ];

  let pageIndex = 0;
  let touchStartX: number | null = null;

  const root = document.createElement("section");
  root.className = "sc-pdf-viewer";
  root.setAttribute("aria-label", `PDF viewer for ${options.title}`);
  root.tabIndex = 0;

  const controls = document.createElement("div");
  controls.className = "sc-pdf-controls";

  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "sc-btn";
  prevBtn.textContent = "Previous page";
  prevBtn.setAttribute("aria-label", `Previous page of ${options.title}`);

  const indicator = document.createElement("span");
  indicator.className = "sc-pdf-indicator";
  indicator.setAttribute("role", "status");

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "sc-btn";
  nextBtn.textContent = "Next page";
  nextBtn.setAttribute("aria-label", `Next page of ${options.title}`);

  const surface = document.createElement("div");
  surface.className = "sc-pdf-surface";

  const renderPage = () => {
    const page = pages[pageIndex];
    surface.replaceChildren();

    if (page.imageUrl && isSafeMediaUrl(page.imageUrl)) {
      const img = document.createElement("img");
      img.className = "sc-pdf-page-img";
      img.src = page.imageUrl;
      img.alt = `${options.title}, page ${page.pageNumber}`;
      surface.appendChild(img);
    }

    if (page.text) {
      const textBlock = document.createElement("pre");
      textBlock.className = "sc-pdf-page-text";
      textBlock.textContent = page.text;
      surface.appendChild(textBlock);
    } else if (!page.imageUrl || !isSafeMediaUrl(page.imageUrl)) {
      const empty = document.createElement("p");
      empty.className = "sc-pdf-empty";
      empty.textContent = `Page ${page.pageNumber} has no extractable text or preview.`;
      surface.appendChild(empty);
    }

    indicator.textContent = `Page ${pageIndex + 1} of ${pages.length}`;
    prevBtn.disabled = pageIndex === 0;
    nextBtn.disabled = pageIndex >= pages.length - 1;
  };

  const goPrev = () => {
    if (pageIndex > 0) {
      pageIndex--;
      renderPage();
    }
  };

  const goNext = () => {
    if (pageIndex < pages.length - 1) {
      pageIndex++;
      renderPage();
    }
  };

  prevBtn.addEventListener("click", goPrev);
  nextBtn.addEventListener("click", goNext);

  root.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      goPrev();
    } else if (event.key === "ArrowRight" || event.key === "PageDown") {
      event.preventDefault();
      goNext();
    }
  });

  surface.addEventListener("touchstart", (event) => {
    if (event.touches.length === 1) {
      touchStartX = event.touches[0].clientX;
    }
  });

  surface.addEventListener("touchend", (event) => {
    if (touchStartX === null || event.changedTouches.length === 0) return;
    const deltaX = event.changedTouches[0].clientX - touchStartX;
    touchStartX = null;
    if (Math.abs(deltaX) > 48) {
      if (deltaX < 0) goNext();
      else goPrev();
    }
  });

  controls.append(prevBtn, indicator, nextBtn);
  root.append(controls, surface);
  renderPage();
  return root;
}
