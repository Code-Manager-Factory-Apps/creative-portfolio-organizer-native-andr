import type { ColorMode, Id, LayoutId } from "../contracts";
import { createAudioPlayer } from "./player";
import type { StudioStore } from "./store";
import type { StudioDestination, StudioPiece, StudioPortfolio, StudioState } from "./types";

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

export function getFilteredPieces(portfolio: StudioPortfolio, collectionId: Id | null): StudioPiece[] {
  const sorted = [...portfolio.pieces].sort((a, b) => a.position - b.position);
  if (!collectionId) return sorted;
  return sorted.filter((piece) => piece.collectionId === collectionId);
}

export function renderWelcomeCard(store: StudioStore, state: StudioState): HTMLElement {
  const card = el("section", "empty-hero");
  card.setAttribute("aria-label", "Welcome to Portfolio Studio");

  card.append(
    el("p", "eyebrow", "Offline-first portfolio studio"),
    el("h1", "", "Make room for your best work."),
    el(
      "p",
      "",
      "Bring poems, visual studies, and audio recordings together into one calm showcase. Everything stays on this device.",
    ),
  );

  const actions = el("div", "hero-actions");

  const addBtn = el("button", "btn btn-primary", "Add work");
  addBtn.type = "button";
  addBtn.dataset.action = "go-import";
  addBtn.addEventListener("click", () => store.navigateTo("import"));

  const emptyBtn = el("button", "btn btn-secondary", "Start empty");
  emptyBtn.type = "button";
  emptyBtn.dataset.action = "start-empty";
  emptyBtn.addEventListener("click", () => store.startEmpty());

  actions.append(addBtn, emptyBtn);

  if (!state.demoRemoved) {
    const sampleBtn = el("button", "btn btn-secondary", "Explore sample");
    sampleBtn.type = "button";
    sampleBtn.dataset.action = "explore-sample";
    sampleBtn.addEventListener("click", () => store.exploreSample());
    actions.append(sampleBtn);
  }

  card.append(
    actions,
    el(
      "p",
      "subtle-note",
      "The sample portfolio is kept separate from your own work and can be removed at any time.",
    ),
  );
  return card;
}

export function renderDemoBanner(store: StudioStore): HTMLElement {
  const banner = el("div", "demo-banner");
  banner.setAttribute("role", "region");
  banner.setAttribute("aria-label", "Sample portfolio notice");

  const text = el(
    "p",
    "",
    "Sample portfolio · Clearly labeled demo with original art, verse, and audio. Never included in real exports.",
  );

  const actions = el("div", "demo-banner-actions");

  const switchBtn = el("button", "btn btn-secondary", "Switch to my work");
  switchBtn.type = "button";
  switchBtn.dataset.action = "switch-real";
  switchBtn.addEventListener("click", () => store.switchPortfolio("real"));

  const removeBtn = el("button", "btn btn-danger", "Remove sample");
  removeBtn.type = "button";
  removeBtn.dataset.action = "remove-demo";
  removeBtn.addEventListener("click", () => store.removeDemo());

  actions.append(switchBtn, removeBtn);
  banner.append(text, actions);
  return banner;
}

