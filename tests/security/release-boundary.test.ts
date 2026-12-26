import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
function filesUnder(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : path.endsWith(".ts") ? [path] : [];
  });
}

describe("release security boundary", () => {
  it("keeps production UI code away from dynamic code execution and raw HTML sinks", () => {
    for (const file of filesUnder("src")) {
      const source = readFileSync(join(root, file), "utf8");
      expect(source, file).not.toMatch(/\beval\s*\(/);
      expect(source, file).not.toMatch(/\.innerHTML\s*=/);
      expect(source, file).not.toMatch(/dangerouslySetInnerHTML/);
    }
  });

  it("limits Tauri capabilities to the main window core defaults and network to local IPC", () => {
    const capabilities = JSON.parse(readFileSync(join(root, "src-tauri/capabilities/default.json"), "utf8"));
    expect(capabilities.windows).toEqual(["main"]);
    expect(capabilities.permissions).toEqual(["core:default"]);

    const config = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8"));
    const csp: string = config.app.security.csp;
    const connect = csp.split(";").map((part) => part.trim()).find((part) => part.startsWith("connect-src "));
    expect(connect).toBe("connect-src ipc: http://ipc.localhost");
    expect(csp).toContain("script-src 'self'");
  });

  it("uses bound SQL values in the native storage and replication modules", () => {
    for (const file of ["src-tauri/src/store/mod.rs", "src-tauri/src/replication/mod.rs"]) {
      const source = readFileSync(join(root, file), "utf8");
      expect(source, file).toContain("params!");
      expect(source, file).not.toMatch(/format!\s*\(\s*\"(?:SELECT|INSERT|UPDATE|DELETE)/i);
    }
  });

  it("avoids predictable std::env::temp_dir() paths in native Rust sources", () => {
    for (const file of [
      "src-tauri/src/export/mod.rs",
      "src-tauri/src/replication/mod.rs",
      "src-tauri/src/store/mod.rs",
    ]) {
      const source = readFileSync(join(root, file), "utf8");
      expect(source, file).not.toContain("env::temp_dir()");
    }
  });
});
