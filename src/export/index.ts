import { renderShowcase } from "../showcase/renderer";
import { SHOWCASE_CSS } from "../showcase/styles";
import type { AssetHandle, PublicSnapshot } from "../contracts";
import type { ResolvedAsset } from "../showcase/types";

export const MAX_SHOWCASE_BYTES = 100 * 1024 * 1024;
export interface ExportProgress { phase: "assets" | "render" | "ready"; completed: number; total: number; bytes: number }
export interface ExportAsset extends ResolvedAsset { bytes: Uint8Array }
export type ExportAssetResolver = (handle: AssetHandle) => Promise<ExportAsset | null>;

const SAFE_EXPORT_MEDIA_RE =
  /^(?:image\/(?:png|jpeg|jpg|webp|gif|avif|svg\+xml)|audio\/(?:wav|x-wav|mpeg|mp3|ogg|webm|aac|flac|mp4)|text\/(?:plain|markdown)|application\/pdf)$/i;
const safeMediaType = (mediaType: string): string => {
  const normalized = mediaType.split(";")[0]?.trim().toLowerCase() ?? "";
  return SAFE_EXPORT_MEDIA_RE.test(normalized) ? normalized : "application/octet-stream";
};
const toDataUrl = (asset: ExportAsset) => `data:${safeMediaType(asset.mediaType)};base64,${bytesToBase64(asset.bytes)}`;
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const stride = 0x8000;
  for (let i = 0; i < bytes.length; i += stride) binary += String.fromCharCode(...bytes.subarray(i, i + stride));
  return btoa(binary);
}

/** Creates one offline HTML file from the same renderer used by the in-app showcase. */
export async function createPortableShowcase(
  snapshot: PublicSnapshot,
  resolveAsset: ExportAssetResolver,
  options: { signal?: AbortSignal; onProgress?: (progress: ExportProgress) => void; maxBytes?: number } = {},
): Promise<Blob> {
  const handles = new Set<AssetHandle>();
  if (snapshot.portfolio.cover) handles.add(snapshot.portfolio.cover);
  for (const collection of snapshot.collections) for (const piece of collection.pieces) for (const handle of piece.assets) handles.add(handle);
  const resolved = new Map<AssetHandle, ExportAsset>();
  let bytes = 0;
  let completed = 0;
  const limit = options.maxBytes ?? MAX_SHOWCASE_BYTES;
  for (const handle of handles) {
    if (options.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
    const asset = await resolveAsset(handle);
    completed++;
    if (asset) {
      bytes += asset.bytes.byteLength;
      if (bytes > limit) throw new Error("This showcase is larger than the 100 MB export limit.");
      resolved.set(handle, asset);
    }
    options.onProgress?.({ phase: "assets", completed, total: handles.size, bytes });
  }
  options.onProgress?.({ phase: "render", completed: 0, total: 1, bytes });
  const host = document.createElement("main");
  const dataAssets = new Map<AssetHandle, string>();
  for (const [handle, asset] of resolved) dataAssets.set(handle, toDataUrl(asset));
  const controller = renderShowcase(host, {
    snapshot,
    resolveAsset: (handle) => {
      const asset = resolved.get(handle);
      if (!asset) return null;
      return { ...asset, url: dataAssets.get(handle)!, release: undefined };
    },
    presentationMode: true,
  });
  for (let attempt = 0; attempt < 100 && !host.querySelector(".sc-works"); attempt++) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (options.signal?.aborted) { controller.unmount(); throw new DOMException("Export cancelled", "AbortError"); }
  }
  const root = host.firstElementChild;
  controller.unmount();
  if (!root) throw new Error("Could not render portfolio showcase.");

  // Add portable detail panels for every piece; the shared renderer supplies the visual cards and layout.
  const pieces = snapshot.collections.flatMap((collection) => collection.pieces.map((piece) => ({ piece, collection })));
  const details = document.createElement("div");
  details.className = "portable-details";
  for (const { piece, collection } of pieces) {
    const detail = document.createElement("article");
    detail.className = "portable-detail";
    detail.dataset.pieceId = piece.id;
    const title = document.createElement("h2"); title.textContent = piece.title;
    const collectionLabel = document.createElement("p"); collectionLabel.textContent = collection.title;
    const description = document.createElement("p"); description.textContent = piece.description;
    detail.append(collectionLabel, title, description);
    const asset = piece.assets.map((handle) => resolved.get(handle)).find(Boolean);
    if (asset && piece.kind === "image") {
      const img = document.createElement("img"); img.src = dataAssets.get(piece.assets.find((h) => resolved.get(h))!)!; img.alt = asset.alt ?? piece.title; img.className = "portable-image";
      img.dataset.lightbox = "true"; detail.append(img);
    } else if (asset && piece.kind === "audio") {
      const audio = document.createElement("audio"); audio.controls = true; audio.preload = "metadata"; audio.src = dataAssets.get(piece.assets.find((h) => resolved.get(h))!)!; detail.append(audio);
    } else if (asset?.pdfPages?.length) {
      for (const page of asset.pdfPages) {
        const pageEl = document.createElement("section"); pageEl.className = "portable-pdf-page";
        if (page.imageUrl?.startsWith("data:image/")) { const image = document.createElement("img"); image.src = page.imageUrl; image.alt = `${piece.title}, page ${page.pageNumber}`; pageEl.append(image); }
        if (page.text) { const text = document.createElement("p"); text.textContent = page.text; pageEl.append(text); }
        detail.append(pageEl);
      }
    } else if (asset?.textContent) {
      const text = document.createElement("pre"); text.textContent = asset.textContent; detail.append(text);
    }
    details.append(detail);
  }
  root.appendChild(details);
  const style = `<style>${SHOWCASE_CSS}\n.portable-details{max-width:1120px;margin:2rem auto}.portable-detail{padding:1.5rem 0;border-top:1px solid var(--sc-hairline)}.portable-detail img{max-width:100%;height:auto}.portable-detail audio{width:min(100%,36rem)}.portable-detail pre{white-space:pre-wrap;font:inherit}.portable-pdf-page{margin:1rem 0;padding:1rem;background:var(--sc-paper-elevated)}.portable-pdf-page img{display:block;margin:auto;max-height:90vh}.portable-image{cursor:zoom-in}dialog.portable-lightbox{max-width:95vw;max-height:95vh;border:0;background:#111;color:white;padding:1rem}dialog.portable-lightbox img{max-width:88vw;max-height:82vh;object-fit:contain}dialog.portable-lightbox button{float:right}</style>`;
  const script = `<script>(()=>{const d=document.createElement('dialog');d.className='portable-lightbox';const b=document.createElement('button');b.type='button';b.setAttribute('aria-label','Close image');b.textContent='Close';const i=document.createElement('img');i.alt='';d.append(b,i);document.body.append(d);b.onclick=()=>d.close();document.addEventListener('click',e=>{const t=e.target;if(t instanceof HTMLImageElement&&t.dataset.lightbox&&t.src.startsWith('data:image/')){i.src=t.src;i.alt=t.alt;d.showModal()}});d.addEventListener('click',e=>{if(e.target===d)d.close()})})();</script>`;
  const titleEl = document.createElement("title");
  titleEl.textContent = snapshot.portfolio.title;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline';">${titleEl.outerHTML}${style}</head><body>${root.outerHTML}${script}</body></html>`;
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  if (blob.size + bytes > limit) throw new Error("This showcase is larger than the 100 MB export limit.");
  options.onProgress?.({ phase: "ready", completed: handles.size, total: handles.size, bytes: blob.size });
  return blob;
}