export function renderRailContent(store: StudioStore, state: StudioState, portfolio: StudioPortfolio): HTMLElement {
  const container = el("div", "rail-content");

  const portfolioLabel = el("h2", "section-label", "Portfolio");
  const switcherList = el("ul", "rail-list");

  const realLi = el("li");
  const realBtn = el("button", "rail-item", "My Portfolio");
  realBtn.type = "button";
  realBtn.setAttribute("aria-current", String(state.activePortfolioKind === "real"));
  realBtn.append(el("span", "rail-count", String(state.realPortfolio.pieces.length)));
  realBtn.addEventListener("click", () => store.switchPortfolio("real"));
  realLi.append(realBtn);
  switcherList.append(realLi);

  if (!state.demoRemoved) {
    const demoLi = el("li");
    const demoBtn = el("button", "rail-item", "Sample (Demo)");
    demoBtn.type = "button";
    demoBtn.setAttribute("aria-current", String(state.activePortfolioKind === "demo"));
    demoBtn.addEventListener("click", () => store.switchPortfolio("demo"));
    demoLi.append(demoBtn);
    switcherList.append(demoLi);
  }

  const colLabel = el("h2", "section-label", "Collections");
  colLabel.style.marginTop = "16px";
  const colList = el("ul", "rail-list");

  const allLi = el("li");
  const allBtn = el("button", "rail-item", "All work");
  allBtn.type = "button";
  allBtn.setAttribute("aria-current", String(state.selectedCollectionId === null));
  allBtn.append(el("span", "rail-count", String(portfolio.pieces.length)));
  allBtn.addEventListener("click", () => store.selectCollection(null));
  allLi.append(allBtn);
  colList.append(allLi);

  for (const col of portfolio.collections) {
    const count = portfolio.pieces.filter((p) => p.collectionId === col.id).length;
    const li = el("li");
    const btn = el("button", "rail-item", col.title);
    btn.type = "button";
    btn.setAttribute("aria-current", String(state.selectedCollectionId === col.id));
    btn.append(el("span", "rail-count", String(count)));
    btn.addEventListener("click", () => store.selectCollection(col.id));
    li.append(btn);
    colList.append(li);
  }

  container.append(portfolioLabel, switcherList, colLabel, colList);
  return container;
}

function renderPieceDetail(store: StudioStore, portfolio: StudioPortfolio, piece: StudioPiece): HTMLElement {
  const detail = el("article", "piece-detail");
  detail.setAttribute("aria-label", piece.title);

  const header = el("div", "piece-detail-header");
  const backBtn = el("button", "btn btn-secondary", "← Back to collection");
  backBtn.type = "button";
  backBtn.dataset.action = "piece-back";
  backBtn.addEventListener("click", () => store.selectPiece(null));

  const editPhoneBtn = el("button", "btn btn-secondary phone-only", "Edit details");
  editPhoneBtn.type = "button";
  editPhoneBtn.addEventListener("click", () => store.setPhoneSheet("inspector"));

  header.append(backBtn, editPhoneBtn);

  const badge = el("span", "piece-kind-badge", piece.kind);
  const title = el("h1", "piece-detail-title", piece.title);
  const desc = el("p", "portfolio-about", piece.description);

  detail.append(header, badge, title, desc);

  const primaryHandle = piece.assetHandles[0];
  const asset = primaryHandle ? portfolio.assets[primaryHandle] : undefined;

  if (piece.kind === "image" && asset?.url) {
    const img = el("img", "piece-artwork");
    img.src = asset.url;
    img.alt = asset.alt ?? piece.title;
    detail.append(img);
  } else if (piece.kind === "text") {
    const poem = el("pre", "poem-body", piece.textContent ?? piece.description);
    detail.append(poem);
  } else if (piece.kind === "audio") {
    detail.append(
      createAudioPlayer({
        title: piece.title,
        src: asset?.url ?? "",
        durationHintSeconds: piece.durationSeconds,
      }),
    );
  }

  return detail;
}

function renderPieceCard(store: StudioStore, portfolio: StudioPortfolio, piece: StudioPiece): HTMLElement {
  const card = el("button", "piece-card");
  card.type = "button";
  card.dataset.pieceId = piece.id;
  card.addEventListener("click", () => store.selectPiece(piece.id));

  const thumb = el("div", "piece-thumb");
  const primaryHandle = piece.assetHandles[0];
  const asset = primaryHandle ? portfolio.assets[primaryHandle] : undefined;

  if (piece.kind === "image" && asset?.url) {
    const img = el("img");
    img.src = asset.url;
    img.alt = asset.alt ?? piece.title;
    thumb.append(img);
  } else if (piece.kind === "text") {
    const excerpt = (piece.textContent ?? piece.description).split("\n").slice(0, 2).join(" / ");
    thumb.append(el("span", "subtle-note", excerpt));
  } else if (piece.kind === "audio") {
    thumb.append(el("span", "subtle-note", "Audio recording · Ready to play"));
  } else {
    thumb.append(el("span", "subtle-note", piece.kind.toUpperCase()));
  }

  card.append(
    thumb,
    el("span", "piece-kind-badge", piece.kind),
    el("h3", "piece-card-title", piece.title),
    el("p", "piece-card-desc", piece.description),
  );
  return card;
}

