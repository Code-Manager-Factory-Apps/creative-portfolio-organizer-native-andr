export type GroupRole = "none" | "owner" | "member";

export type LocalNetworkPermission = "granted" | "denied" | "prompt";

export type SyncHealth = "idle" | "syncing" | "offline" | "permission-denied" | "error";

export type DeviceConnectionStatus = "online" | "offline" | "revoked";

export interface PairedDevice {
  id: string;
  name: string;
  role: "owner" | "member";
  status: DeviceConnectionStatus;
  pairedAt: string;
  lastSeenAt: string;
  fingerprint: string;
  address?: string;
}

export interface InviteSession {
  code: string;
  expiresAt: string;
  remainingAttempts: number;
  maxAttempts: number;
  localAddress: string;
  qrPayload: string;
  active: boolean;
}

export interface PendingApproval {
  requestId: string;
  deviceId: string;
  deviceName: string;
  fingerprint: string;
  requestedAt: string;
  address: string;
}

export type TransferStatus = "queued" | "transferring" | "failed" | "completed";

export interface PendingTransfer {
  id: string;
  peerId: string;
  peerName: string;
  itemTitle: string;
  direction: "send" | "receive";
  status: TransferStatus;
  progress: number;
  errorMessage?: string;
  retryCount: number;
}

export interface SharedWorkItem {
  id: string;
  title: string;
  description: string;
  authorDeviceId: string;
  authorDeviceName: string;
  updatedAt: string;
  revision: number;
}

export type GroupErrorCode =
  | "INVALID_CODE"
  | "EXPIRED_CODE"
  | "ATTEMPTS_EXCEEDED"
  | "PERMISSION_DENIED"
  | "PEER_OFFLINE"
  | "UNPAIRED"
  | "INVALID_ADDRESS"
  | "VALIDATION_ERROR";

export interface GroupError {
  code: GroupErrorCode;
  message: string;
  recoveryAction: string;
  retryable: boolean;
}

export interface SyncStatus {
  health: SyncHealth;
  lastSyncAt: string | null;
  message: string;
}

export interface GroupState {
  deviceId: string;
  deviceName: string;
  groupId: string | null;
  groupTitle: string;
  role: GroupRole;
  unpairedNotice: boolean;
  permission: LocalNetworkPermission;
  manualAddress: string;
  invite: InviteSession | null;
  pendingApprovals: PendingApproval[];
  pairedDevices: PairedDevice[];
  pendingTransfers: PendingTransfer[];
  syncStatus: SyncStatus;
  works: SharedWorkItem[];
  lastError: GroupError | null;
  statusMessage: string;
}

export interface CreateGroupResult {
  groupId: string;
  groupTitle: string;
  ownerDevice: PairedDevice;
  localAddress: string;
}

export interface JoinRequestResult {
  status: "pending-approval";
  requestId: string;
  groupTitle: string;
  hostAddress: string;
}

export interface SyncTickResult {
  syncedAt: string;
  deliveredCount: number;
  receivedItems: SharedWorkItem[];
  failedTransfers: PendingTransfer[];
  pairedDevices: PairedDevice[];
}
