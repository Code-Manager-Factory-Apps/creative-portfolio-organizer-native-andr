import type { GroupSyncStore } from "./store";
import type { GroupState, SharedWorkItem } from "./types";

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

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Never";
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function mountGroupPanel(root: HTMLElement, store: GroupSyncStore): () => void {
  let editingWorkId: string | null = null;
  let draftGroupTitle = "";
  let draftDeviceName = store.getState().deviceName;
  let draftJoinCode = "";
  let draftJoinDeviceName = store.getState().deviceName;
  let draftManualAddress = store.getState().manualAddress;
  let draftWorkTitle = "";
  let draftWorkDescription = "";

  const render = (state: GroupState) => {
    const container = el("section", "group-panel");
    container.setAttribute("aria-label", "Group sync and paired devices");

    // Header
    const header = el("header", "group-header");
    const titleWrap = el("div");
    titleWrap.append(
      el("h2", "group-title", state.groupTitle ? `Group: ${state.groupTitle}` : "Group Sync"),
      el(
        "p",
        "group-subtitle",
        "Direct device-to-device sharing on your local Wi-Fi or hotspot. No server, account, or cloud.",
      ),
    );
    header.append(titleWrap);

    const statusPill = el("span", `sync-pill sync-pill--${state.syncStatus.health}`);
    statusPill.dataset.syncHealth = state.syncStatus.health;
    statusPill.textContent =
      state.syncStatus.health === "idle"
        ? "Ready"
        : state.syncStatus.health === "syncing"
          ? "Syncing"
          : state.syncStatus.health === "offline"
            ? "Offline"
            : state.syncStatus.health === "permission-denied"
              ? "Permission denied"
              : "Attention needed";
    header.append(statusPill);
    container.append(header);

    // Local network access explanation (always clear and accessible)
    const networkInfo = el("div", "group-card group-info-card");
    networkInfo.dataset.section = "local-network-info";
    networkInfo.append(
      el("h3", "group-card-title", "How local network sync works"),
      el(
        "p",
        "group-copy",
        "Local network access lets your devices discover each other and exchange portfolio updates directly over the same Wi-Fi or personal hotspot. Nothing is uploaded to the internet.",
      ),
    );
    container.append(networkInfo);

    // Denied permission banner with actionable recovery
    if (state.permission === "denied" || state.lastError?.code === "PERMISSION_DENIED") {
      const permBanner = el("div", "group-alert group-alert--warning");
      permBanner.setAttribute("role", "alert");
      permBanner.dataset.section = "permission-recovery";
      permBanner.append(
        el("strong", undefined, "Local network access is blocked"),
        el(
          "p",
          "group-copy",
          "Enable Local Network access for Creative Portfolio Organizer in your device's System Settings, or enter the host's local IP:port manually below.",
        ),
      );
      const actions = el("div", "group-actions");
      const retryPermBtn = el("button", "btn btn-primary", "Retry permission check");
      retryPermBtn.type = "button";
      retryPermBtn.dataset.action = "retry-permission";
      retryPermBtn.addEventListener("click", () => {
        void store.refreshPermission();
      });

      const manualBtn = el("button", "btn btn-secondary", "Use manual local address");
      manualBtn.type = "button";
      manualBtn.dataset.action = "focus-manual-address";
      manualBtn.addEventListener("click", () => {
        const input = container.querySelector<HTMLInputElement>('[data-field="manual-address"]');
        input?.focus();
      });

      actions.append(retryPermBtn, manualBtn);
      permBanner.append(actions);
      container.append(permBanner);
    }

    // Actionable error alert
    if (state.lastError && state.lastError.code !== "PERMISSION_DENIED") {
      const errBanner = el("div", "group-alert group-alert--error");
      errBanner.setAttribute("role", "alert");
      errBanner.dataset.errorCode = state.lastError.code;
      errBanner.append(
        el("strong", undefined, state.lastError.message),
        el("p", "group-copy", state.lastError.recoveryAction),
      );
      const errActions = el("div", "group-actions");
      if (state.lastError.retryable && state.groupId && state.role !== "none") {
        const retryBtn = el("button", "btn btn-primary", "Retry sync");
        retryBtn.type = "button";
        retryBtn.dataset.action = "retry-error";
        retryBtn.addEventListener("click", () => {
          void store.syncNow();
        });
        errActions.append(retryBtn);
      }
      if (
        state.lastError.code === "INVALID_CODE" ||
        state.lastError.code === "EXPIRED_CODE" ||
        state.lastError.code === "ATTEMPTS_EXCEEDED"
      ) {
        const clearCodeBtn = el("button", "btn btn-secondary", "Clear code & try again");
        clearCodeBtn.type = "button";
        clearCodeBtn.dataset.action = "clear-code";
        clearCodeBtn.addEventListener("click", () => {
          draftJoinCode = "";
          store.clearError();
          render(store.getState());
          const codeInput = root.querySelector<HTMLInputElement>('[data-field="join-code"]');
          codeInput?.focus();
        });
        errActions.append(clearCodeBtn);
      }
      const dismissBtn = el("button", "btn btn-secondary", "Dismiss");
      dismissBtn.type = "button";
      dismissBtn.dataset.action = "dismiss-error";
      dismissBtn.addEventListener("click", () => store.clearError());
      errActions.append(dismissBtn);
      errBanner.append(errActions);
      container.append(errBanner);
    }

    // Unpaired device notice explaining what remains on an unpaired device
    if (state.unpairedNotice) {
      const notice = el("div", "group-alert group-alert--info");
      notice.setAttribute("role", "status");
      notice.dataset.section = "unpaired-notice";
      notice.append(
        el("strong", undefined, "Device unpaired — local copy preserved"),
        el(
          "p",
          "group-copy",
          "Unpairing stops all new changes from sending or receiving. Your existing local copy of previously synced works remains on this device and stays usable offline.",
        ),
      );
      container.append(notice);
    }

    // Sync status bar
    const syncCard = el("div", "group-card group-sync-card");
    syncCard.dataset.section = "sync-status";
    const syncMeta = el("div", "group-sync-meta");
    const lastSyncEl = el("span", "group-meta-item");
    lastSyncEl.dataset.field = "last-sync";
    lastSyncEl.textContent = `Last sync: ${formatTimestamp(state.syncStatus.lastSyncAt)}`;
    const syncMsgEl = el("span", "group-meta-item", state.syncStatus.message);
    syncMeta.append(lastSyncEl, syncMsgEl);
    syncCard.append(syncMeta);

    if (state.role !== "none" && state.groupId) {
      const syncBtn = el(
        "button",
        "btn btn-secondary",
        state.syncStatus.health === "offline" || state.pendingTransfers.length > 0
          ? "Retry sync"
          : "Sync now",
      );
      syncBtn.type = "button";
      syncBtn.dataset.action = "sync-now";
      syncBtn.addEventListener("click", () => {
        void store.syncNow();
      });
      syncCard.append(syncBtn);
    }
    container.append(syncCard);

    // Live status announcement
    if (state.statusMessage) {
      const live = el("p", "group-status-line", state.statusMessage);
      live.setAttribute("aria-live", "polite");
      live.dataset.field = "status-message";
      container.append(live);
    }

    // Setup forms when not currently paired
    if (state.role === "none") {
      const setupGrid = el("div", "group-grid");

      // Create shared portfolio
      const createCard = el("form", "group-card");
      createCard.dataset.section = "create-group";
      createCard.append(
        el("h3", "group-card-title", "Create a shared portfolio"),
        el("p", "group-copy", "Start a small-group portfolio and invite friends on the same network."),
      );

      const groupTitleLabel = el("label", "field-label", "Shared portfolio name");
      const groupTitleInput = el("input", "field-input");
      groupTitleInput.type = "text";
      groupTitleInput.placeholder = "e.g. Autumn Zine Collective";
      groupTitleInput.value = draftGroupTitle;
      groupTitleInput.dataset.field = "create-group-title";
      groupTitleInput.addEventListener("input", () => {
        draftGroupTitle = groupTitleInput.value;
      });
      groupTitleLabel.append(groupTitleInput);

      const ownerNameLabel = el("label", "field-label", "Your device name");
      const ownerNameInput = el("input", "field-input");
      ownerNameInput.type = "text";
      ownerNameInput.placeholder = "e.g. Maya's Laptop";
      ownerNameInput.value = draftDeviceName;
      ownerNameInput.dataset.field = "create-device-name";
      ownerNameInput.addEventListener("input", () => {
        draftDeviceName = ownerNameInput.value;
      });
      ownerNameLabel.append(ownerNameInput);

      const createBtn = el("button", "btn btn-primary", "Create shared portfolio");
      createBtn.type = "submit";
      createBtn.dataset.action = "create-group";
      createCard.append(groupTitleLabel, ownerNameLabel, createBtn);
      createCard.addEventListener("submit", (e) => {
        e.preventDefault();
        void store.createGroup(draftGroupTitle, draftDeviceName);
      });

      // Join with room code
      const joinCard = el("form", "group-card");
      joinCard.dataset.section = "join-group";
      joinCard.append(
        el("h3", "group-card-title", "Join with a room code"),
        el("p", "group-copy", "Enter the short-lived code shown on the host's device."),
      );

      const codeLabel = el("label", "field-label", "Room code");
      const codeInput = el("input", "field-input");
      codeInput.type = "text";
      codeInput.placeholder = "e.g. ABC234";
      codeInput.value = draftJoinCode;
      codeInput.dataset.field = "join-code";
      codeInput.addEventListener("input", () => {
        draftJoinCode = codeInput.value;
      });
      codeLabel.append(codeInput);

      const joinNameLabel = el("label", "field-label", "Your device name");
      const joinNameInput = el("input", "field-input");
      joinNameInput.type = "text";
      joinNameInput.placeholder = "e.g. Sam's Phone";
      joinNameInput.value = draftJoinDeviceName;
      joinNameInput.dataset.field = "join-device-name";
      joinNameInput.addEventListener("input", () => {
        draftJoinDeviceName = joinNameInput.value;
      });
      joinNameLabel.append(joinNameInput);

      const addrLabel = el("label", "field-label", "Manual local address (optional, if discovery is blocked)");
      const addrInput = el("input", "field-input");
      addrInput.type = "text";
      addrInput.placeholder = "e.g. 192.168.1.12:4821";
      addrInput.value = draftManualAddress;
      addrInput.dataset.field = "manual-address";
      addrInput.addEventListener("input", () => {
        draftManualAddress = addrInput.value;
        store.setManualAddress(addrInput.value);
      });
      addrLabel.append(addrInput);

      const joinBtn = el("button", "btn btn-primary", "Join group");
      joinBtn.type = "submit";
      joinBtn.dataset.action = "join-group";
      joinCard.append(codeLabel, joinNameLabel, addrLabel, joinBtn);
      joinCard.addEventListener("submit", (e) => {
        e.preventDefault();
        void store.joinWithCode(draftJoinCode, draftJoinDeviceName, draftManualAddress);
      });

      setupGrid.append(createCard, joinCard);
      container.append(setupGrid);
    }

    // Active group controls
    if (state.role !== "none" && state.groupId) {
      // Invite card (owner)
      if (state.role === "owner") {
        const inviteCard = el("div", "group-card");
        inviteCard.dataset.section = "invite";
        inviteCard.append(
          el("h3", "group-card-title", "Invite a peer"),
          el(
            "p",
            "group-copy",
            "Generate a short-lived, single-use room code. You will approve the peer before they can sync.",
          ),
        );
        if (state.invite && state.invite.active) {
          const codeBox = el("div", "invite-box");
          const codeEl = el("div", "invite-code", state.invite.code);
          codeEl.dataset.inviteCode = state.invite.code;
          const addrEl = el("div", "group-copy", `Local address: ${state.invite.localAddress}`);
          addrEl.dataset.inviteAddress = state.invite.localAddress;
          const qrEl = el("div", "group-mono", `QR payload: ${state.invite.qrPayload}`);
          const attemptsEl = el(
            "div",
            "group-copy",
            `Attempts remaining: ${state.invite.remainingAttempts}/${state.invite.maxAttempts}`,
          );
          const revokeBtn = el("button", "btn btn-secondary", "Revoke invite");
          revokeBtn.type = "button";
          revokeBtn.dataset.action = "revoke-invite";
          revokeBtn.addEventListener("click", () => {
            void store.revokeInvite();
          });
          codeBox.append(codeEl, addrEl, qrEl, attemptsEl, revokeBtn);
          inviteCard.append(codeBox);
        } else {
          const inviteBtn = el("button", "btn btn-primary", "Create invite code");
          inviteBtn.type = "button";
          inviteBtn.dataset.action = "create-invite";
          inviteBtn.addEventListener("click", () => {
            void store.createInvite();
          });
          inviteCard.append(inviteBtn);
        }
        container.append(inviteCard);

        // Pending approvals
        const approvalsCard = el("div", "group-card");
        approvalsCard.dataset.section = "approvals";
        approvalsCard.append(el("h3", "group-card-title", "Pending join approvals"));
        if (state.pendingApprovals.length === 0) {
          approvalsCard.append(el("p", "group-copy", "No devices waiting for approval."));
        } else {
          const list = el("ul", "group-list");
          for (const req of state.pendingApprovals) {
            const li = el("li", "group-list-item");
            li.dataset.requestId = req.requestId;
            const info = el("div");
            info.append(
              el("strong", undefined, req.deviceName),
              el("div", "group-copy", `Fingerprint: ${req.fingerprint} · ${req.address}`),
            );
            const btns = el("div", "group-actions");
            const approveBtn = el("button", "btn btn-primary", "Approve");
            approveBtn.type = "button";
            approveBtn.dataset.action = "approve-join";
            approveBtn.dataset.requestId = req.requestId;
            approveBtn.addEventListener("click", () => {
              void store.approveJoin(req.requestId);
            });
            const rejectBtn = el("button", "btn btn-secondary", "Reject");
            rejectBtn.type = "button";
            rejectBtn.dataset.action = "reject-join";
            rejectBtn.dataset.requestId = req.requestId;
            rejectBtn.addEventListener("click", () => {
              void store.rejectJoin(req.requestId);
            });
            btns.append(approveBtn, rejectBtn);
            li.append(info, btns);
            list.append(li);
          }
          approvalsCard.append(list);
        }
        container.append(approvalsCard);
      }

      // Paired devices list
      const devicesCard = el("div", "group-card");
      devicesCard.dataset.section = "paired-devices";
      devicesCard.append(
        el("h3", "group-card-title", "Paired devices"),
        el(
          "p",
          "group-copy",
          "Unpairing stops future sync with that device. Previously synced works remain on each device's local copy.",
        ),
      );
      const devList = el("ul", "group-list");
      for (const dev of state.pairedDevices) {
        const li = el("li", "group-list-item");
        li.dataset.deviceId = dev.id;
        const info = el("div");
        const isSelf = dev.id === state.deviceId;
        info.append(
          el("strong", undefined, `${dev.name}${isSelf ? " (This device)" : ""}`),
          el(
            "div",
            "group-copy",
            `Role: ${dev.role} · Status: ${dev.status} · Last seen: ${formatTimestamp(dev.lastSeenAt)} · Key: ${dev.fingerprint}`,
          ),
        );
        li.append(info);

        if (dev.status !== "revoked" && (isSelf || state.role === "owner")) {
          const unpairBtn = el(
            "button",
            "btn btn-secondary",
            isSelf ? "Unpair this device" : `Unpair ${dev.name}`,
          );
          unpairBtn.type = "button";
          unpairBtn.dataset.action = "unpair-device";
          unpairBtn.dataset.deviceId = dev.id;
          unpairBtn.addEventListener("click", () => {
            void store.unpairDevice(dev.id);
          });
          li.append(unpairBtn);
        }
        devList.append(li);
      }
      devicesCard.append(devList);
      container.append(devicesCard);

      // Pending transfers
      const transfersCard = el("div", "group-card");
      transfersCard.dataset.section = "pending-transfers";
      transfersCard.append(el("h3", "group-card-title", "Pending transfers"));
      if (state.pendingTransfers.length === 0) {
        transfersCard.append(el("p", "group-copy", "No pending transfers."));
      } else {
        const txList = el("ul", "group-list");
        for (const tx of state.pendingTransfers) {
          const li = el("li", "group-list-item");
          li.dataset.transferId = tx.id;
          const info = el("div");
          info.append(
            el("strong", undefined, `${tx.itemTitle} → ${tx.peerName}`),
            el(
              "div",
              "group-copy",
              `${tx.status}${tx.errorMessage ? `: ${tx.errorMessage}` : ""} (retries: ${tx.retryCount})`,
            ),
          );
          const retryBtn = el("button", "btn btn-primary", "Retry");
          retryBtn.type = "button";
          retryBtn.dataset.action = "retry-transfer";
          retryBtn.dataset.transferId = tx.id;
          retryBtn.addEventListener("click", () => {
            void store.retryTransfer(tx.id);
          });
          li.append(info, retryBtn);
          txList.append(li);
        }
        transfersCard.append(txList);
      }
      container.append(transfersCard);
    }

    // Shared works / local copy editor (always usable when in a group or after unpair)
    if (state.role !== "none" || state.unpairedNotice || state.works.length > 0) {
      const worksCard = el("div", "group-card");
      worksCard.dataset.section = "shared-works";
      worksCard.append(
        el(
          "h3",
          "group-card-title",
          state.role === "none" ? "Local portfolio copy (offline)" : "Shared portfolio works",
        ),
      );

      if (state.works.length === 0) {
        worksCard.append(el("p", "group-copy", "No works added yet."));
      } else {
        const worksList = el("ul", "group-list");
        for (const item of state.works) {
          const li = el("li", "group-list-item");
          li.dataset.workId = item.id;
          const info = el("div");
          info.append(
            el("strong", undefined, item.title),
            el("p", "group-copy", item.description || "No description"),
            el(
              "span",
              "group-meta-item",
              `By ${item.authorDeviceName} · rev ${item.revision}`,
            ),
          );
          const editBtn = el("button", "btn btn-secondary", "Edit");
          editBtn.type = "button";
          editBtn.dataset.action = "edit-work";
          editBtn.dataset.workId = item.id;
          editBtn.addEventListener("click", () => {
            editingWorkId = item.id;
            draftWorkTitle = item.title;
            draftWorkDescription = item.description;
            render(store.getState());
          });
          li.append(info, editBtn);
          worksList.append(li);
        }
        worksCard.append(worksList);
      }

      const workForm = el("form", "group-work-form");
      workForm.dataset.section = "work-editor";
      const titleLabel = el("label", "field-label", editingWorkId ? "Edit work title" : "Add work title");
      const titleInput = el("input", "field-input");
      titleInput.type = "text";
      titleInput.placeholder = "e.g. Harbor Sketch";
      titleInput.value = draftWorkTitle;
      titleInput.dataset.field = "work-title";
      titleInput.addEventListener("input", () => {
        draftWorkTitle = titleInput.value;
      });
      titleLabel.append(titleInput);

      const descLabel = el("label", "field-label", "Description");
      const descInput = el("input", "field-input");
      descInput.type = "text";
      descInput.placeholder = "Short caption for this piece";
      descInput.value = draftWorkDescription;
      descInput.dataset.field = "work-description";
      descInput.addEventListener("input", () => {
        draftWorkDescription = descInput.value;
      });
      descLabel.append(descInput);

      const formActions = el("div", "group-actions");
      const saveBtn = el("button", "btn btn-primary", editingWorkId ? "Save edit" : "Add work");
      saveBtn.type = "submit";
      saveBtn.dataset.action = "save-work";
      formActions.append(saveBtn);

      if (editingWorkId) {
        const cancelBtn = el("button", "btn btn-secondary", "Cancel edit");
        cancelBtn.type = "button";
        cancelBtn.dataset.action = "cancel-edit-work";
        cancelBtn.addEventListener("click", () => {
          editingWorkId = null;
          draftWorkTitle = "";
          draftWorkDescription = "";
          render(store.getState());
        });
        formActions.append(cancelBtn);
      }

      workForm.append(titleLabel, descLabel, formActions);
      workForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const targetId = editingWorkId ?? undefined;
        const title = draftWorkTitle;
        const description = draftWorkDescription;
        editingWorkId = null;
        draftWorkTitle = "";
        draftWorkDescription = "";
        void store.addOrUpdateWork({ id: targetId, title, description });
      });

      worksCard.append(workForm);
      container.append(worksCard);
    }

    root.replaceChildren(container);
  };

  render(store.getState());
  const unsubscribe = store.subscribe((next) => {
    render(next);
  });

  return () => {
    unsubscribe();
  };
}

export type { SharedWorkItem };