function renderStudioView(store: StudioStore, state: StudioState, portfolio: StudioPortfolio): HTMLElement {
  const fragment = document.createDocumentFragment();
  const container = el("div");

  if (!state.hasStarted && !portfolio.isDemo && portfolio.pieces.length === 0) {
    container.append(renderWelcomeCard(store, state));
    return container;
  }

  if (portfolio.isDemo) {
    container.append(renderDemoBanner(store));
  }

  const selectedPiece = state.selectedPieceId
    ? portfolio.pieces.find((p) => p.id === state.selectedPieceId) ?? null
    : null;

  if (selectedPiece) {
    container.append(renderPieceDetail(store, portfolio, selectedPiece));
    return container;
  }

  const header = el("header", "portfolio-header");
  header.append(
    el("h1", "portfolio-title", portfolio.title),
    el("p", "portfolio-about", portfolio.about),
  );

  const phoneTools = el("div", "hero-actions phone-only");
  phoneTools.style.marginTop = "12px";
  const colsBtn = el("button", "btn btn-secondary", "Collections");
  colsBtn.type = "button";
  colsBtn.addEventListener("click", () => store.setPhoneSheet("collections"));
  const editBtn = el("button", "btn btn-secondary", "Customize");
  editBtn.type = "button";
  editBtn.addEventListener("click", () => store.setPhoneSheet("inspector"));
  phoneTools.append(colsBtn, editBtn);
  header.append(phoneTools);

  container.append(header);

  const pieces = getFilteredPieces(portfolio, state.selectedCollectionId);
  if (pieces.length === 0) {
    const empty = el("section", "empty-hero");
    empty.append(
      el("p", "eyebrow", "Empty portfolio"),
      el("h2", "portfolio-title", "No works here yet."),
      el("p", "", "Add poems, images, or recordings to start building your showcase."),
    );
    const actions = el("div", "hero-actions");
    const addBtn = el("button", "btn btn-primary", "Add work");
    addBtn.type = "button";
    addBtn.addEventListener("click", () => store.navigateTo("import"));
    actions.append(addBtn);

    if (state.demoRemoved) {
      const restoreBtn = el("button", "btn btn-secondary", "Restore sample");
      restoreBtn.type = "button";
      restoreBtn.addEventListener("click", () => store.exploreSample());
      actions.append(restoreBtn);
    } else {
      const sampleBtn = el("button", "btn btn-secondary", "Explore sample");
      sampleBtn.type = "button";
      sampleBtn.addEventListener("click", () => store.exploreSample());
      actions.append(sampleBtn);
    }

    empty.append(actions);
    container.append(empty);
    return container;
  }

  const grid = el("div", "pieces-grid");
  grid.dataset.layout = portfolio.layout;
  for (const piece of pieces) {
    grid.append(renderPieceCard(store, portfolio, piece));
  }
  container.append(grid);
  fragment.append(container);
  return container;
}

function renderImportView(store: StudioStore): HTMLElement {
  const section = el("section", "empty-hero");
  section.setAttribute("aria-label", "Import work");
  section.append(
    el("p", "eyebrow", "Import"),
    el("h1", "", "Add work to your portfolio"),
    el(
      "p",
      "",
      "File and folder intake connects in the next slice. You can also jot down a real poem or note right now—it saves on this device.",
    ),
  );

  const form = el("form");
  form.style.display = "flex";
  form.style.flexDirection = "column";
  form.style.gap = "12px";

  const titleField = el("div", "field");
  const titleLabel = el("label", "", "Title");
  titleLabel.htmlFor = "quick-piece-title";
  const titleInput = el("input");
  titleInput.id = "quick-piece-title";
  titleInput.type = "text";
  titleInput.placeholder = "e.g. Morning Sketch";
  titleInput.required = true;
  titleField.append(titleLabel, titleInput);

  const bodyField = el("div", "field");
  const bodyLabel = el("label", "", "Poem or note");
  bodyLabel.htmlFor = "quick-piece-body";
  const bodyInput = el("textarea");
  bodyInput.id = "quick-piece-body";
  bodyInput.rows = 4;
  bodyInput.placeholder = "Write a few lines...";
  bodyField.append(bodyLabel, bodyInput);

  const actions = el("div", "hero-actions");
  const saveBtn = el("button", "btn btn-primary", "Save to my portfolio");
  saveBtn.type = "submit";
  const backBtn = el("button", "btn btn-secondary", "Back to Studio");
  backBtn.type = "button";
  backBtn.addEventListener("click", () => store.navigateTo("studio"));
  actions.append(saveBtn, backBtn);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (!title) return;
    const text = bodyInput.value.trim();
    store.addRealPiece({
      title,
      kind: "text",
      description: text ? text.split("\n")[0].slice(0, 90) : "Added in Studio.",
      textContent: text || title,
    });
  });

  form.append(titleField, bodyField, actions);
  section.append(form);
  return section;
}

