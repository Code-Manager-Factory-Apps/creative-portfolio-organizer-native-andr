import { describe, expect, it } from "vitest";
import type { PortableBundle, StoredRecord } from "../../src/contracts";
import { createStorageAdapter, STORAGE_APP_ID, type StorageBridge } from "../../src/storage";

function fixture() {
  const rows = new Map<string, StoredRecord>();
  const listeners = new Set<(records: StoredRecord[]) => void>();
  const bridge: StorageBridge = {
    async call<R>(command: string, args: Record<string, unknown>): Promise<R> {
      const id = String(args.id ?? "");
      if (command === "storage_list") return [...rows.values()] as R;
      if (command === "storage_get") return (rows.get(id) ?? null) as R;
      if (command === "storage_upsert") {
        const row = { id, updatedAt: new Date().toISOString(), data: args.data };
        rows.set(id, row); listeners.forEach((f) => f([row])); return row as R;
      }
      if (command === "storage_remove") return rows.delete(id) as R;
      if (command === "storage_export_bundle") return {
        schemaVersion: 1, appId: STORAGE_APP_ID, portfolioId: args.portfolioId,
        portfolioKind: args.portfolioKind, exportedAt: new Date().toISOString(), records: [...rows.values()],
      } as R;
      if (command === "storage_import_bundle") {
        const bundle = args.bundle as PortableBundle;
        if (args.mode === "replace") rows.clear();
        for (const row of bundle.records) {
          const current = rows.get(row.id);
          if (!current || row.updatedAt >= current.updatedAt) rows.set(row.id, row);
        }
        return rows.size as R;
      }
      throw new Error(`unexpected command ${command}`);
    },
    async watch(_scope, callback) { listeners.add(callback); return () => listeners.delete(callback); },
  };
  return { adapter: createStorageAdapter<{ title: string }>({ portfolioId: "solo-1", portfolioKind: "solo" }, bridge), listeners };
}

describe("SQLite adapter contract", () => {
  it("covers CRUD and scopes demo, solo and shared independently", async () => {
    const { adapter } = fixture();
    expect(adapter.tier).toBe(1);
    const row = await adapter.upsert("work-1", { title: "Blue hour" });
    expect((await adapter.get("work-1"))?.data.title).toBe("Blue hour");
    expect(await adapter.list()).toEqual([row]);
    expect(await adapter.remove("work-1")).toBe(true);
    expect(await adapter.remove("work-1")).toBe(false);
    expect(await createStorageAdapter({ portfolioId: "group-1", portfolioKind: "shared" }).tier).toBe(2);
  });

  it("notifies subscribers and stops after unsubscribe", async () => {
    const { adapter, listeners } = fixture(); const changes: StoredRecord[] = [];
    const stop = adapter.subscribe((rows) => changes.push(...rows));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await adapter.upsert("work-1", { title: "One" });
    expect(changes).toHaveLength(1);
    stop(); await adapter.upsert("work-2", { title: "Two" });
    expect(changes).toHaveLength(1); expect(listeners.size).toBe(0);
  });

  it("merges by record timestamp, replaces, and rejects invalid versions", async () => {
    const { adapter } = fixture(); await adapter.upsert("keep", { title: "Current" });
    const bundle = await adapter.exportBundle();
    const merge = { ...bundle, records: [{ id: "keep", updatedAt: "2999-01-01T00:00:00Z", data: { title: "Merged" } }, { id: "new", updatedAt: "2999-01-01T00:00:00Z", data: { title: "New" } }] };
    expect(await adapter.importBundle(merge)).toBe(2);
    expect((await adapter.get("keep"))?.data.title).toBe("Merged");
    expect(await adapter.importBundle({ ...bundle, records: [{ id: "replacement", updatedAt: new Date().toISOString(), data: { title: "Only" } }] }, "replace")).toBe(1);
    expect(await adapter.get("new")).toBeNull();
    await expect(adapter.importBundle({ ...bundle, schemaVersion: 9 as 1 })).rejects.toThrow("Unsupported bundle schema version");
  });
});
