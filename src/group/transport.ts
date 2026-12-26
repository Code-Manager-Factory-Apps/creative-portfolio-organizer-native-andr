import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  CreateGroupResult,
  GroupError,
  InviteSession,
  JoinRequestResult,
  LocalNetworkPermission,
  PairedDevice,
  PendingApproval,
  PendingTransfer,
  SharedWorkItem,
  SyncTickResult,
} from "./types";

export interface GroupBridgeEvent {
  type:
    | "join.requested"
    | "join.approved"
    | "join.rejected"
    | "sync.updated"
    | "device.unpaired";
  groupId: string;
  targetDeviceId?: string;
  approvals?: PendingApproval[];
  pairedDevices?: PairedDevice[];
  items?: SharedWorkItem[];
  pendingTransfers?: PendingTransfer[];
  syncedAt?: string;
  groupTitle?: string;
}

export interface GroupSyncBridge {
  checkPermission(deviceId: string): Promise<LocalNetworkPermission>;
  requestPermission(deviceId: string): Promise<LocalNetworkPermission>;
  createGroup(input: {
    deviceId: string;
    deviceName: string;
    groupTitle: string;
  }): Promise<CreateGroupResult>;
  createInvite(input: { groupId: string; deviceId: string }): Promise<InviteSession>;
  revokeInvite(input: { groupId: string; deviceId: string }): Promise<void>;
  requestJoin(input: {
    deviceId: string;
    deviceName: string;
    code: string;
    manualAddress?: string;
  }): Promise<JoinRequestResult>;
  approveJoin(input: {
    groupId: string;
    deviceId: string;
    requestId: string;
  }): Promise<{ pairedDevices: PairedDevice[]; items: SharedWorkItem[] }>;
  rejectJoin(input: {
    groupId: string;
    deviceId: string;
    requestId: string;
  }): Promise<void>;
  pushWorks(input: {
    groupId: string;
    deviceId: string;
    items: SharedWorkItem[];
  }): Promise<SyncTickResult>;
  syncNow(input: {
    groupId: string;
    deviceId: string;
    manualAddress?: string;
  }): Promise<SyncTickResult>;
  retryTransfer(input: {
    groupId: string;
    deviceId: string;
    transferId: string;
  }): Promise<SyncTickResult>;
  unpairDevice(input: {
    groupId: string;
    actorDeviceId: string;
    targetDeviceId: string;
  }): Promise<{ pairedDevices: PairedDevice[]; unpairedSelf: boolean }>;
  subscribe(
    deviceId: string,
    listener: (event: GroupBridgeEvent) => void,
  ): Promise<() => void>;
}

export class GroupBridgeError extends Error {
  constructor(public readonly groupError: GroupError) {
    super(groupError.message);
    this.name = "GroupBridgeError";
  }
}

function isLocalIpv4(host: string): boolean {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (octets.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = octets;
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

export function isValidLocalAddress(address: string): boolean {
  const trimmed = address.trim();
  if (!trimmed) return false;
  const match = /^([^:\s]+):(\d{1,5})$/.exec(trimmed);
  if (!match) return false;
  const [, host, portText] = match;
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  if (isLocalIpv4(host)) return true;
  return /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.local$/i.test(host);
}

export function createTauriGroupBridge(): GroupSyncBridge {
  return {
    checkPermission: (deviceId) => invoke("group_check_permission", { deviceId }),
    requestPermission: (deviceId) => invoke("group_request_permission", { deviceId }),
    createGroup: (input) => invoke("group_create", input),
    createInvite: (input) => invoke("group_create_invite", input),
    revokeInvite: (input) => invoke("group_revoke_invite", input),
    requestJoin: (input) => invoke("group_request_join", input),
    approveJoin: (input) => invoke("group_approve_join", input),
    rejectJoin: (input) => invoke("group_reject_join", input),
    pushWorks: (input) => invoke("group_push_works", input),
    syncNow: (input) => invoke("group_sync_now", input),
    retryTransfer: (input) => invoke("group_retry_transfer", input),
    unpairDevice: (input) => invoke("group_unpair_device", input),
    subscribe: (deviceId, listener) =>
      listen<GroupBridgeEvent>("group://event", (event) => {
        if (!event.payload.targetDeviceId || event.payload.targetDeviceId === deviceId) {
          listener(event.payload);
        }
      }),
  };
}

interface NetworkGroup {
  id: string;
  title: string;
  ownerId: string;
  invite: (InviteSession & { failedAttempts: number }) | null;
  approvals: PendingApproval[];
  devices: Map<string, PairedDevice>;
  works: Map<string, SharedWorkItem>;
  queuedForPeer: Map<string, PendingTransfer[]>;
}

export interface InMemoryGroupNetwork {
  bridge: GroupSyncBridge;
  setDeviceOnline(deviceId: string, online: boolean): void;
  setDevicePermission(deviceId: string, permission: LocalNetworkPermission): void;
  expireInvite(groupId: string): void;
}

function makeFingerprint(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, "0").toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

function makeInviteCode(_counter: number): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += alphabet[bytes[i] & 31];
  }
  return code;
}

