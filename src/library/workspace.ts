import { ImportQueue } from "../import/queue";
import { renderImportPanel } from "../import/view";
import { LibraryStore } from "./store";
import { renderLibraryEditor } from "./view";

export interface IntakeLibraryWorkspaceOptions {
  library?: LibraryStore;
  queue?: ImportQueue;
}

/** Connect the intake chooser/drop zone and thumbnail queue directly to the persistent library editor. */
export function mountIntakeLibraryWorkspace(
  root: HTMLElement,
  options: IntakeLibraryWorkspaceOptions = {},
): {
  library: LibraryStore;
  queue: ImportQueue;
  destroy: () => void;
} {
  const library = options.library ?? new LibraryStore();
  const queue =
    options.queue ??
    new ImportQueue({
      hasKnownHash: (sha256) => library.hasAssetHash(sha256),
      onItemReady: (item) => {
        library.ingestImportedItem(item);
      },
    });

  const container = document.createElement("div");
  container.className = "intake-library-workspace";

  const importPanel = renderImportPanel({ queue });
  const libraryEditor = renderLibraryEditor({ library });

  container.append(importPanel.element, libraryEditor.element);
  root.replaceChildren(container);

  return {
    library,
    queue,
    destroy: () => {
      importPanel.destroy();
      libraryEditor.destroy();
      root.replaceChildren();
    },
  };
}
