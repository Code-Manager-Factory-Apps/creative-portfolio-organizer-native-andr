import type { MediaKind } from "../contracts";
import type { SuggestedMetadata } from "./types";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".avif", ".bmp"]);
const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".ogg", ".m4a", ".flac", ".aac", ".opus"]);
const TEXT_EXTENSIONS = new Set([".txt", ".md", ".markdown", ".poem", ".rtf"]);
const PDF_EXTENSIONS = new Set([".pdf"]);

function getExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

function stripExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(0, idx) : name;
}

function toTitleCase(raw: string): string {
  return raw
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/** Detect whether plain text looks like verse (multiple short lines or stanzas). */
export function isVerseLikeText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim());
  const nonEmpty = lines.filter((l) => l.length > 0);
  if (nonEmpty.length < 3) return false;
  const avgLen = nonEmpty.reduce((sum, l) => sum + l.length, 0) / nonEmpty.length;
  const hasBlankLineBreak = lines.some((l) => l.length === 0);
  return avgLen < 68 && (nonEmpty.length >= 4 || hasBlankLineBreak);
}

/** Classify media kind using content signals first, then MIME type and extension. */
export function detectMediaKind(
  name: string,
  mimeType?: string,
  textContent?: string,
): { kind: MediaKind; reasons: string[] } {
  const mime = (mimeType ?? "").toLowerCase();
  const ext = getExtension(name);
  const reasons: string[] = [];

  if (textContent && isVerseLikeText(textContent)) {
    reasons.push("Verse line breaks detected");
    return { kind: "text", reasons };
  }

  if (mime.startsWith("image/") || IMAGE_EXTENSIONS.has(ext)) {
    reasons.push(mime.startsWith("image/") ? `Image MIME (${mime})` : `Image extension (${ext})`);
    return { kind: "image", reasons };
  }

  if (mime.startsWith("audio/") || AUDIO_EXTENSIONS.has(ext)) {
    reasons.push(mime.startsWith("audio/") ? `Audio MIME (${mime})` : `Audio extension (${ext})`);
    return { kind: "audio", reasons };
  }

  if (mime === "application/pdf" || PDF_EXTENSIONS.has(ext)) {
    reasons.push("PDF document");
    return { kind: "pdf", reasons };
  }

  if (mime.startsWith("text/") || TEXT_EXTENSIONS.has(ext) || Boolean(textContent?.trim())) {
    reasons.push(ext ? `Text document (${ext})` : "Text content");
    return { kind: "text", reasons };
  }

  reasons.push("Unrecognized media type");
  return { kind: "other", reasons };
}

/** Derive a clean display title from markdown headings, short opening lines, or filename. */
export function inferTitle(name: string, kind: MediaKind, textContent?: string): string {
  if (kind === "text" && textContent) {
    const lines = textContent
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const first = lines[0] ?? "";
    if (first.startsWith("#")) {
      const heading = first.replace(/^#+\s*/, "").trim();
      if (heading) return heading;
    }
  }
  const base = stripExtension(name);
  const cleaned = toTitleCase(base);
  return cleaned || "Untitled piece";
}

/** Suggest a sensible collection name from kind, verse structure, and filename tokens. */
export function inferCollectionName(
  kind: MediaKind,
  name: string,
  textContent?: string,
): string {
  if (kind === "text") {
    if (textContent && isVerseLikeText(textContent)) return "Poetry";
    if (name.toLowerCase().includes("poem")) return "Poetry";
    return "Writing & Notes";
  }
  if (kind === "image") {
    const lower = name.toLowerCase();
    if (lower.includes("sketch") || lower.includes("study")) return "Visual Studies";
    return "Digital Paintings";
  }
  if (kind === "audio") return "Audio Experiments";
  if (kind === "pdf") return "Documents";
  return "Collected Works";
}

/** Build a natural 1-2 line description from observable facts and collection name. */
export function generateDescription(input: {
  title: string;
  kind: MediaKind;
  collectionName: string;
  textContent?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
}): string {
  const { title, kind, collectionName, textContent, width, height, durationSeconds } = input;

  if (kind === "audio") {
    if (typeof durationSeconds === "number" && durationSeconds > 0) {
      return `${title} is a ${formatDuration(durationSeconds)} recording from ${collectionName}.`;
    }
    return `${title} is an audio recording in ${collectionName}.`;
  }

  if (kind === "image") {
    if (width && height) {
      return `${title} (${width}×${height}) in ${collectionName}.`;
    }
    return `${title} is a visual work in ${collectionName}.`;
  }

  if (kind === "text") {
    const trimmed = (textContent ?? "").trim();
    if (trimmed) {
      const stanzas = trimmed.split(/\r?\n\s*\r?\n/).filter((s) => s.trim().length > 0);
      const lines = trimmed
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/^#+\s*/, ""))
        .filter(Boolean);
      const opening = lines.find((l) => l.toLowerCase() !== title.toLowerCase()) ?? lines[0] ?? "";
      const excerpt = opening.length > 72 ? `${opening.slice(0, 69).trimEnd()}…` : opening;
      if (isVerseLikeText(trimmed)) {
        const stanzaLabel = stanzas.length > 1 ? `${stanzas.length}-stanza poem` : "poem";
        return excerpt
          ? `A ${stanzaLabel} opening with "${excerpt}" in ${collectionName}.`
          : `A ${stanzaLabel} in ${collectionName}.`;
      }
      if (excerpt) {
        return `"${excerpt}" — from ${collectionName}.`;
      }
    }
    return `${title} in ${collectionName}.`;
  }

  if (kind === "pdf") {
    return `${title} is a document in ${collectionName}.`;
  }

  return `${title} in ${collectionName}.`;
}

/** Run full offline suggestion pipeline for an intake item. */
export function classifyIntake(input: {
  name: string;
  mimeType?: string;
  textContent?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
}): SuggestedMetadata {
  const { kind, reasons } = detectMediaKind(input.name, input.mimeType, input.textContent);
  const title = inferTitle(input.name, kind, input.textContent);
  const collectionName = inferCollectionName(kind, input.name, input.textContent);
  const description = generateDescription({
    title,
    kind,
    collectionName,
    textContent: input.textContent,
    width: input.width,
    height: input.height,
    durationSeconds: input.durationSeconds,
  });

  const confidence: SuggestedMetadata["confidence"] =
    kind === "other" ? "low" : reasons.length > 0 ? "high" : "medium";

  return {
    title,
    kind,
    collectionName,
    description,
    confidence,
    reasons,
  };
}

/** Compute a hex SHA-256 digest for deduplication across restarts. */
export async function computeSha256(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256Fallback(bytes);
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Fallback(message: Uint8Array): string {
  const bitLen = message.length * 8;
  const paddedLen = Math.ceil((message.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return Array.from(h, (word) => word.toString(16).padStart(8, "0")).join("");
}
