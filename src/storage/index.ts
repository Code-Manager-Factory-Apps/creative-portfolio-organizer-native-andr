import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ChangeListener, PortfolioKind, PortableBundle, StorageAdapter, StoredRecord } from "../contracts";

export const STORAGE_SCHEMA_VERSION = 1 as const;
export const STORAGE_APP_ID = "creative-portfolio-organizer";

export interface StorageScope { portfolioId: string; portfolioKind: PortfolioKind; tier?: 1 | 2 }
export interface StorageBridge {
  call<R>(command: string, args: Record<string, unknown>): Promise<R>;
  watch?(scope: StorageScope, callback: (records: StoredRecord[]) => void): Promise<() => void>;
}

const nativeBridge: StorageBridge = {
  call: (command, args) => invoke(command, args),
  watch: async (scope, callback) => listen<{ portfolioId: string; records: StoredRecord[] }>("storage://changed", (event) => {
    if (event.payload.portfolioId === scope.portfolioId) callback(event.payload.records);
  }),
};

function validId(id: string): void {
  if (!id || id.length > 200 || id === "." || id === ".." || /[\0/\\]/.test(id)) throw new Error("Invalid record id");
}

export class SqliteStorageAdapter<T = Record<string, unknown>> implements StorageAdapter<T> {
  readonly tier: 1 | 2;
  readonly portfolioId: string;
  readonly portfolioKind: PortfolioKind;
  private readonly listeners = new Set<ChangeListener<T>>();
  private stopNative?: () => void;

  constructor(scope: StorageScope, private readonly bridge: StorageBridge = nativeBridge) {
    if (!scope.portfolioId || scope.portfolioId.length > 200 || scope.portfolioId === "." || scope.portfolioId === ".." || /[\0/\\]/.test(scope.portfolioId)) {
      throw new Error("Invalid portfolio scope");
    }
    this.portfolioId = scope.portfolioId;
    this.portfolioKind = scope.portfolioKind;
    this.tier = scope.tier ?? (scope.portfolioKind === "shared" ? 2 : 1);
  }

  private args(extra: Record<string, unknown> = {}) {
    return { portfolioId: this.portfolioId, portfolioKind: this.portfolioKind, ...extra };
  }
  list(): Promise<StoredRecord<T>[]> { return this.bridge.call("storage_list", this.args()); }
  get(id: string): Promise<StoredRecord<T> | null> { validId(id); return this.bridge.call("storage_get", this.args({ id })); }
  async upsert(id: string, data: T): Promise<StoredRecord<T>> {
    validId(id);
    return this.bridge.call("storage_upsert", this.args({ id, data }));
  }
  remove(id: string): Promise<boolean> { validId(id); return this.bridge.call("storage_remove", this.args({ id })); }

  subscribe(listener: ChangeListener<T>): () => void {
    this.listeners.add(listener);
    if (!this.stopNative && this.bridge.watch) {
      void this.bridge.watch(this, (records) => {
        for (const current of this.listeners) current(records as StoredRecord<T>[]);
      }).then((stop) => {
        if (!this.listeners.size) stop();
        else this.stopNative = stop;
      });
    }
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) { this.stopNative?.(); this.stopNative = undefined; }
    };
  }

  async exportBundle(): Promise<PortableBundle<T>> {
    const bundle = await this.bridge.call<PortableBundle<T>>("storage_export_bundle", this.args({ appId: STORAGE_APP_ID }));
    assertBundle(bundle, this);
    return bundle;
  }

  async importBundle(bundle: PortableBundle<T>, mode: "merge" | "replace" = "merge"): Promise<number> {
    assertBundle(bundle, this);
    if (mode !== "merge" && mode !== "replace") throw new Error("Invalid import mode");
    return this.bridge.call("storage_import_bundle", this.args({ bundle, mode, appId: STORAGE_APP_ID }));
  }
}

export function createStorageAdapter<T = Record<string, unknown>>(scope: StorageScope, bridge?: StorageBridge): StorageAdapter<T> {
  return new SqliteStorageAdapter<T>(scope, bridge);
}

export function assertBundle<T>(bundle: PortableBundle<T>, scope: Pick<StorageScope, "portfolioId" | "portfolioKind">): void {
  if (!bundle || bundle.schemaVersion !== STORAGE_SCHEMA_VERSION) throw new Error("Unsupported bundle schema version");
  if (bundle.appId !== STORAGE_APP_ID) throw new Error("Bundle belongs to another app");
  if (bundle.portfolioId !== scope.portfolioId || bundle.portfolioKind !== scope.portfolioKind) throw new Error("Bundle portfolio scope mismatch");
  if (!Array.isArray(bundle.records) || bundle.records.length > 100_000) throw new Error("Invalid bundle records");
  const seen = new Set<string>();
  for (const record of bundle.records) {
    validId(record.id);
    if (seen.has(record.id) || !record.updatedAt || !Number.isFinite(Date.parse(record.updatedAt))) throw new Error("Invalid bundle record");
    seen.add(record.id);
  }
}
