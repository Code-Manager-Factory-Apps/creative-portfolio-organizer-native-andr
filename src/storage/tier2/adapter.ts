import type { StorageBridge, StorageScope } from "../index";
import type { LogicalClock, Membership, ReplicatedEntity, ReplicatedOperation } from "./index";

const SHA256_RE = /^[0-9a-f]{64}$/i;
const MAX_BLOB_BYTES = 128 * 1024 * 1024;
function assertValidId(id: string): void {
  if (!id || id.length > 200 || id === "." || id === ".." || /[\0/\\]/.test(id)) throw new Error("Invalid identifier");
}
function assertSha256(hash: string): string {
  if (!SHA256_RE.test(hash)) throw new Error("Invalid blob SHA-256 hash");
  return hash.toLowerCase();
}

/** Thin native command client; Tier 1 records remain the source of solo portfolio data. */
export class Tier2Replication {
  constructor(private readonly scope: StorageScope, private readonly bridge: StorageBridge) {
    if (scope.portfolioKind !== "shared" || scope.tier !== 2) throw new Error("Replication requires a shared Tier 2 portfolio");
    assertValidId(scope.portfolioId);
  }
  append(operation: ReplicatedOperation): Promise<boolean> { return this.bridge.call("replication_append", { ...this.scopeArgs(), operation }); }
  catchUp(knownOperationIds: string[], limit = 500): Promise<ReplicatedOperation[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 10_000) throw new Error("Invalid catch-up limit");
    return this.bridge.call("replication_missing", { ...this.scopeArgs(), knownOperationIds, limit });
  }
  getEntity(entityId: string): Promise<ReplicatedEntity | null> {
    assertValidId(entityId);
    return this.bridge.call("replication_entity", { ...this.scopeArgs(), entityId });
  }
  updateMembership(membership: Membership): Promise<Membership> { return this.bridge.call("replication_membership", { ...this.scopeArgs(), membership }); }
  blobOffset(sha256: string): Promise<number> { return this.bridge.call("replication_blob_offset", { sha256: assertSha256(sha256) }); }
  writeBlobChunk(sha256: string, totalBytes: number, offset: number, bytes: number[]): Promise<boolean> {
    const normalized = assertSha256(sha256);
    if (!Number.isSafeInteger(totalBytes) || totalBytes < 1 || totalBytes > MAX_BLOB_BYTES || !Number.isSafeInteger(offset) || offset < 0 || !bytes.length || offset + bytes.length > totalBytes) {
      throw new Error("Invalid blob chunk bounds");
    }
    return this.bridge.call("replication_blob_chunk", { sha256: normalized, totalBytes, offset, bytes });
  }
  private scopeArgs() { return { portfolioId: this.scope.portfolioId }; }
}
export function nextClock(counter: number, deviceId: string): LogicalClock {
  if (!Number.isSafeInteger(counter) || counter < 0 || !deviceId || deviceId.length > 200) throw new Error("Invalid logical clock");
  return { counter: counter + 1, deviceId };
}