export interface NativeExportBridge {
  save(name: string, chunks: number[][]): Promise<string>;
  share(name: string, chunks: number[][]): Promise<void>;
  cancel(): Promise<void>;
}
export function createNativeExportBridge(): NativeExportBridge {
  return {
    save: (name, chunks) => invoke<string>("showcase_save", { name, chunks }),
    share: (name, chunks) => invoke<void>("showcase_share", { name, chunks }),
    cancel: () => invoke<void>("showcase_cancel", {}),
  };
}
async function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
  return tauriInvoke<T>(command, args);
}
export async function blobToChunks(blob: Blob): Promise<number[][]> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunks: number[][] = [];
  for (let offset = 0; offset < bytes.length; offset += 64 * 1024) chunks.push(Array.from(bytes.subarray(offset, offset + 64 * 1024)));
  return chunks;
}

/** Uses the operating system share sheet where the platform exposes Web Share; otherwise saves locally. */
export async function sharePortableShowcase(blob: Blob, title: string, bridge = createNativeExportBridge()): Promise<"shared" | "saved" | "cancelled"> {
  const file = new File([blob], safeFilename(title), { type: "text/html" });
  if (typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    try {
      await navigator.share({ title, files: [file] });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") { await bridge.cancel(); return "cancelled"; }
      throw error;
    }
  }
  await bridge.save(file.name, await blobToChunks(blob));
  return "saved";
}
export function safeFilename(title: string): string {
  const stem = title.normalize("NFKC").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim().replace(/\s+/g, " ").slice(0, 80) || "Portfolio";
  return `${stem}.html`;
}
