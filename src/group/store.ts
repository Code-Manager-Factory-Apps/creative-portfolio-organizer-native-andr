import { GroupBridgeError, createTauriGroupBridge, type GroupBridgeEvent, type GroupSyncBridge } from "./transport";
import type {
  GroupError,
  GroupState,
  SharedWorkItem,
} from "./types";

export type GroupListener = (state: GroupState) => void;

function toGroupError(error: unknown): GroupError {
  if (error instanceof GroupBridgeError) {
    return error.groupError;
  }
  const message = error instanceof Error ? error.message : "Unexpected sync error";
  return {
    code: "VALIDATION_ERROR",
    message,
    recoveryAction: "Check your local network connection and try again.",
    retryable: true,
  };
}

function generateDeviceId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `dev-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export class GroupSyncStore {
  private state: GroupState;
  private readonly listeners = new Set<GroupListener>();
  private stopBridgeSubscription?: () => void;
  private itemSeq = 1;

  constructor(
    private readonly bridge: GroupSyncBridge = createTauriGroupBridge(),
    initial: { deviceId: string; deviceName?: string; initialWorks?: SharedWorkItem[] } = {
      deviceId: generateDeviceId(),
      deviceName: "This Device",
    },
  ) {
    this.state = {
      deviceId: initial.deviceId,
      deviceName: initial.deviceName ?? "This Device",
      groupId: null,
      groupTitle: "",
      role: "none",
      unpairedNotice: false,
      permission: "granted",
      manualAddress: "",
      invite: null,
      pendingApprovals: [],
      pairedDevices: [],
      pendingTransfers: [],
      syncStatus: {
        health: "idle",
        lastSyncAt: null,
        message: "Not paired with a group yet.",
      },
      works: initial.initialWorks ? initial.initialWorks.map((w) => ({ ...w })) : [],
      lastError: null,
      statusMessage: "",
    };

    void this.init();
  }

  private async init(): Promise<void> {
    try {
      const permission = await this.bridge.checkPermission(this.state.deviceId);
      this.patch({
        permission,
        syncStatus:
          permission === "denied"
            ? {
                health: "permission-denied",
                lastSyncAt: this.state.syncStatus.lastSyncAt,
                message: "Local network access is denied.",
              }
            : this.state.syncStatus,
      });
    } catch {
      // Ignore bridge init errors in offline/non-tauri environments
    }

    try {
      this.stopBridgeSubscription = await this.bridge.subscribe(this.state.deviceId, (event) => {
        this.handleBridgeEvent(event);
      });
    } catch {
      // Ignore subscription init errors
    }
  }

  getState(): GroupState {
    return this.state;
  }

  subscribe(listener: GroupListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.stopBridgeSubscription?.();
    this.stopBridgeSubscription = undefined;
    this.listeners.clear();
  }

  private patch(partial: Partial<GroupState>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private handleBridgeEvent(event: GroupBridgeEvent): void {
    if (event.type === "join.requested" && event.groupId === this.state.groupId) {
      this.patch({
        pendingApprovals: event.approvals ?? [],
        statusMessage: "A nearby device requested to join your shared portfolio.",
      });
      return;
    }

    if (event.type === "join.approved") {
      this.patch({
        groupId: event.groupId,
        groupTitle: event.groupTitle ?? this.state.groupTitle,
        role: "member",
        unpairedNotice: false,
        pairedDevices: event.pairedDevices ?? [],
        works: this.mergeWorks(this.state.works, event.items ?? []),
        lastError: null,
        syncStatus: {
          health: "idle",
          lastSyncAt: event.syncedAt ?? new Date().toISOString(),
          message: "Paired and synced with group.",
        },
        statusMessage: `Joined "${event.groupTitle ?? "Shared Portfolio"}".`,
      });
      return;
    }

    if (event.type === "join.rejected") {
      this.patch({
        lastError: {
          code: "UNPAIRED",
          message: "The host declined the join request.",
          recoveryAction: "Ask the host to approve your device or send a new room code.",
          retryable: false,
        },
        statusMessage: "Join request declined by host.",
      });
      return;
    }

    if (event.type === "sync.updated" && event.groupId === this.state.groupId) {
      if (this.state.role === "none" || this.state.unpairedNotice) return;
      const merged = event.items ? this.mergeWorks(this.state.works, event.items) : this.state.works;
      this.patch({
        pairedDevices: event.pairedDevices ?? this.state.pairedDevices,
        works: merged,
        pendingTransfers: event.pendingTransfers ?? this.state.pendingTransfers,
        syncStatus: {
          health: "idle",
          lastSyncAt: event.syncedAt ?? new Date().toISOString(),
          message: "Synced on local network.",
        },
      });
      return;
    }

    if (event.type === "device.unpaired" && event.groupId === this.state.groupId) {
      this.patch({
        role: "none",
        unpairedNotice: true,
        invite: null,
        pendingApprovals: [],
        pendingTransfers: [],
        pairedDevices: event.pairedDevices ?? [],
        syncStatus: {
          health: "idle",
          lastSyncAt: this.state.syncStatus.lastSyncAt,
          message: "Unpaired. New changes stopped; local copy remains usable.",
        },
        statusMessage: "Device unpaired. Your local copy remains intact and editable.",
      });
    }
  }

  private mergeWorks(local: SharedWorkItem[], incoming: SharedWorkItem[]): SharedWorkItem[] {
    const byId = new Map<string, SharedWorkItem>();
    for (const item of local) byId.set(item.id, item);
    for (const item of incoming) {
      const existing = byId.get(item.id);
      if (!existing || item.revision >= existing.revision) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values()).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  }

  clearError(): void {
    this.patch({ lastError: null });
  }

  setManualAddress(address: string): void {
    this.patch({ manualAddress: address });
  }

  async refreshPermission(): Promise<void> {
    const permission = await this.bridge.checkPermission(this.state.deviceId);
    this.patch({
      permission,
      lastError: permission === "granted" ? null : this.state.lastError,
      syncStatus:
        permission === "denied"
          ? {
              health: "permission-denied",
              lastSyncAt: this.state.syncStatus.lastSyncAt,
              message: "Local network access is denied.",
            }
          : {
              health: "idle",
              lastSyncAt: this.state.syncStatus.lastSyncAt,
              message: "Local network access is ready.",
            },
      statusMessage:
        permission === "granted"
          ? "Local network access confirmed."
          : "Local network permission is still denied. Allow it in settings or enter a manual address.",
    });
  }

  async createGroup(groupTitle: string, deviceName: string): Promise<boolean> {
    try {
      const result = await this.bridge.createGroup({
        deviceId: this.state.deviceId,
        deviceName,
        groupTitle,
      });
      this.patch({
        deviceName: result.ownerDevice.name,
        groupId: result.groupId,
        groupTitle: result.groupTitle,
        role: "owner",
        unpairedNotice: false,
        pairedDevices: [result.ownerDevice],
        lastError: null,
        syncStatus: {
          health: "idle",
          lastSyncAt: new Date().toISOString(),
          message: `Hosting on ${result.localAddress}`,
        },
        statusMessage: `Created shared portfolio "${result.groupTitle}".`,
      });
      return true;
    } catch (error) {
      const groupError = toGroupError(error);
      this.patch({
        lastError: groupError,
        permission: groupError.code === "PERMISSION_DENIED" ? "denied" : this.state.permission,
        syncStatus:
          groupError.code === "PERMISSION_DENIED"
            ? {
                health: "permission-denied",
                lastSyncAt: this.state.syncStatus.lastSyncAt,
                message: groupError.message,
              }
            : this.state.syncStatus,
      });
      return false;
    }
  }

  async createInvite(): Promise<boolean> {
    if (!this.state.groupId) return false;
    try {
      const invite = await this.bridge.createInvite({
        groupId: this.state.groupId,
        deviceId: this.state.deviceId,
      });
      this.patch({
        invite,
        lastError: null,
        statusMessage: `Invite code ${invite.code} ready (single-use).`,
      });
      return true;
    } catch (error) {
      this.patch({ lastError: toGroupError(error) });
      return false;
    }
  }

  async revokeInvite(): Promise<void> {
    if (!this.state.groupId) return;
    await this.bridge.revokeInvite({
      groupId: this.state.groupId,
      deviceId: this.state.deviceId,
    });
    this.patch({
      invite: null,
      statusMessage: "Invite code revoked.",
    });
  }

  async joinWithCode(code: string, deviceName: string, manualAddress?: string): Promise<boolean> {
    try {
      const result = await this.bridge.requestJoin({
        deviceId: this.state.deviceId,
        deviceName,
        code,
        manualAddress: manualAddress ?? (this.state.manualAddress || undefined),
      });
      this.patch({
        deviceName: deviceName.trim() || this.state.deviceName,
        groupTitle: result.groupTitle,
        unpairedNotice: false,
        lastError: null,
        syncStatus: {
          health: "syncing",
          lastSyncAt: this.state.syncStatus.lastSyncAt,
          message: `Waiting for host approval on ${result.hostAddress}...`,
        },
        statusMessage: `Join request sent to "${result.groupTitle}". Waiting for host approval.`,
      });
      return true;
    } catch (error) {
      const groupError = toGroupError(error);
      this.patch({
        lastError: groupError,
        permission: groupError.code === "PERMISSION_DENIED" ? "denied" : this.state.permission,
        syncStatus:
          groupError.code === "PERMISSION_DENIED"
            ? {
                health: "permission-denied",
                lastSyncAt: this.state.syncStatus.lastSyncAt,
                message: groupError.message,
              }
            : groupError.code === "PEER_OFFLINE"
              ? {
                  health: "offline",
                  lastSyncAt: this.state.syncStatus.lastSyncAt,
                  message: groupError.message,
                }
              : this.state.syncStatus,
      });
      return false;
    }
  }

  async approveJoin(requestId: string): Promise<void> {
    if (!this.state.groupId) return;
    try {
      const result = await this.bridge.approveJoin({
        groupId: this.state.groupId,
        deviceId: this.state.deviceId,
        requestId,
      });
      this.patch({
        invite: null,
        pendingApprovals: this.state.pendingApprovals.filter((a) => a.requestId !== requestId),
        pairedDevices: result.pairedDevices,
        works: this.mergeWorks(this.state.works, result.items),
        lastError: null,
        syncStatus: {
          health: "idle",
          lastSyncAt: new Date().toISOString(),
          message: "Device approved and paired.",
        },
        statusMessage: "Peer approved and paired.",
      });
    } catch (error) {
      this.patch({ lastError: toGroupError(error) });
    }
  }

  async rejectJoin(requestId: string): Promise<void> {
    if (!this.state.groupId) return;
    await this.bridge.rejectJoin({
      groupId: this.state.groupId,
      deviceId: this.state.deviceId,
      requestId,
    });
    this.patch({
      pendingApprovals: this.state.pendingApprovals.filter((a) => a.requestId !== requestId),
      statusMessage: "Join request rejected.",
    });
  }

  async addOrUpdateWork(input: { id?: string; title: string; description: string }): Promise<void> {
    const cleanTitle = input.title.trim();
    const cleanDesc = input.description.trim();
    if (!cleanTitle) {
      this.patch({
        lastError: {
          code: "VALIDATION_ERROR",
          message: "Work title cannot be empty.",
          recoveryAction: "Enter a title for the work before saving.",
          retryable: true,
        },
      });
      return;
    }

    const existing = input.id ? this.state.works.find((w) => w.id === input.id) : undefined;
    const item: SharedWorkItem = {
      id: existing?.id ?? `work-${this.state.deviceId}-${this.itemSeq++}`,
      title: cleanTitle,
      description: cleanDesc,
      authorDeviceId: this.state.deviceId,
      authorDeviceName: this.state.deviceName,
      updatedAt: new Date().toISOString(),
      revision: (existing?.revision ?? 0) + 1,
    };

    const nextWorks = this.mergeWorks(this.state.works, [item]);

    if (!this.state.groupId || this.state.role === "none" || this.state.unpairedNotice) {
      this.patch({
        works: nextWorks,
        lastError: null,
        statusMessage: `Saved "${item.title}" to your local copy (not synced).`,
      });
      return;
    }

    this.patch({
      works: nextWorks,
      lastError: null,
      syncStatus: {
        health: "syncing",
        lastSyncAt: this.state.syncStatus.lastSyncAt,
        message: `Syncing "${item.title}"...`,
      },
    });

    try {
      const result = await this.bridge.pushWorks({
        groupId: this.state.groupId,
        deviceId: this.state.deviceId,
        items: [item],
      });
      const hasFailures = result.failedTransfers.length > 0;
      this.patch({
        works: this.mergeWorks(nextWorks, result.receivedItems),
        pendingTransfers: result.failedTransfers,
        pairedDevices: result.pairedDevices,
        syncStatus: {
          health: hasFailures ? "offline" : "idle",
          lastSyncAt: hasFailures ? this.state.syncStatus.lastSyncAt : result.syncedAt,
          message: hasFailures
            ? "Saved locally. Some peers are offline; retry pending transfers."
            : "All paired devices synced.",
        },
        statusMessage: hasFailures
          ? `Saved "${item.title}" locally; queued for offline peer(s).`
          : `Synced "${item.title}" with paired devices.`,
      });
    } catch (error) {
      const groupError = toGroupError(error);
      this.patch({
        lastError: groupError,
        syncStatus: {
          health: groupError.code === "PERMISSION_DENIED" ? "permission-denied" : "error",
          lastSyncAt: this.state.syncStatus.lastSyncAt,
          message: groupError.message,
        },
      });
    }
  }

  async syncNow(): Promise<void> {
    if (!this.state.groupId || this.state.role === "none" || this.state.unpairedNotice) return;
    try {
      const result = await this.bridge.syncNow({
        groupId: this.state.groupId,
        deviceId: this.state.deviceId,
        manualAddress: this.state.manualAddress || undefined,
      });
      const hasFailures = result.failedTransfers.length > 0;
      this.patch({
        works: this.mergeWorks(this.state.works, result.receivedItems),
        pendingTransfers: result.failedTransfers,
        pairedDevices: result.pairedDevices,
        lastError: null,
        syncStatus: {
          health: hasFailures ? "offline" : "idle",
          lastSyncAt: result.syncedAt,
          message: hasFailures
            ? "Some peers are still offline."
            : "Synced on local network.",
        },
        statusMessage: hasFailures ? "Sync partial: offline peer(s) queued." : "Sync complete.",
      });
    } catch (error) {
      const groupError = toGroupError(error);
      this.patch({
        lastError: groupError,
        syncStatus: {
          health:
            groupError.code === "PERMISSION_DENIED"
              ? "permission-denied"
              : groupError.code === "PEER_OFFLINE"
                ? "offline"
                : "error",
          lastSyncAt: this.state.syncStatus.lastSyncAt,
          message: groupError.message,
        },
      });
    }
  }

  async retryTransfer(transferId: string): Promise<void> {
    if (!this.state.groupId || this.state.role === "none" || this.state.unpairedNotice) return;
    try {
      const result = await this.bridge.retryTransfer({
        groupId: this.state.groupId,
        deviceId: this.state.deviceId,
        transferId,
      });
      this.patch({
        works: this.mergeWorks(this.state.works, result.receivedItems),
        pendingTransfers: result.failedTransfers,
        pairedDevices: result.pairedDevices,
        lastError: null,
        syncStatus: {
          health: result.failedTransfers.length > 0 ? "offline" : "idle",
          lastSyncAt: result.syncedAt,
          message:
            result.failedTransfers.length > 0
              ? "Some transfers are still waiting for offline peers."
              : "All pending transfers delivered.",
        },
        statusMessage: "Transfer retried.",
      });
    } catch (error) {
      const groupError = toGroupError(error);
      this.patch({
        lastError: groupError,
        syncStatus: {
          health: groupError.code === "PEER_OFFLINE" ? "offline" : "error",
          lastSyncAt: this.state.syncStatus.lastSyncAt,
          message: groupError.message,
        },
      });
    }
  }

  async unpairDevice(targetDeviceId: string): Promise<void> {
    if (!this.state.groupId) return;
    try {
      const result = await this.bridge.unpairDevice({
        groupId: this.state.groupId,
        actorDeviceId: this.state.deviceId,
        targetDeviceId,
      });
      if (result.unpairedSelf) {
        this.patch({
          role: "none",
          unpairedNotice: true,
          invite: null,
          pendingApprovals: [],
          pendingTransfers: [],
          pairedDevices: result.pairedDevices,
          lastError: null,
          syncStatus: {
            health: "idle",
            lastSyncAt: this.state.syncStatus.lastSyncAt,
            message: "Unpaired. New changes stopped; local copy remains usable.",
          },
          statusMessage:
            "This device is unpaired. Your existing local copy remains usable, and no new changes will sync.",
        });
      } else {
        this.patch({
          pairedDevices: result.pairedDevices,
          pendingTransfers: this.state.pendingTransfers.filter((t) => t.peerId !== targetDeviceId),
          lastError: null,
          statusMessage:
            "Peer unpaired. They can no longer send or receive new changes; their existing local copy remains on their device.",
        });
      }
    } catch (error) {
      this.patch({ lastError: toGroupError(error) });
    }
  }

  async leaveGroup(): Promise<void> {
    await this.unpairDevice(this.state.deviceId);
  }
}
