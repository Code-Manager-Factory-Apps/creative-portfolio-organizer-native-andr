/** Tier 2 deterministic operation model. Device clocks are monotonic per writer. */
export interface LogicalClock { counter: number; deviceId: string }
export type ReplicatedOperation =
  | { opId: string; portfolioId: string; entityId: string; kind: "set"; field: string; value: unknown; clock: LogicalClock }
  | { opId: string; portfolioId: string; entityId: string; kind: "delete"; clock: LogicalClock };
export interface ReplicatedEntity { id: string; fields: Record<string, unknown>; clocks: Record<string, LogicalClock>; deleted?: true; conflicts?: Record<string, unknown[]> }
export interface Membership { revision: number; ownerDeviceId: string; members: string[]; revoked: string[]; signature: string }

const cmp = (a: LogicalClock, b: LogicalClock) => a.counter - b.counter || (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0);
const canonical = (values: unknown[]) => [...values].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0));
const clone = <T>(v: T): T => structuredClone(v);

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function assertSafeField(field: string): void {
  if (!field || field.length > 200 || FORBIDDEN_KEYS.has(field)) {
    throw new Error("Invalid replicated field name");
  }
}

/** Permanent tombstones prevent stale reconnects from resurrecting deleted entities. */
export function mergeOperation(state: ReplicatedEntity | undefined, op: ReplicatedOperation): ReplicatedEntity {
  const next = state ? clone(state) : { id: op.entityId, fields: {}, clocks: {} };
  if (next.deleted) return next;
  if (op.kind === "delete") { next.deleted = true; next.fields = {}; next.clocks = {}; next.conflicts = {}; return next; }
  assertSafeField(op.field);
  const oldClock = Object.hasOwn(next.clocks, op.field) ? next.clocks[op.field] : undefined;
  const existingValue = Object.hasOwn(next.fields, op.field) ? next.fields[op.field] : undefined;
  if (oldClock && cmp(op.clock, oldClock) <= 0) {
    if (JSON.stringify(existingValue) !== JSON.stringify(op.value)) {
      next.conflicts ??= {};
      const values = Object.hasOwn(next.conflicts, op.field) ? next.conflicts[op.field] : [];
      if (!values.some((v) => JSON.stringify(v) === JSON.stringify(op.value))) next.conflicts[op.field] = canonical([...values, clone(op.value)]);
    }
    return next;
  }
  if (oldClock && JSON.stringify(existingValue) !== JSON.stringify(op.value)) {
    next.conflicts ??= {};
    const values = Object.hasOwn(next.conflicts, op.field) ? next.conflicts[op.field] : [];
    if (!values.some((v) => JSON.stringify(v) === JSON.stringify(existingValue))) next.conflicts[op.field] = canonical([...values, clone(existingValue)]);
  }
  next.fields[op.field] = clone(op.value); next.clocks[op.field] = clone(op.clock); return next;
}

export function mergeOperations(operations: ReplicatedOperation[]): Map<string, ReplicatedEntity> {
  const result = new Map<string, ReplicatedEntity>();
  for (const op of [...operations].sort((a,b) => a.opId.localeCompare(b.opId))) {
    result.set(op.entityId, mergeOperation(result.get(op.entityId), op));
  }
  return result;
}
export function mergeMembership(current: Membership | undefined, incoming: Membership): Membership {
  if (!Number.isSafeInteger(incoming.revision) || incoming.revision < 1 || !incoming.ownerDeviceId || !incoming.signature) throw new Error("Invalid membership update");
  if (current && incoming.revision <= current.revision) return current;
  if (current && incoming.ownerDeviceId !== current.ownerDeviceId) throw new Error("Membership owner cannot change");
  const members = [...new Set(incoming.members)].sort(); const revoked = [...new Set([...(current?.revoked ?? []), ...incoming.revoked])].sort();
  return { ...clone(incoming), members: members.filter((id) => !revoked.includes(id)), revoked };
}
export function missingOperations(local: Set<string>, remote: ReplicatedOperation[]): ReplicatedOperation[] { return remote.filter((op) => !local.has(op.opId)); }
