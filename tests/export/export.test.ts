// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createPortableShowcase, safeFilename } from "../../src/export";
import type { AssetHandle, PublicSnapshot } from "../../src/contracts";
import type { ExportAsset } from "../../src/export";

const snapshot = (layout: PublicSnapshot["portfolio"]["layout"]): PublicSnapshot => ({
  snapshotVersion: 1,
  portfolio: { title: "Field Notes", about: "Selected pieces", layout, colorMode: "light", accent: "#a84f38" },
  collections: [{ id: "c" as never, title: "Works", description: "", pieces: [
    { id: "image" as never, title: "Study", kind: "image", description: "Ink on paper", position: 0, assets: ["asset:image" as AssetHandle] },
    { id: "audio" as never, title: "Rain", kind: "audio", description: "A field recording", position: 1, assets: ["asset:audio" as AssetHandle] },
    { id: "poem" as never, title: "Tide", kind: "text", description: "A poem", position: 2, assets: ["asset:text" as AssetHandle] },
  ] }],
});
const resolver = async (handle: AssetHandle): Promise<ExportAsset> => {
  const bytes = new TextEncoder().encode(handle);
  return { bytes, url: "asset://private", mediaType: handle.endsWith("image") ? "image/png" : handle.endsWith("audio") ? "audio/wav" : "text/plain", textContent: handle.endsWith("text") ? "Water returns\nunder the door" : undefined };
};

describe("portable showcase", () => {
  it.each(["editorial", "gallery-grid", "minimal-list", "cinematic"] as const)("embeds all works for %s", async (layout) => {
    const blob = await createPortableShowcase(snapshot(layout), resolver);
    const html = await blob.text();
    expect(html).toContain(`data-layout="${layout}"`);
    expect(html).toContain("data:image/png;base64,");
    expect(html).toContain("data:audio/wav;base64,");
    expect(html).toContain("Water returns");
    expect(html).toContain("portable-lightbox");
    expect(html).not.toContain("asset://private");
    expect(html).toContain("default-src 'none'");
  });
  it("rejects canceled and oversized exports and creates safe filenames", async () => {
    const abort = new AbortController(); abort.abort();
    await expect(createPortableShowcase(snapshot("editorial"), resolver, { signal: abort.signal })).rejects.toMatchObject({ name: "AbortError" });
    await expect(createPortableShowcase(snapshot("editorial"), resolver, { maxBytes: 2 })).rejects.toThrow(/100 MB/);
    expect(safeFilename("A / Portfolio")).toBe("A Portfolio.html");
  });
  it("safely serializes hostile titles without breaking out of the title tag", async () => {
    const hostile = snapshot("editorial");
    hostile.portfolio.title = "</title><script>alert(1)</script>";
    const blob = await createPortableShowcase(hostile, resolver);
    const html = await blob.text();
    expect(html).toContain("<title>&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>");
    expect(html).not.toContain("<script>alert(1)</script>");
  });
});