function renderPreviewView(store: StudioStore, state: StudioState, portfolio: StudioPortfolio): HTMLElement {
  const container = el("div");

  if (!state.presentationMode) {
    const bar = el("div", "demo-banner");
    bar.style.background = "var(--paper-elevated)";
    bar.style.color = "var(--ink)";
    bar.append(el("p", "", `Previewing "${portfolio.title}" in ${portfolio.layout} layout.`));
    const presentBtn = el("button", "btn btn-primary", "Presentation mode");
    presentBtn.type = "button";
    presentBtn.dataset.action = "enter-presentation";
    presentBtn.addEventListener("click", () => store.setPresentationMode(true));
    bar.append(presentBtn);
    container.append(bar);
  }

  const header = el("header", "portfolio-header");
  header.append(
    el("h1", "portfolio-title", portfolio.title),
    el("p", "portfolio-about", portfolio.about),
  );
  container.append(header);

  const visiblePieces = portfolio.pieces.filter((p) => p.visible).sort((a, b) => a.position - b.position);
  if (visiblePieces.length === 0) {
    container.append(el("p", "subtle-note", "No visible works to preview yet."));
  } else {
    const grid = el("div", "pieces-grid");
    grid.dataset.layout = portfolio.layout;
    for (const piece of visiblePieces) {
      grid.append(renderPieceCard(store, portfolio, piece));
    }
    container.append(grid);
  }

  if (state.presentationMode) {
    const exitBtn = el("button", "btn btn-secondary presentation-exit", "Exit presentation");
    exitBtn.type = "button";
    exitBtn.dataset.action = "exit-presentation";
    exitBtn.addEventListener("click", () => store.setPresentationMode(false));
    container.append(exitBtn);
  }

  return container;
}

function renderShareView(store: StudioStore, portfolio: StudioPortfolio): HTMLElement {
  const section = el("section", "empty-hero");
  section.setAttribute("aria-label", "Share and export");
  section.append(
    el("p", "eyebrow", "Share & Export"),
    el("h1", "", "Take your portfolio anywhere"),
  );

  if (portfolio.isDemo) {
    section.append(
      el(
        "p",
        "",
        "You are currently viewing the sample portfolio. Sample content is excluded from real exports and group sync by default.",
      ),
    );
    const switchBtn = el("button", "btn btn-primary", "Switch to my portfolio");
    switchBtn.type = "button";
    switchBtn.addEventListener("click", () => store.switchPortfolio("real"));
    section.append(switchBtn);
    return section;
  }

  section.append(
    el(
      "p",
      "",
      `Ready to package "${portfolio.title}" (${portfolio.pieces.length} ${portfolio.pieces.length === 1 ? "work" : "works"}) as a self-contained offline file.`,
    ),
  );
  const actions = el("div", "hero-actions");
  const backBtn = el("button", "btn btn-secondary", "Back to Studio");
  backBtn.type = "button";
  backBtn.addEventListener("click", () => store.navigateTo("studio"));
  actions.append(backBtn);
  section.append(actions);
  return section;
}

export function renderCanvasContent(store: StudioStore, state: StudioState, portfolio: StudioPortfolio): HTMLElement {
  const map: Record<StudioDestination, () => HTMLElement> = {
    studio: () => renderStudioView(store, state, portfolio),
    import: () => renderImportView(store),
    preview: () => renderPreviewView(store, state, portfolio),
    share: () => renderShareView(store, portfolio),
  };
  return map[state.destination]();
}

