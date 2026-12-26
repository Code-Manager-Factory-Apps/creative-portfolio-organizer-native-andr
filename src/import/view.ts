import type { ImportQueue } from "./queue";
import type { IntakeQueueItem } from "./types";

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

export interface ImportPanelOptions {
  queue: ImportQueue;
  onDone?: () => void;
}

/** Render the file/folder chooser, drop zone, and live thumbnail queue with retry and cancel. */
export function renderImportPanel(options: ImportPanelOptions): {
  element: HTMLElement;
  destroy: () => void;
} {
  const { queue, onDone } = options;
  const root = el("section", "import-panel");
  root.setAttribute("aria-label", "Import media and documents");

  // Drop zone & pickers
  const dropZone = el("div", "import-dropzone");
  dropZone.setAttribute("role", "region");
  dropZone.setAttribute("aria-label", "Drop files or choose from device");
  dropZone.tabIndex = 0;

  dropZone.append(
    el("p", "eyebrow", "Intake"),
    el("h2", "import-heading", "Drop poems, artwork, or recordings here"),
    el(
      "p",
      "subtle-note",
      "Files are inspected, hashed, and organized offline on this device. Duplicates are skipped automatically.",
    ),
  );

  const fileInput = el("input");
  fileInput.type = "file";
  fileInput.multiple = true;
  fileInput.accept = "image/*,audio/*,.txt,.md,.markdown,.poem,.pdf";
  fileInput.hidden = true;
  fileInput.dataset.testid = "file-chooser-input";

  const folderInput = el("input");
  folderInput.type = "file";
  folderInput.multiple = true;
  folderInput.setAttribute("webkitdirectory", "");
  folderInput.hidden = true;
  folderInput.dataset.testid = "folder-chooser-input";

  fileInput.addEventListener("change", () => {
    if (fileInput.files && fileInput.files.length > 0) {
      queue.enqueueFiles(fileInput.files);
      fileInput.value = "";
    }
  });

  folderInput.addEventListener("change", () => {
    if (folderInput.files && folderInput.files.length > 0) {
      queue.enqueueFiles(folderInput.files);
      folderInput.value = "";
    }
  });

  const actions = el("div", "hero-actions");
  const chooseFilesBtn = el("button", "btn btn-primary", "Choose files");
  chooseFilesBtn.type = "button";
  chooseFilesBtn.dataset.action = "choose-files";
  chooseFilesBtn.addEventListener("click", () => fileInput.click());

  const chooseFolderBtn = el("button", "btn btn-secondary", "Choose folder");
  chooseFolderBtn.type = "button";
  chooseFolderBtn.dataset.action = "choose-folder";
  chooseFolderBtn.addEventListener("click", () => folderInput.click());

  actions.append(chooseFilesBtn, chooseFolderBtn);
  dropZone.append(fileInput, folderInput, actions);

  dropZone.addEventListener("dragenter", (event) => {
    event.preventDefault();
    dropZone.dataset.dragActive = "true";
  });
  dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropZone.dataset.dragActive = "true";
  });
  dropZone.addEventListener("dragleave", () => {
    delete dropZone.dataset.dragActive;
  });
  dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    delete dropZone.dataset.dragActive;
    const files = event.dataTransfer?.files;
    if (files && files.length > 0) {
      queue.enqueueFiles(files);
    }
  });

  // Queue header & list
  const queueHeader = el("div", "import-queue-header");
  const queueTitle = el("h3", "section-label", "Import queue");
  const queueControls = el("div", "hero-actions");

  const cancelAllBtn = el("button", "btn btn-secondary", "Cancel active");
  cancelAllBtn.type = "button";
  cancelAllBtn.dataset.action = "cancel-all";
  cancelAllBtn.addEventListener("click", () => queue.cancelAll());

  const clearBtn = el("button", "btn btn-secondary", "Clear finished");
  clearBtn.type = "button";
  clearBtn.dataset.action = "clear-finished";
  clearBtn.addEventListener("click", () => queue.clearCompleted());

  queueControls.append(cancelAllBtn, clearBtn);
  if (onDone) {
    const doneBtn = el("button", "btn btn-primary", "View library");
    doneBtn.type = "button";
    doneBtn.dataset.action = "view-library";
    doneBtn.addEventListener("click", onDone);
    queueControls.append(doneBtn);
  }
  queueHeader.append(queueTitle, queueControls);

  const queueList = el("ul", "import-queue-list");
  queueList.setAttribute("aria-live", "polite");

  const renderQueue = (items: IntakeQueueItem[]) => {
    const activeCount = items.filter((i) => i.status === "queued" || i.status === "processing").length;
    cancelAllBtn.hidden = activeCount === 0;
    clearBtn.hidden = items.length === 0;

    if (items.length === 0) {
      const empty = el("li", "subtle-note", "No files in the queue yet.");
      queueList.replaceChildren(empty);
      return;
    }

    const nodes = items.map((item) => {
      const li = el("li", "import-queue-item");
      li.dataset.queueItemId = item.id;
      li.dataset.status = item.status;

      const thumb = el("div", "import-thumb");
      if (item.thumbnailUrl && item.suggestion?.kind !== "audio") {
        const img = el("img");
        img.src = item.thumbnailUrl;
        img.alt = item.thumbnailAlt ?? item.source.name;
        thumb.append(img);
      } else {
        thumb.append(el("span", "piece-kind-badge", item.suggestion?.kind ?? "file"));
      }

      const meta = el("div", "import-item-meta");
      meta.append(el("strong", "import-item-name", item.source.name));

      const statusText =
        item.status === "done" && item.suggestion
          ? `Filed in ${item.suggestion.collectionName} · ${item.suggestion.description}`
          : item.error
            ? `${item.status}: ${item.error}`
            : `${item.status} (${item.progress}%)`;

      meta.append(el("p", "subtle-note", statusText));

      const itemActions = el("div", "import-item-actions");
      if (item.status === "queued" || item.status === "processing") {
        const cancelBtn = el("button", "btn btn-secondary", "Cancel");
        cancelBtn.type = "button";
        cancelBtn.dataset.action = "cancel-item";
        cancelBtn.setAttribute("aria-label", `Cancel ${item.source.name}`);
        cancelBtn.addEventListener("click", () => queue.cancel(item.id));
        itemActions.append(cancelBtn);
      } else if (item.status === "failed" || item.status === "cancelled") {
        const retryBtn = el("button", "btn btn-primary", "Retry");
        retryBtn.type = "button";
        retryBtn.dataset.action = "retry-item";
        retryBtn.setAttribute("aria-label", `Retry ${item.source.name}`);
        retryBtn.addEventListener("click", () => queue.retry(item.id));
        itemActions.append(retryBtn);
      }

      li.append(thumb, meta, itemActions);
      return li;
    });

    queueList.replaceChildren(...nodes);
  };

  const unsubscribe = queue.subscribe(renderQueue);
  renderQueue(queue.getItems());

  root.append(dropZone, queueHeader, queueList);

  return {
    element: root,
    destroy: unsubscribe,
  };
}
