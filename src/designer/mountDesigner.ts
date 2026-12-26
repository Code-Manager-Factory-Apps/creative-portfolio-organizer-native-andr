import type { AssetHandle, ColorMode, LayoutId } from "../contracts";
import { LAYOUT_LABELS } from "./layoutSuggestion";
import { renderSnapshotPreview } from "./preview";
import type { DesignerStore } from "./store";

export const ACCENT_PRESETS = [
  { label: "Terracotta", value: "#a84f38" },
  { label: "Cobalt", value: "#2c5282" },
  { label: "Forest", value: "#2f6b4f" },
  { label: "Plum", value: "#6b3b6b" },
  { label: "Slate", value: "#4a5568" },
] as const;

const LAYOUTS: { id: LayoutId; label: string }[] = [
  { id: "editorial", label: LAYOUT_LABELS.editorial },
  { id: "gallery-grid", label: LAYOUT_LABELS["gallery-grid"] },
  { id: "minimal-list", label: LAYOUT_LABELS["minimal-list"] },
  { id: "cinematic", label: LAYOUT_LABELS.cinematic },
];

const COLOR_MODES: { id: ColorMode; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

export interface MountDesignerOptions {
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

/**
 * Mounts the live preview customizer and snapshot preview into `root`.
 * All setting changes update the mounted preview immediately without reload.
 */
export function mountDesigner(
  root: HTMLElement,
  store: DesignerStore,
  options: MountDesignerOptions = {},
): () => void {
  const shell = el("div", "designer-shell");
  const controlsPane = el("aside", "designer-controls");
  controlsPane.setAttribute("aria-label", "Portfolio customizer");

  const previewHost = el("main", "designer-preview-host");
  previewHost.setAttribute("aria-label", "Live portfolio preview");

  shell.append(controlsPane, previewHost);
  root.replaceChildren(shell);

  // Build persistent input elements for title & about so typing never loses focus
  const titleField = el("div", "designer-field");
  const titleLabel = el("label", "", "Portfolio title");
  titleLabel.htmlFor = "designer-title-input";
  const titleInput = el("input");
  titleInput.id = "designer-title-input";
  titleInput.type = "text";
  titleInput.dataset.control = "title";
  titleInput.addEventListener("input", () => store.setTitle(titleInput.value));
  titleField.append(titleLabel, titleInput);

  const aboutField = el("div", "designer-field");
  const aboutLabel = el("label", "", "About");
  aboutLabel.htmlFor = "designer-about-input";
  const aboutInput = el("textarea");
  aboutInput.id = "designer-about-input";
  aboutInput.rows = 3;
  aboutInput.dataset.control = "about";
  aboutInput.addEventListener("input", () => store.setAbout(aboutInput.value));
  aboutField.append(aboutLabel, aboutInput);

  // Dynamic sections inside controlsPane
  const suggestionCard = el("section", "designer-suggestion-card");
  const layoutGroup = el("section", "designer-control-group");
  const modeGroup = el("section", "designer-control-group");
  const accentGroup = el("section", "designer-control-group");
  const coverGroup = el("section", "designer-control-group");
  const worksGroup = el("section", "designer-control-group");

  controlsPane.append(
    suggestionCard,
    layoutGroup,
    modeGroup,
    accentGroup,
    titleField,
    aboutField,
    coverGroup,
    worksGroup,
  );

  const resolveAssetUrl =
    options.resolveAssetUrl ??
    ((handle: AssetHandle) => store.getState().portfolio.assets[handle]?.url);

  const renderControls = () => {
    const state = store.getState();
    const { portfolio, suggestion, layoutSource } = state;

    if (document.activeElement !== titleInput && titleInput.value !== portfolio.title) {
      titleInput.value = portfolio.title;
    }
    if (document.activeElement !== aboutInput && aboutInput.value !== portfolio.about) {
      aboutInput.value = portfolio.about;
    }

    // 1. Suggestion card
    suggestionCard.replaceChildren();
    const sugLabel = el("span", "designer-eyebrow", "Suggested layout");
    const sugValue = el("strong", "designer-suggestion-title", LAYOUT_LABELS[suggestion.layout]);
    sugValue.dataset.testid = "suggested-layout";
    const sugReason = el("p", "designer-suggestion-reason", suggestion.reason);
    sugReason.dataset.testid = "suggested-reason";
    suggestionCard.append(sugLabel, sugValue, sugReason);

    if (layoutSource === "manual") {
      const manualBadge = el(
        "span",
        "designer-manual-badge",
        `Manual choice active (${LAYOUT_LABELS[portfolio.layout]})`,
      );
      manualBadge.dataset.testid = "manual-layout-badge";
      suggestionCard.append(manualBadge);

      if (portfolio.layout !== suggestion.layout) {
        const useSugBtn = el("button", "btn btn-secondary", "Use suggested layout");
        useSugBtn.type = "button";
        useSugBtn.dataset.action = "use-suggested-layout";
        useSugBtn.addEventListener("click", () => store.useSuggestedLayout());
        suggestionCard.append(useSugBtn);
      }
    }

    // 2. Layout buttons
    layoutGroup.replaceChildren(el("h2", "designer-group-label", "Layout"));
    const layoutRow = el("div", "designer-button-row");
    for (const item of LAYOUTS) {
      const btn = el("button", "designer-pill", item.label);
      btn.type = "button";
      btn.dataset.layoutOption = item.id;
      btn.setAttribute("aria-pressed", String(portfolio.layout === item.id));
      btn.addEventListener("click", () => store.setLayout(item.id));
      layoutRow.append(btn);
    }
    layoutGroup.append(layoutRow);

    // 3. Color mode buttons
    modeGroup.replaceChildren(el("h2", "designer-group-label", "Appearance"));
    const modeRow = el("div", "designer-button-row");
    for (const mode of COLOR_MODES) {
      const btn = el("button", "designer-pill", mode.label);
      btn.type = "button";
      btn.dataset.colorModeOption = mode.id;
      btn.setAttribute("aria-pressed", String(portfolio.colorMode === mode.id));
      btn.addEventListener("click", () => store.setColorMode(mode.id));
      modeRow.append(btn);
    }
    modeGroup.append(modeRow);

    // 4. Accent swatches + color picker
    accentGroup.replaceChildren(el("h2", "designer-group-label", "Accent color"));
    const accentRow = el("div", "designer-accent-row");
    for (const preset of ACCENT_PRESETS) {
      const swatch = el("button", "designer-swatch");
      swatch.type = "button";
      swatch.title = preset.label;
      swatch.setAttribute("aria-label", `Accent ${preset.label}`);
      swatch.dataset.accentPreset = preset.value;
      swatch.setAttribute("aria-pressed", String(portfolio.accent === preset.value));
      swatch.style.backgroundColor = preset.value;
      swatch.addEventListener("click", () => store.setAccent(preset.value));
      accentRow.append(swatch);
    }
    const accentPicker = el("input");
    accentPicker.type = "color";
    accentPicker.value = portfolio.accent;
    accentPicker.dataset.control = "accent";
    accentPicker.setAttribute("aria-label", "Custom accent color");
    accentPicker.addEventListener("input", () => store.setAccent(accentPicker.value));
    accentRow.append(accentPicker);
    accentGroup.append(accentRow);

    // 5. Cover controls
    coverGroup.replaceChildren(el("h2", "designer-group-label", "Cover image"));
    const coverSelect = el("select");
    coverSelect.dataset.control = "cover";
    coverSelect.setAttribute("aria-label", "Cover image");

    const noneOption = el("option", "", "None (composed fallback)");
    noneOption.value = "";
    noneOption.selected = !portfolio.coverAsset;
    coverSelect.append(noneOption);

    const imagePieces = portfolio.pieces.filter((p) => p.kind === "image" && p.assetHandles[0]);
    for (const piece of imagePieces) {
      const handle = piece.assetHandles[0];
      const opt = el("option", "", piece.title);
      opt.value = handle;
      opt.selected = portfolio.coverAsset === handle;
      coverSelect.append(opt);
    }
    coverSelect.addEventListener("change", () => {
      store.setCover(coverSelect.value ? (coverSelect.value as AssetHandle) : undefined);
    });
    coverGroup.append(coverSelect);

    if (portfolio.coverAsset) {
      const removeCoverBtn = el("button", "btn btn-secondary", "Remove cover");
      removeCoverBtn.type = "button";
      removeCoverBtn.dataset.action = "remove-cover";
      removeCoverBtn.addEventListener("click", () => store.removeCover());
      coverGroup.append(removeCoverBtn);
    }

    // 6. Works selection & ordering
    worksGroup.replaceChildren(el("h2", "designer-group-label", "Works & ordering"));
    const worksList = el("ul", "designer-works-list");
    const sortedPieces = [...portfolio.pieces].sort((a, b) => a.position - b.position);

    sortedPieces.forEach((piece, index) => {
      const li = el("li", "designer-work-item");
      li.dataset.pieceId = piece.id;

      const checkbox = el("input");
      checkbox.type = "checkbox";
      checkbox.checked = piece.visible;
      checkbox.dataset.action = "toggle-piece";
      checkbox.setAttribute("aria-label", `Include ${piece.title}`);
      checkbox.addEventListener("change", () =>
        store.setPieceSelected(piece.id, checkbox.checked),
      );

      const label = el("span", "designer-work-title", piece.title);

      const upBtn = el("button", "btn btn-secondary", "Up");
      upBtn.type = "button";
      upBtn.dataset.action = "move-up";
      upBtn.disabled = index === 0;
      upBtn.setAttribute("aria-label", `Move ${piece.title} up`);
      upBtn.addEventListener("click", () => store.movePiece(piece.id, "up"));

      const downBtn = el("button", "btn btn-secondary", "Down");
      downBtn.type = "button";
      downBtn.dataset.action = "move-down";
      downBtn.disabled = index === sortedPieces.length - 1;
      downBtn.setAttribute("aria-label", `Move ${piece.title} down`);
      downBtn.addEventListener("click", () => store.movePiece(piece.id, "down"));

      li.append(checkbox, label, upBtn, downBtn);
      worksList.append(li);
    });

    worksGroup.append(worksList);
  };

  const renderPreview = () => {
    const snapshot = store.projectSnapshot();
    const previewEl = renderSnapshotPreview(snapshot, { resolveAssetUrl });
    previewHost.replaceChildren(previewEl);
  };

  const renderAll = () => {
    renderControls();
    renderPreview();
  };

  renderAll();
  const unsubscribe = store.subscribe(renderAll);

  return () => {
    unsubscribe();
    root.replaceChildren();
  };
}
