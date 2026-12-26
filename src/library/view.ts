import type { Id, MediaKind } from "../contracts";
import type { LibraryStore } from "./store";
import type { LibraryCollection, LibraryPiece, LibraryState } from "./types";

const MEDIA_KINDS: { value: MediaKind; label: string }[] = [
  { value: "image", label: "Image" },
  { value: "text", label: "Poem / Text" },
  { value: "audio", label: "Audio" },
  { value: "pdf", label: "PDF" },
  { value: "other", label: "Other" },
];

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

export interface LibraryEditorOptions {
  library: LibraryStore;
  selectedCollectionId?: Id | null;
  onSelectCollection?: (collectionId: Id | null) => void;
}

/** Render interactive collection management (create, rename, merge) and piece editing. */
export function renderLibraryEditor(options: LibraryEditorOptions): {
  element: HTMLElement;
  destroy: () => void;
} {
  const { library, onSelectCollection } = options;
  let selectedCollectionId: Id | null = options.selectedCollectionId ?? null;

  const root = el("section", "library-editor");
  root.setAttribute("aria-label", "Library and collection editor");

  const render = (state: LibraryState) => {
    const collections = [...state.collections].sort((a, b) => a.position - b.position);
    if (selectedCollectionId && !collections.some((c) => c.id === selectedCollectionId)) {
      selectedCollectionId = null;
    }

    const header = el("div", "library-header");
    header.append(
      el("h2", "portfolio-title", "Collections & Works"),
      el(
        "p",
        "subtle-note",
        "Review automatic sorting, rename or merge collections, override categories, edit captions, and reorder pieces.",
      ),
    );

    // Collection creation form
    const createForm = el("form", "collection-create-form");
    createForm.setAttribute("aria-label", "Create collection");
    const createInput = el("input");
    createInput.type = "text";
    createInput.placeholder = "New collection name";
    createInput.setAttribute("aria-label", "New collection name");
    createInput.dataset.testid = "create-collection-input";
    const createBtn = el("button", "btn btn-secondary", "Create collection");
    createBtn.type = "submit";
    createBtn.dataset.action = "create-collection";
    createForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const title = createInput.value.trim();
      if (!title) return;
      const created = library.createCollection(title);
      createInput.value = "";
      selectedCollectionId = created.id;
      onSelectCollection?.(created.id);
    });
    createForm.append(createInput, createBtn);

    // Collection list with filter, rename, and merge
    const colList = el("ul", "library-collections-list");
    colList.setAttribute("aria-label", "Collections");

    const allLi = el("li", "library-collection-row");
    const allBtn = el("button", "rail-item", `All work (${state.pieces.length})`);
    allBtn.type = "button";
    allBtn.dataset.collectionFilter = "all";
    allBtn.setAttribute("aria-current", String(selectedCollectionId === null));
    allBtn.addEventListener("click", () => {
      selectedCollectionId = null;
      onSelectCollection?.(null);
      render(library.getState());
    });
    allLi.append(allBtn);
    colList.append(allLi);

    for (const col of collections) {
      colList.append(
        renderCollectionRow({
          col,
          collections,
          state,
          selectedCollectionId,
          library,
          onSelect: (id) => {
            selectedCollectionId = id;
            onSelectCollection?.(id);
            render(library.getState());
          },
        }),
      );
    }

    // Pieces list
    const piecesHeader = el("h3", "section-label", "Works");
    const piecesList = el("ul", "library-pieces-list");
    piecesList.setAttribute("aria-label", "Works in library");

    const visiblePieces = library.getOrderedPieces(selectedCollectionId);
    if (visiblePieces.length === 0) {
      piecesList.append(el("li", "subtle-note", "No works in this view yet."));
    } else {
      for (const piece of visiblePieces) {
        piecesList.append(renderPieceRow(piece, collections, state, library));
      }
    }

    root.replaceChildren(header, createForm, colList, piecesHeader, piecesList);
  };

  const unsubscribe = library.subscribe(render);
  render(library.getState());

  return {
    element: root,
    destroy: unsubscribe,
  };
}

