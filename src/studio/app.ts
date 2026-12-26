import { StudioStore } from "./store";
import type { StudioDestination } from "./types";
import { renderCanvasContent, renderInspectorContent, renderRailContent } from "./views";

const DESTINATIONS: { id: StudioDestination; label: string }[] = [
  { id: "studio", label: "Studio" },
  { id: "import", label: "Import" },
  { id: "preview", label: "Preview" },
  { id: "share", label: "Share" },
];

export function mountStudio(root: HTMLElement, store: StudioStore = new StudioStore()): () => void {
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    const current = store.getState();
    if (current.phoneSheet !== "closed") {
      store.setPhoneSheet("closed");
    } else if (current.presentationMode) {
      store.setPresentationMode(false);
    }
  };

  window.addEventListener("keydown", handleKeyDown);

  const render = () => {
    const state = store.getState();
    const portfolio = store.getActivePortfolio();

    const shell = document.createElement("div");
    shell.className = "studio-shell";
    shell.dataset.colorMode = portfolio.colorMode;
    shell.dataset.presentation = String(state.presentationMode);
    shell.style.setProperty("--rail-width", `${state.railWidth}px`);
    shell.style.setProperty("--inspector-width", `${state.inspectorWidth}px`);
    shell.style.setProperty(
      "--accent",
      /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(portfolio.accent.trim()) ? portfolio.accent.trim() : "#a84f38",
    );

    // Topbar
    const topbar = document.createElement("header");
    topbar.className = "studio-topbar";

    if (state.selectedPieceId) {
      const phoneBack = document.createElement("button");
      phoneBack.type = "button";
      phoneBack.className = "btn btn-secondary phone-only";
      phoneBack.textContent = "← Back";
      phoneBack.setAttribute("aria-label", "Back to collection");
      phoneBack.addEventListener("click", () => store.goBack());
      topbar.append(phoneBack);
    }

    const brand = document.createElement("div");
    brand.className = "brand";
    const mark = document.createElement("span");
    mark.className = "brand-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "P";
    const brandName = document.createElement("span");
    brandName.textContent = "Portfolio Studio";
    brand.append(mark, brandName);
    topbar.append(brand);

    const desktopNav = document.createElement("nav");
    desktopNav.className = "desktop-nav";
    desktopNav.setAttribute("aria-label", "Primary navigation");
    for (const dest of DESTINATIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nav-pill";
      btn.textContent = dest.label;
      btn.dataset.nav = dest.id;
      if (state.destination === dest.id) {
        btn.setAttribute("aria-current", "page");
      }
      btn.addEventListener("click", () => store.navigateTo(dest.id));
      desktopNav.append(btn);
    }
    topbar.append(desktopNav);

    const spacer = document.createElement("div");
    spacer.className = "topbar-spacer";
    topbar.append(spacer);

    const topActions = document.createElement("div");
    topActions.className = "topbar-actions";

    const badge = document.createElement("span");
    badge.className = "portfolio-badge";
    badge.dataset.demo = String(portfolio.isDemo);
    badge.textContent = portfolio.isDemo ? "Sample (Demo)" : "My Portfolio";
    topActions.append(badge);

    const inspectorToggle = document.createElement("button");
    inspectorToggle.type = "button";
    inspectorToggle.className = "btn btn-secondary desktop-only";
    inspectorToggle.textContent = state.inspectorCollapsed ? "Show inspector" : "Hide inspector";
    inspectorToggle.setAttribute("aria-expanded", String(!state.inspectorCollapsed));
    inspectorToggle.addEventListener("click", () => store.toggleInspector());
    topActions.append(inspectorToggle);

    topbar.append(topActions);

    // 3-pane workspace
    const workspace = document.createElement("div");
    workspace.className = "workspace";

    const rail = document.createElement("aside");
    rail.className = "rail";
    rail.setAttribute("aria-label", "Collections");
    rail.append(renderRailContent(store, state, portfolio));

    const railHandle = document.createElement("button");
    railHandle.type = "button";
    railHandle.className = "resize-handle";
    railHandle.setAttribute("role", "separator");
    railHandle.setAttribute("aria-orientation", "vertical");
    railHandle.setAttribute("aria-label", "Resize collection rail");
    railHandle.setAttribute("aria-valuenow", String(state.railWidth));
    railHandle.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") store.setRailWidth(state.railWidth + 16);
      if (event.key === "ArrowLeft") store.setRailWidth(state.railWidth - 16);
    });
    railHandle.addEventListener("pointerdown", (startEvent) => {
      const startX = startEvent.clientX;
      const startWidth = state.railWidth;
      const onMove = (moveEvent: PointerEvent) => {
        store.setRailWidth(startWidth + (moveEvent.clientX - startX));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    const canvas = document.createElement("section");
    canvas.className = "canvas";
    canvas.setAttribute("aria-label", "Workspace canvas");
    canvas.append(renderCanvasContent(store, state, portfolio));

    const inspectorHandle = document.createElement("button");
    inspectorHandle.type = "button";
    inspectorHandle.className = "resize-handle";
    inspectorHandle.setAttribute("role", "separator");
    inspectorHandle.setAttribute("aria-orientation", "vertical");
    inspectorHandle.setAttribute("aria-label", "Resize inspector");
    inspectorHandle.setAttribute("aria-valuenow", String(state.inspectorWidth));
    inspectorHandle.hidden = state.inspectorCollapsed;
    inspectorHandle.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") store.setInspectorWidth(state.inspectorWidth + 16);
      if (event.key === "ArrowRight") store.setInspectorWidth(state.inspectorWidth - 16);
    });

    const inspector = document.createElement("aside");
    inspector.className = "inspector";
    inspector.setAttribute("aria-label", "Inspector");
    inspector.hidden = state.inspectorCollapsed;
    inspector.append(renderInspectorContent(store, state, portfolio));

    workspace.append(rail, railHandle, canvas, inspectorHandle, inspector);

    // Phone bottom navigation
    const bottomNav = document.createElement("nav");
    bottomNav.className = "phone-bottomnav";
    bottomNav.setAttribute("aria-label", "Phone navigation");
    for (const dest of DESTINATIONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "phone-nav-btn";
      btn.textContent = dest.label;
      btn.dataset.phoneNav = dest.id;
      if (state.destination === dest.id) {
        btn.setAttribute("aria-current", "page");
      }
      btn.addEventListener("click", () => store.navigateTo(dest.id));
      bottomNav.append(btn);
    }

    // Phone bottom sheet
    const sheetBackdrop = document.createElement("div");
    sheetBackdrop.className = "phone-sheet-backdrop";
    sheetBackdrop.hidden = state.phoneSheet === "closed";
    if (state.phoneSheet !== "closed") {
      const sheet = document.createElement("div");
      sheet.className = "phone-sheet";
      sheet.setAttribute("role", "dialog");
      sheet.setAttribute("aria-modal", "true");
      sheet.setAttribute(
        "aria-label",
        state.phoneSheet === "collections" ? "Collections" : "Customize",
      );

      const sheetHeader = document.createElement("div");
      sheetHeader.className = "phone-sheet-header";
      const sheetTitle = document.createElement("strong");
      sheetTitle.textContent = state.phoneSheet === "collections" ? "Collections" : "Customize";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn btn-secondary";
      closeBtn.textContent = "Done";
      closeBtn.addEventListener("click", () => store.setPhoneSheet("closed"));
      sheetHeader.append(sheetTitle, closeBtn);

      const sheetBody =
        state.phoneSheet === "collections"
          ? renderRailContent(store, state, portfolio)
          : renderInspectorContent(store, state, portfolio);

      sheet.append(sheetHeader, sheetBody);
      sheetBackdrop.append(sheet);
      sheetBackdrop.addEventListener("click", (event) => {
        if (event.target === sheetBackdrop) store.setPhoneSheet("closed");
      });
    }

    // Live status region
    const liveStatus = document.createElement("div");
    liveStatus.className = "sr-only";
    liveStatus.setAttribute("role", "status");
    liveStatus.textContent = state.statusMessage;

    shell.append(topbar, workspace, bottomNav, sheetBackdrop, liveStatus);
    root.replaceChildren(shell);
  };

  const unsubscribe = store.subscribe(render);
  render();

  return () => {
    unsubscribe();
    window.removeEventListener("keydown", handleKeyDown);
  };
}