export function renderInspectorContent(store: StudioStore, state: StudioState, portfolio: StudioPortfolio): HTMLElement {
  const container = el("div");
  container.style.display = "flex";
  container.style.flexDirection = "column";
  container.style.gap = "16px";

  const selectedPiece = state.selectedPieceId
    ? portfolio.pieces.find((p) => p.id === state.selectedPieceId) ?? null
    : null;

  if (selectedPiece) {
    container.append(el("h2", "section-label", "Selected piece"));

    const titleField = el("div", "field");
    const titleLabel = el("label", "", "Title");
    titleLabel.htmlFor = "inspector-piece-title";
    const titleInput = el("input");
    titleInput.id = "inspector-piece-title";
    titleInput.value = selectedPiece.title;
    titleInput.addEventListener("change", () =>
      store.updatePiece(selectedPiece.id, { title: titleInput.value }),
    );
    titleField.append(titleLabel, titleInput);

    const descField = el("div", "field");
    const descLabel = el("label", "", "Description");
    descLabel.htmlFor = "inspector-piece-desc";
    const descInput = el("textarea");
    descInput.id = "inspector-piece-desc";
    descInput.rows = 3;
    descInput.value = selectedPiece.description;
    descInput.addEventListener("change", () =>
      store.updatePiece(selectedPiece.id, { description: descInput.value }),
    );
    descField.append(descLabel, descInput);

    const reorder = el("div", "reorder-row");
    const upBtn = el("button", "btn btn-secondary", "Move up");
    upBtn.type = "button";
    upBtn.addEventListener("click", () => store.movePiece(selectedPiece.id, "up"));
    const downBtn = el("button", "btn btn-secondary", "Move down");
    downBtn.type = "button";
    downBtn.addEventListener("click", () => store.movePiece(selectedPiece.id, "down"));
    reorder.append(upBtn, downBtn);

    container.append(titleField, descField, reorder);
    return container;
  }

  container.append(el("h2", "section-label", "Portfolio settings"));

  const titleField = el("div", "field");
  const titleLabel = el("label", "", "Portfolio title");
  titleLabel.htmlFor = "inspector-portfolio-title";
  const titleInput = el("input");
  titleInput.id = "inspector-portfolio-title";
  titleInput.value = portfolio.title;
  titleInput.addEventListener("change", () =>
    store.updatePortfolioMeta({ title: titleInput.value }),
  );
  titleField.append(titleLabel, titleInput);

  const layoutField = el("div", "field");
  const layoutLabel = el("label", "", "Layout");
  layoutLabel.htmlFor = "inspector-layout";
  const layoutSelect = el("select");
  layoutSelect.id = "inspector-layout";
  const layouts: { value: LayoutId; label: string }[] = [
    { value: "editorial", label: "Editorial" },
    { value: "gallery-grid", label: "Gallery grid" },
    { value: "minimal-list", label: "Minimal list" },
    { value: "cinematic", label: "Cinematic" },
  ];
  for (const opt of layouts) {
    const o = el("option", "", opt.label);
    o.value = opt.value;
    o.selected = portfolio.layout === opt.value;
    layoutSelect.append(o);
  }
  layoutSelect.addEventListener("change", () =>
    store.updatePortfolioMeta({ layout: layoutSelect.value as LayoutId }),
  );
  layoutField.append(layoutLabel, layoutSelect);

  const modeField = el("div", "field");
  const modeLabel = el("label", "", "Appearance");
  modeLabel.htmlFor = "inspector-color-mode";
  const modeSelect = el("select");
  modeSelect.id = "inspector-color-mode";
  const modes: { value: ColorMode; label: string }[] = [
    { value: "light", label: "Light paper" },
    { value: "dark", label: "Dark ink" },
    { value: "system", label: "Match system" },
  ];
  for (const opt of modes) {
    const o = el("option", "", opt.label);
    o.value = opt.value;
    o.selected = portfolio.colorMode === opt.value;
    modeSelect.append(o);
  }
  modeSelect.addEventListener("change", () =>
    store.updatePortfolioMeta({ colorMode: modeSelect.value as ColorMode }),
  );
  modeField.append(modeLabel, modeSelect);

  container.append(titleField, layoutField, modeField);
  return container;
}