function renderCollectionRow(ctx: {
  col: LibraryCollection;
  collections: LibraryCollection[];
  state: LibraryState;
  selectedCollectionId: Id | null;
  library: LibraryStore;
  onSelect: (id: Id) => void;
}): HTMLElement {
  const { col, collections, state, selectedCollectionId, library, onSelect } = ctx;
  const count = state.pieces.filter((p) => p.collectionId === col.id).length;

  const li = el("li", "library-collection-row");
  li.dataset.collectionId = col.id;

  const selectBtn = el("button", "rail-item", `${col.title} (${count})`);
  selectBtn.type = "button";
  selectBtn.dataset.action = "select-collection";
  selectBtn.setAttribute("aria-current", String(selectedCollectionId === col.id));
  selectBtn.addEventListener("click", () => onSelect(col.id));

  const renameInput = el("input");
  renameInput.type = "text";
  renameInput.value = col.title;
  renameInput.setAttribute("aria-label", `Rename ${col.title}`);
  renameInput.dataset.testid = `rename-collection-${col.id}`;
  renameInput.addEventListener("change", () => {
    library.renameCollection(col.id, renameInput.value);
  });

  li.append(selectBtn, renameInput);

  const otherCollections = collections.filter((c) => c.id !== col.id);
  if (otherCollections.length > 0) {
    const mergeSelect = el("select");
    mergeSelect.setAttribute("aria-label", `Merge ${col.title} into`);
    mergeSelect.dataset.testid = `merge-target-${col.id}`;
    for (const target of otherCollections) {
      const opt = el("option", "", target.title);
      opt.value = target.id;
      mergeSelect.append(opt);
    }

    const mergeBtn = el("button", "btn btn-secondary", "Merge");
    mergeBtn.type = "button";
    mergeBtn.dataset.action = "merge-collection";
    mergeBtn.setAttribute("aria-label", `Merge ${col.title}`);
    mergeBtn.addEventListener("click", () => {
      const targetId = mergeSelect.value as Id;
      if (targetId) {
        library.mergeCollections(col.id, targetId);
      }
    });

    li.append(mergeSelect, mergeBtn);
  }

  return li;
}

function renderPieceRow(
  piece: LibraryPiece,
  collections: LibraryCollection[],
  state: LibraryState,
  library: LibraryStore,
): HTMLElement {
  const li = el("li", "library-piece-row");
  li.dataset.pieceId = piece.id;

  const primaryHandle = piece.assetHandles[0];
  const asset = primaryHandle ? state.assets[primaryHandle] : undefined;

  const preview = el("div", "library-piece-preview");
  if (piece.kind === "image" && asset?.url) {
    const img = el("img");
    img.src = asset.url;
    img.alt = asset.alt ?? piece.title;
    preview.append(img);
  } else {
    preview.append(el("span", "piece-kind-badge", piece.kind));
  }

  const titleInput = el("input");
  titleInput.type = "text";
  titleInput.value = piece.title;
  titleInput.setAttribute("aria-label", `Title for ${piece.title}`);
  titleInput.dataset.testid = `piece-title-${piece.id}`;
  titleInput.addEventListener("change", () => {
    library.updatePieceTitle(piece.id, titleInput.value);
  });

  const descInput = el("textarea");
  descInput.rows = 2;
  descInput.value = piece.description;
  descInput.setAttribute("aria-label", `Caption for ${piece.title}`);
  descInput.dataset.testid = `piece-caption-${piece.id}`;
  descInput.addEventListener("change", () => {
    library.updatePieceDescription(piece.id, descInput.value);
  });

  const kindSelect = el("select");
  kindSelect.setAttribute("aria-label", `Category for ${piece.title}`);
  kindSelect.dataset.testid = `piece-kind-${piece.id}`;
  for (const opt of MEDIA_KINDS) {
    const o = el("option", "", opt.label);
    o.value = opt.value;
    o.selected = piece.kind === opt.value;
    kindSelect.append(o);
  }
  kindSelect.addEventListener("change", () => {
    library.overridePieceCategory(piece.id, kindSelect.value as MediaKind);
  });

  const colSelect = el("select");
  colSelect.setAttribute("aria-label", `Collection for ${piece.title}`);
  colSelect.dataset.testid = `piece-collection-${piece.id}`;
  for (const col of collections) {
    const o = el("option", "", col.title);
    o.value = col.id;
    o.selected = piece.collectionId === col.id;
    colSelect.append(o);
  }
  colSelect.addEventListener("change", () => {
    library.movePieceToCollection(piece.id, colSelect.value as Id);
  });

  const orderActions = el("div", "reorder-row");
  const upBtn = el("button", "btn btn-secondary", "Move up");
  upBtn.type = "button";
  upBtn.dataset.action = "move-up";
  upBtn.setAttribute("aria-label", `Move ${piece.title} up`);
  upBtn.addEventListener("click", () => library.reorderPiece(piece.id, "up"));

  const downBtn = el("button", "btn btn-secondary", "Move down");
  downBtn.type = "button";
  downBtn.dataset.action = "move-down";
  downBtn.setAttribute("aria-label", `Move ${piece.title} down`);
  downBtn.addEventListener("click", () => library.reorderPiece(piece.id, "down"));

  orderActions.append(upBtn, downBtn);

  li.append(preview, titleInput, descInput, kindSelect, colSelect, orderActions);
  return li;
}
