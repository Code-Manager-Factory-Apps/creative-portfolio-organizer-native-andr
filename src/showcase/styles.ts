/** Self-contained CSS for both in-app preview and standalone offline HTML export. */

export const SHOWCASE_CSS = `
.sc-root {
  --sc-paper: var(--paper, #f4f0e8);
  --sc-paper-elevated: var(--paper-elevated, #faf7f1);
  --sc-paper-sunken: var(--paper-sunken, #ebe5d9);
  --sc-ink: var(--ink, #262521);
  --sc-ink-muted: var(--ink-muted, #5b574f);
  --sc-hairline: var(--hairline, rgba(38, 37, 33, 0.14));
  --sc-accent: var(--accent, #a84f38);
  --sc-accent-ink: var(--accent-ink, #ffffff);
  --sc-accent-soft: var(--accent-soft, rgba(168, 79, 56, 0.12));
  --sc-serif: var(--font-serif, Georgia, "Times New Roman", serif);
  --sc-sans: var(--font-sans, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  --sc-mono: var(--font-mono, ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace);

  background: var(--sc-paper);
  color: var(--sc-ink);
  font-family: var(--sc-sans);
  line-height: 1.55;
  min-height: 100%;
  padding: clamp(16px, 3vw, 36px);
  box-sizing: border-box;
}

.sc-root[data-color-mode="dark"] {
  --sc-paper: #191815;
  --sc-paper-elevated: #23211d;
  --sc-paper-sunken: #12110f;
  --sc-ink: #f1ede4;
  --sc-ink-muted: #b8b2a6;
  --sc-hairline: rgba(241, 237, 228, 0.15);
  --sc-accent-soft: rgba(214, 122, 98, 0.18);
}

@media (prefers-color-scheme: dark) {
  .sc-root[data-color-mode="system"] {
    --sc-paper: #191815;
    --sc-paper-elevated: #23211d;
    --sc-paper-sunken: #12110f;
    --sc-ink: #f1ede4;
    --sc-ink-muted: #b8b2a6;
    --sc-hairline: rgba(241, 237, 228, 0.15);
    --sc-accent-soft: rgba(214, 122, 98, 0.18);
  }
}

.sc-root *,
.sc-root *::before,
.sc-root *::after {
  box-sizing: border-box;
}

.sc-root :focus-visible {
  outline: 2px solid var(--sc-accent);
  outline-offset: 2px;
}

.sc-container {
  max-width: 1120px;
  margin: 0 auto;
}

.sc-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  min-width: 44px;
  padding: 8px 14px;
  border-radius: 8px;
  border: 1px solid var(--sc-hairline);
  background: var(--sc-paper-elevated);
  color: var(--sc-ink);
  font-family: inherit;
  font-size: 0.9375rem;
  font-weight: 500;
  cursor: pointer;
}

.sc-btn:hover:not(:disabled) {
  border-color: var(--sc-accent);
}

.sc-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.sc-btn-primary {
  background: var(--sc-accent);
  color: var(--sc-accent-ink);
  border-color: var(--sc-accent);
}

.sc-hero {
  display: grid;
  gap: 20px;
  padding-bottom: 24px;
  border-bottom: 1px solid var(--sc-hairline);
  margin-bottom: 24px;
}

.sc-hero.has-cover {
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  align-items: center;
}

.sc-hero-cover {
  width: 100%;
  aspect-ratio: 16 / 10;
  object-fit: cover;
  border-radius: 12px;
  border: 1px solid var(--sc-hairline);
  background: var(--sc-paper-sunken);
}

.sc-eyebrow {
  margin: 0 0 8px;
  font-size: 0.8125rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--sc-ink-muted);
}

.sc-title {
  margin: 0 0 12px;
  font-family: var(--sc-serif);
  font-size: clamp(1.75rem, 4vw, 2.75rem);
  line-height: 1.15;
}

.sc-about {
  margin: 0;
  max-width: 64ch;
  color: var(--sc-ink-muted);
  font-size: 1.03rem;
}

.sc-collections-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}

.sc-collection-tab {
  min-height: 44px;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--sc-hairline);
  background: var(--sc-paper-elevated);
  color: var(--sc-ink);
  font: inherit;
  font-size: 0.9rem;
  cursor: pointer;
}

.sc-collection-tab[aria-selected="true"] {
  background: var(--sc-accent);
  color: var(--sc-accent-ink);
  border-color: var(--sc-accent);
}

.sc-collection-intro {
  margin: 0 0 20px;
  color: var(--sc-ink-muted);
  max-width: 66ch;
}

.sc-empty-state {
  padding: 32px 24px;
  border-radius: 12px;
  border: 1px dashed var(--sc-hairline);
  background: var(--sc-paper-elevated);
  text-align: center;
  color: var(--sc-ink-muted);
}

/* Piece cards and composition layouts */
.sc-works {
  display: grid;
  gap: 20px;
}

.sc-piece-card {
  margin: 0;
  border: 1px solid var(--sc-hairline);
  border-radius: 12px;
  background: var(--sc-paper-elevated);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.sc-piece-trigger {
  display: flex;
  flex-direction: column;
  width: 100%;
  text-align: left;
  background: transparent;
  border: 0;
  padding: 0;
  color: inherit;
  font: inherit;
  cursor: pointer;
  min-height: 44px;
}

.sc-piece-thumb {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  display: block;
  background: var(--sc-paper-sunken);
}

.sc-piece-preview-box {
  padding: 18px;
  background: var(--sc-paper-sunken);
  border-bottom: 1px solid var(--sc-hairline);
  font-family: var(--sc-serif);
  white-space: pre-wrap;
  max-height: 180px;
  overflow: hidden;
}

.sc-piece-body {
  padding: 16px;
  display: grid;
  gap: 6px;
}

.sc-piece-meta {
  font-size: 0.8125rem;
  color: var(--sc-ink-muted);
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.sc-piece-title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 600;
}

.sc-piece-desc {
  margin: 0;
  color: var(--sc-ink-muted);
  font-size: 0.9375rem;
}

/* 1. Editorial */
.sc-root[data-layout="editorial"] .sc-works {
  max-width: 68ch;
  margin: 0 auto;
  gap: 28px;
}

.sc-root[data-layout="editorial"] .sc-piece-title {
  font-family: var(--sc-serif);
  font-size: 1.45rem;
}

.sc-root[data-layout="editorial"] .sc-piece-card:nth-child(even) .sc-piece-trigger {
  flex-direction: column-reverse;
}

/* 2. Gallery Grid */
.sc-root[data-layout="gallery-grid"] .sc-works {
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
}

/* 3. Minimal List */
.sc-root[data-layout="minimal-list"] .sc-works {
  gap: 10px;
}

.sc-root[data-layout="minimal-list"] .sc-piece-trigger {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
}

.sc-root[data-layout="minimal-list"] .sc-piece-thumb {
  width: 64px;
  height: 48px;
  aspect-ratio: 4 / 3;
  border-radius: 6px;
  flex-shrink: 0;
}

.sc-root[data-layout="minimal-list"] .sc-piece-preview-box {
  display: none;
}

.sc-root[data-layout="minimal-list"] .sc-piece-body {
  padding: 0;
  flex: 1;
}

/* 4. Cinematic */
.sc-root[data-layout="cinematic"] .sc-works {
  gap: 28px;
}

.sc-root[data-layout="cinematic"] .sc-piece-card.is-featured {
  border-width: 2px;
  border-color: var(--sc-accent);
}

.sc-root[data-layout="cinematic"] .sc-piece-card.is-featured .sc-piece-thumb {
  aspect-ratio: 21 / 9;
}

.sc-root[data-layout="cinematic"] .sc-piece-card.is-featured .sc-piece-title {
  font-family: var(--sc-serif);
  font-size: 1.65rem;
}

/* Piece detail view */
.sc-detail {
  display: grid;
  gap: 20px;
}

.sc-detail-nav {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--sc-hairline);
}

.sc-detail-nav-group {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.sc-detail-header {
  max-width: 68ch;
}

.sc-detail-title {
  margin: 4px 0 8px;
  font-family: var(--sc-serif);
  font-size: clamp(1.5rem, 3.2vw, 2.25rem);
  line-height: 1.2;
}

.sc-detail-stage {
  background: var(--sc-paper-elevated);
  border: 1px solid var(--sc-hairline);
  border-radius: 12px;
  padding: clamp(14px, 2.5vw, 28px);
}

.sc-detail-image-wrap {
  display: grid;
  gap: 12px;
  justify-items: start;
}

.sc-detail-image {
  max-width: 100%;
  max-height: 70vh;
  border-radius: 8px;
  display: block;
  cursor: zoom-in;
}

.sc-typeset-text {
  max-width: 62ch;
  margin: 0 auto;
  font-family: var(--sc-serif);
  font-size: 1.125rem;
  line-height: 1.7;
  white-space: pre-wrap;
}

.sc-markdown-body {
  max-width: 66ch;
  margin: 0 auto;
  line-height: 1.7;
}

.sc-markdown-body pre {
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--sc-paper-sunken);
  overflow-x: auto;
  font-family: var(--sc-mono);
}

.sc-markdown-body blockquote {
  margin: 12px 0;
  padding-left: 14px;
  border-left: 3px solid var(--sc-accent);
  color: var(--sc-ink-muted);
}

/* Audio player */
.sc-audio-player {
  display: grid;
  gap: 10px;
}

.sc-audio-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.sc-audio-seek {
  flex: 1 1 180px;
  min-height: 44px;
  accent-color: var(--sc-accent);
}

.sc-audio-time {
  font-variant-numeric: tabular-nums;
  font-size: 0.9rem;
  color: var(--sc-ink-muted);
}

.sc-audio-status {
  margin: 0;
  font-size: 0.875rem;
  color: var(--sc-ink-muted);
}

/* PDF viewer */
.sc-pdf-viewer {
  display: grid;
  gap: 14px;
}

.sc-pdf-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.sc-pdf-indicator {
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}

.sc-pdf-surface {
  border: 1px solid var(--sc-hairline);
  border-radius: 8px;
  background: var(--sc-paper);
  padding: 16px;
  display: grid;
  gap: 14px;
  justify-items: center;
}

.sc-pdf-page-img {
  max-width: 100%;
  height: auto;
  border-radius: 4px;
}

.sc-pdf-page-text {
  width: 100%;
  max-width: 66ch;
  margin: 0;
  white-space: pre-wrap;
  font-family: var(--sc-serif);
  line-height: 1.6;
}

/* Lightbox */
.sc-lightbox-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(15, 14, 12, 0.92);
  color: #f4f0e8;
  display: grid;
  grid-template-rows: auto 1fr auto;
  padding: 14px;
  gap: 12px;
}

.sc-lightbox-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.sc-lightbox-counter {
  margin-right: auto;
  font-variant-numeric: tabular-nums;
}

.sc-lightbox-stage {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  min-height: 0;
}

.sc-lightbox-img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  transition: transform 140ms ease;
}

.sc-lightbox-caption {
  margin: 0;
  text-align: center;
  font-size: 0.9375rem;
}

@media (max-width: 719px) {
  .sc-hero.has-cover {
    grid-template-columns: 1fr;
  }

  .sc-root[data-layout="minimal-list"] .sc-piece-trigger {
    flex-direction: column;
    align-items: flex-start;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sc-lightbox-img {
    transition: none;
  }
}
`;

const STYLE_ELEMENT_ID = "creative-portfolio-showcase-styles";

/** Ensure showcase styles are mounted once in the active document. */
export function ensureShowcaseStyles(doc: Document = document): void {
  if (doc.getElementById(STYLE_ELEMENT_ID)) return;
  const style = doc.createElement("style");
  style.id = STYLE_ELEMENT_ID;
  style.textContent = SHOWCASE_CSS;
  doc.head.appendChild(style);
}