export function createInMemoryGroupNetwork(): InMemoryGroupNetwork {
  const groups = new Map<string, NetworkGroup>();
  const deviceOnline = new Map<string, boolean>();
  const devicePermissions = new Map<string, LocalNetworkPermission>();
  const listeners = new Map<string, Set<(event: GroupBridgeEvent) => void>>();
  let sequence = 1;

  const isOnline = (deviceId: string) => deviceOnline.get(deviceId) ?? true;
  const getPermission = (deviceId: string) => devicePermissions.get(deviceId) ?? "granted";

  const emit = (deviceId: string, event: GroupBridgeEvent) => {
    const set = listeners.get(deviceId);
    if (!set) return;
    for (const fn of set) fn(event);
  };

  const requirePermission = (deviceId: string, manualAddress?: string) => {
    if (manualAddress && manualAddress.trim().length > 0) {
      if (!isValidLocalAddress(manualAddress)) {
        throw new GroupBridgeError({
          code: "INVALID_ADDRESS",
          message: "The local network address is invalid. Use host:port such as 192.168.1.24:4821.",
          recoveryAction: "Check the host's local address on their invite card and enter it as IP:port.",
          retryable: true,
        });
      }
      return;
    }
    if (getPermission(deviceId) === "denied") {
      throw new GroupBridgeError({
        code: "PERMISSION_DENIED",
        message: "Local network access is denied on this device.",
        recoveryAction:
          "Allow Local Network access in your system settings and retry, or enter the host's local IP:port manually.",
        retryable: true,
      });
    }
  };

  const getActiveGroup = (groupId: string): NetworkGroup => {
    const group = groups.get(groupId);
    if (!group) {
      throw new GroupBridgeError({
        code: "UNPAIRED",
        message: "This shared portfolio is no longer paired on this device.",
        recoveryAction: "Ask the host for a new room code if you want to rejoin.",
        retryable: false,
      });
    }
    return group;
  };

  const assertPairedMember = (group: NetworkGroup, deviceId: string): PairedDevice => {
    const device = group.devices.get(deviceId);
    if (!device || device.status === "revoked") {
      throw new GroupBridgeError({
        code: "UNPAIRED",
        message: "This device is unpaired and can no longer send or receive group changes.",
        recoveryAction: "Your existing local copy remains usable. Ask the host for a new invite to rejoin.",
        retryable: false,
      });
    }
    return device;
  };

  const snapshotDevices = (group: NetworkGroup): PairedDevice[] =>
    Array.from(group.devices.values()).map((d) => ({
      ...d,
      status: d.status === "revoked" ? "revoked" : isOnline(d.id) ? "online" : "offline",
    }));

  const bridge: GroupSyncBridge = {
    async checkPermission(deviceId) {
      return getPermission(deviceId);
    },

    async requestPermission(deviceId) {
      const current = getPermission(deviceId);
      return current;
    },

    async createGroup({ deviceId, deviceName, groupTitle }) {
      requirePermission(deviceId);
      const cleanTitle = groupTitle.trim();
      const cleanName = deviceName.trim();
      if (!cleanTitle || !cleanName) {
        throw new GroupBridgeError({
          code: "VALIDATION_ERROR",
          message: "Group name and device name are both required.",
          recoveryAction: "Enter both a shared portfolio name and a device name.",
          retryable: true,
        });
      }
      const groupId = `grp-${sequence++}`;
      const now = new Date().toISOString();
      const localAddress = `192.168.1.${10 + sequence}:4821`;
      const ownerDevice: PairedDevice = {
        id: deviceId,
        name: cleanName,
        role: "owner",
        status: isOnline(deviceId) ? "online" : "offline",
        pairedAt: now,
        lastSeenAt: now,
        fingerprint: makeFingerprint(deviceId),
        address: localAddress,
      };
      const group: NetworkGroup = {
        id: groupId,
        title: cleanTitle,
        ownerId: deviceId,
        invite: null,
        approvals: [],
        devices: new Map([[deviceId, ownerDevice]]),
        works: new Map(),
        queuedForPeer: new Map(),
      };
      groups.set(groupId, group);
      return { groupId, groupTitle: cleanTitle, ownerDevice, localAddress };
    },

    async createInvite({ groupId, deviceId }) {
      requirePermission(deviceId);
      const group = getActiveGroup(groupId);
      const actor = assertPairedMember(group, deviceId);
      if (actor.role !== "owner") {
        throw new GroupBridgeError({
          code: "VALIDATION_ERROR",
          message: "Only the group owner can create invite codes.",
          recoveryAction: "Ask the group owner to generate an invite code.",
          retryable: false,
        });
      }
      const code = makeInviteCode(sequence++);
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      const localAddress = actor.address ?? "192.168.1.12:4821";
      const session: InviteSession & { failedAttempts: number } = {
        code,
        expiresAt,
        remainingAttempts: 3,
        maxAttempts: 3,
        localAddress,
        qrPayload: `cpo-pair://v1?code=${code}&addr=${encodeURIComponent(localAddress)}`,
        active: true,
        failedAttempts: 0,
      };
      group.invite = session;
      return { ...session };
    },

    async revokeInvite({ groupId, deviceId }) {
      const group = getActiveGroup(groupId);
      const actor = assertPairedMember(group, deviceId);
      if (actor.role !== "owner") {
        throw new GroupBridgeError({
          code: "VALIDATION_ERROR",
          message: "Only the group owner can revoke invite codes.",
          recoveryAction: "Ask the group owner to revoke the invite code.",
          retryable: false,
        });
      }
      group.invite = null;
    },

    async requestJoin({ deviceId, deviceName, code, manualAddress }) {
      requirePermission(deviceId, manualAddress);
      const cleanName = deviceName.trim();
      const cleanCode = code.trim().toUpperCase();
      if (!cleanName) {
        throw new GroupBridgeError({
          code: "VALIDATION_ERROR",
          message: "Enter a device name before joining.",
          recoveryAction: "Provide a name so the host recognizes your device.",
          retryable: true,
        });
      }
      if (!cleanCode || !/^[A-Z0-9]{6,8}$/.test(cleanCode)) {
        throw new GroupBridgeError({
          code: "INVALID_CODE",
          message: "Room codes are 6 to 8 letters or numbers.",
          recoveryAction: "Check the code on the host's invite screen and try again.",
          retryable: true,
        });
      }

      // Find any group with an active invite (or matching manual address)
      let matchedGroup: NetworkGroup | undefined;
      for (const group of groups.values()) {
        if (!group.invite || !group.invite.active) continue;
        if (manualAddress && group.invite.localAddress !== manualAddress.trim()) continue;
        if (group.invite.code === cleanCode) {
          matchedGroup = group;
          break;
        }
      }

      if (!matchedGroup) {
        // Increment attempt counter on active invites if reachable
        for (const group of groups.values()) {
          if (group.invite && group.invite.active) {
            if (manualAddress && group.invite.localAddress !== manualAddress.trim()) continue;
            group.invite.failedAttempts += 1;
            group.invite.remainingAttempts = Math.max(
              0,
              group.invite.maxAttempts - group.invite.failedAttempts,
            );
            if (group.invite.remainingAttempts === 0) {
              group.invite.active = false;
              throw new GroupBridgeError({
                code: "ATTEMPTS_EXCEEDED",
                message: "Too many incorrect room code attempts. This invite has been locked.",
                recoveryAction: "Ask the host to generate a fresh invite code.",
                retryable: false,
              });
            }
          }
        }
        throw new GroupBridgeError({
          code: "INVALID_CODE",
          message: "No active invite matched that room code on your local network.",
          recoveryAction:
            "Verify the code with the host, ensure both devices are on the same Wi-Fi/hotspot, or enter the host's local IP:port manually.",
          retryable: true,
        });
      }

      if (Date.parse(matchedGroup.invite!.expiresAt) <= Date.now()) {
        matchedGroup.invite!.active = false;
        throw new GroupBridgeError({
          code: "EXPIRED_CODE",
          message: "That room code has expired.",
          recoveryAction: "Ask the host to create a new short-lived invite code.",
          retryable: false,
        });
      }

      if (!isOnline(matchedGroup.ownerId) || !isOnline(deviceId)) {
        throw new GroupBridgeError({
          code: "PEER_OFFLINE",
          message: "The host device is currently offline or unreachable on the local network.",
          recoveryAction: "Bring both devices onto the same Wi-Fi or hotspot and tap Retry.",
          retryable: true,
        });
      }

      const requestId = `req-${sequence++}`;
      const approval: PendingApproval = {
        requestId,
        deviceId,
        deviceName: cleanName,
        fingerprint: makeFingerprint(deviceId),
        requestedAt: new Date().toISOString(),
        address: manualAddress?.trim() || `192.168.1.${40 + sequence}:4821`,
      };
      matchedGroup.approvals.push(approval);

      emit(matchedGroup.ownerId, {
        type: "join.requested",
        groupId: matchedGroup.id,
        targetDeviceId: matchedGroup.ownerId,
        approvals: [...matchedGroup.approvals],
      });

      return {
        status: "pending-approval",
        requestId,
        groupTitle: matchedGroup.title,
        hostAddress: matchedGroup.invite!.localAddress,
      };
    },

    async approveJoin({ groupId, deviceId, requestId }) {
      const group = getActiveGroup(groupId);
      const actor = assertPairedMember(group, deviceId);
      if (actor.role !== "owner") {
        throw new GroupBridgeError({
          code: "VALIDATION_ERROR",
          message: "Only the group owner can approve join requests.",
          recoveryAction: "Ask the group owner to approve the request.",
          retryable: false,
        });
      }
      const idx = group.approvals.findIndex((a) => a.requestId === requestId);
      if (idx === -1) {
        throw new GroupBridgeError({
          code: "VALIDATION_ERROR",
          message: "Join request is no longer pending.",
          recoveryAction: "Ask the peer to submit a fresh join request.",
          retryable: false,
        });
      }
      const [approval] = group.approvals.splice(idx, 1);
      const now = new Date().toISOString();
      const memberDevice: PairedDevice = {
        id: approval.deviceId,
        name: approval.deviceName,
        role: "member",
        status: isOnline(approval.deviceId) ? "online" : "offline",
        pairedAt: now,
        lastSeenAt: now,
        fingerprint: approval.fingerprint,
        address: approval.address,
      };
      group.devices.set(approval.deviceId, memberDevice);
      // Single-use code is consumed upon approval
      group.invite = null;

      const pairedDevices = snapshotDevices(group);
      const items = Array.from(group.works.values());

      emit(approval.deviceId, {
        type: "join.approved",
        groupId: group.id,
        targetDeviceId: approval.deviceId,
        groupTitle: group.title,
        pairedDevices,
        items,
        syncedAt: now,
      });

      return { pairedDevices, items };
    },

    async rejectJoin({ groupId, deviceId, requestId }) {
      const group = getActiveGroup(groupId);
      const actor = assertPairedMember(group, deviceId);
      if (actor.role !== "owner") {
        throw new GroupBridgeError({
          code: "VALIDATION_ERROR",
          message: "Only the group owner can reject join requests.",
          recoveryAction: "Ask the group owner to manage join requests.",
          retryable: false,
        });
      }
      const idx = group.approvals.findIndex((a) => a.requestId === requestId);
      if (idx !== -1) {
        const [approval] = group.approvals.splice(idx, 1);
        emit(approval.deviceId, {
          type: "join.rejected",
          groupId: group.id,
          targetDeviceId: approval.deviceId,
        });
      }
    },

    async pushWorks({ groupId, deviceId, items }) {
      requirePermission(deviceId);
      const group = getActiveGroup(groupId);
      assertPairedMember(group, deviceId);

      if (!isOnline(deviceId)) {
        const offlineTransfers: PendingTransfer[] = items.map((item) => ({
          id: `tx-${sequence++}`,
          peerId: group.ownerId,
          peerName: "Local group peers",
          itemTitle: item.title,
          direction: "send",
          status: "failed",
          progress: 0,
          errorMessage: "This device is offline. Reconnect to Wi-Fi or hotspot and retry.",
          retryCount: 0,
        }));
        const existing = group.queuedForPeer.get(deviceId) ?? [];
        group.queuedForPeer.set(deviceId, [...existing, ...offlineTransfers]);
        return {
          syncedAt: new Date().toISOString(),
          deliveredCount: 0,
          receivedItems: Array.from(group.works.values()),
          failedTransfers: group.queuedForPeer.get(deviceId) ?? [],
          pairedDevices: snapshotDevices(group),
        };
      }

      for (const item of items) {
        const existing = group.works.get(item.id);
        if (!existing || item.revision >= existing.revision) {
          group.works.set(item.id, { ...item });
        }
      }

      const now = new Date().toISOString();
      const failedTransfers: PendingTransfer[] = [];
      let deliveredCount = 0;

      for (const peer of group.devices.values()) {
        if (peer.id === deviceId || peer.status === "revoked") continue;
        if (isOnline(peer.id)) {
          peer.lastSeenAt = now;
          deliveredCount += items.length;
          emit(peer.id, {
            type: "sync.updated",
            groupId: group.id,
            targetDeviceId: peer.id,
            pairedDevices: snapshotDevices(group),
            items: Array.from(group.works.values()),
            syncedAt: now,
          });
        } else {
          for (const item of items) {
            failedTransfers.push({
              id: `tx-${sequence++}`,
              peerId: peer.id,
              peerName: peer.name,
              itemTitle: item.title,
              direction: "send",
              status: "failed",
              progress: 0,
              errorMessage: `${peer.name} is offline. Tap Retry when they are back on the local network.`,
              retryCount: 0,
            });
          }
        }
      }

      const existingQueue = group.queuedForPeer.get(deviceId) ?? [];
      group.queuedForPeer.set(deviceId, [...existingQueue, ...failedTransfers]);

      return {
        syncedAt: now,
        deliveredCount,
        receivedItems: Array.from(group.works.values()),
        failedTransfers: group.queuedForPeer.get(deviceId) ?? [],
        pairedDevices: snapshotDevices(group),
      };
    },

    async syncNow({ groupId, deviceId, manualAddress }) {
      requirePermission(deviceId, manualAddress);
      const group = getActiveGroup(groupId);
      assertPairedMember(group, deviceId);

      if (!isOnline(deviceId)) {
        throw new GroupBridgeError({
          code: "PEER_OFFLINE",
          message: "This device is currently offline.",
          recoveryAction: "Connect to the same Wi-Fi or local hotspot and tap Retry sync.",
          retryable: true,
        });
      }

      const now = new Date().toISOString();
      const queue = group.queuedForPeer.get(deviceId) ?? [];
      const remaining: PendingTransfer[] = [];
      let deliveredCount = 0;

      for (const tx of queue) {
        const peer = group.devices.get(tx.peerId);
        if (!peer || peer.status === "revoked") continue;
        if (isOnline(peer.id)) {
          peer.lastSeenAt = now;
          deliveredCount += 1;
          emit(peer.id, {
            type: "sync.updated",
            groupId: group.id,
            targetDeviceId: peer.id,
            pairedDevices: snapshotDevices(group),
            items: Array.from(group.works.values()),
            syncedAt: now,
          });
        } else {
          remaining.push({
            ...tx,
            status: "failed",
            retryCount: tx.retryCount + 1,
            errorMessage: `${peer.name} is still offline. Try again when reachable.`,
          });
        }
      }
      group.queuedForPeer.set(deviceId, remaining);

      const activePeers = Array.from(group.devices.values()).filter(
        (d) => d.id !== deviceId && d.status !== "revoked",
      );
      if (activePeers.length > 0 && activePeers.every((p) => !isOnline(p.id))) {
        return {
          syncedAt: now,
          deliveredCount,
          receivedItems: Array.from(group.works.values()),
          failedTransfers: remaining,
          pairedDevices: snapshotDevices(group),
        };
      }

      return {
        syncedAt: now,
        deliveredCount,
        receivedItems: Array.from(group.works.values()),
        failedTransfers: remaining,
        pairedDevices: snapshotDevices(group),
      };
    },

    async retryTransfer({ groupId, deviceId, transferId }) {
      requirePermission(deviceId);
      const group = getActiveGroup(groupId);
      assertPairedMember(group, deviceId);

      const queue = group.queuedForPeer.get(deviceId) ?? [];
      const target = queue.find((t) => t.id === transferId);
      if (!target) {
        return bridge.syncNow({ groupId, deviceId });
      }
      const peer = group.devices.get(target.peerId);
      if (!peer || peer.status === "revoked") {
        group.queuedForPeer.set(
          deviceId,
          queue.filter((t) => t.id !== transferId),
        );
        return bridge.syncNow({ groupId, deviceId });
      }
      if (!isOnline(deviceId) || !isOnline(peer.id)) {
        const updated = queue.map((t) =>
          t.id === transferId
            ? {
                ...t,
                status: "failed" as const,
                retryCount: t.retryCount + 1,
                errorMessage: `${peer.name} is still offline. Reconnect on the same Wi-Fi/hotspot and retry.`,
              }
            : t,
        );
        group.queuedForPeer.set(deviceId, updated);
        throw new GroupBridgeError({
          code: "PEER_OFFLINE",
          message: `${peer.name} is still offline on the local network.`,
          recoveryAction: "Ensure both devices are awake on the same Wi-Fi or hotspot, then tap Retry.",
          retryable: true,
        });
      }

      const now = new Date().toISOString();
      peer.lastSeenAt = now;
      const remaining = queue.filter((t) => t.id !== transferId);
      group.queuedForPeer.set(deviceId, remaining);

      emit(peer.id, {
        type: "sync.updated",
        groupId: group.id,
        targetDeviceId: peer.id,
        pairedDevices: snapshotDevices(group),
        items: Array.from(group.works.values()),
        syncedAt: now,
      });

      return {
        syncedAt: now,
        deliveredCount: 1,
        receivedItems: Array.from(group.works.values()),
        failedTransfers: remaining,
        pairedDevices: snapshotDevices(group),
      };
    },

    async unpairDevice({ groupId, actorDeviceId, targetDeviceId }) {
      const group = getActiveGroup(groupId);
      const actor = assertPairedMember(group, actorDeviceId);
      if (actorDeviceId !== targetDeviceId && actor.role !== "owner") {
        throw new GroupBridgeError({
          code: "VALIDATION_ERROR",
          message: "Only the group owner can unpair other devices.",
          recoveryAction: "You can still unpair your own device at any time.",
          retryable: false,
        });
      }
      const target = group.devices.get(targetDeviceId);
      if (target) {
        target.status = "revoked";
      }
      group.queuedForPeer.delete(targetDeviceId);

      const pairedDevices = snapshotDevices(group);
      emit(targetDeviceId, {
        type: "device.unpaired",
        groupId: group.id,
        targetDeviceId,
        pairedDevices,
      });
      for (const peer of group.devices.values()) {
        if (peer.id !== targetDeviceId && peer.status !== "revoked") {
          emit(peer.id, {
            type: "sync.updated",
            groupId: group.id,
            targetDeviceId: peer.id,
            pairedDevices,
          });
        }
      }

      return {
        pairedDevices,
        unpairedSelf: actorDeviceId === targetDeviceId,
      };
    },

    async subscribe(deviceId, listener) {
      let set = listeners.get(deviceId);
      if (!set) {
        set = new Set();
        listeners.set(deviceId, set);
      }
      set.add(listener);
      return () => {
        set?.delete(listener);
      };
    },
  };

  return {
    bridge,
    setDeviceOnline(deviceId, online) {
      deviceOnline.set(deviceId, online);
    },
    setDevicePermission(deviceId, permission) {
      devicePermissions.set(deviceId, permission);
    },
    expireInvite(groupId) {
      const group = groups.get(groupId);
      if (group?.invite) {
        group.invite.expiresAt = new Date(Date.now() - 1000).toISOString();
      }
    },
  };
}
