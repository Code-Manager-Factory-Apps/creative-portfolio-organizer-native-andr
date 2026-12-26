import { classifyIntake, computeSha256 } from "./classify";
import type { IntakePayload, IntakeQueueItem, IntakeSource } from "./types";

const MAX_INTAKE_BYTES = 250 * 1024 * 1024; // 250 MiB safety bound per file
const DEFAULT_CONCURRENCY = 2;

export type QueueListener = (items: IntakeQueueItem[]) => void;

export interface ImportQueueOptions {
  concurrency?: number;
  hasKnownHash?: (sha256: string) => boolean;
  onItemReady?: (item: IntakeQueueItem) => void;
}

function randomToken(bytes = 6): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

function isSafeFilename(name: string): boolean {
  if (!name || name.includes("\0") || name === "." || name === "..") return false;
  if (/[/\\]/.test(name) || /^[A-Za-z]:/.test(name)) return false;
  return true;
}

function isSafeRelativePath(path: string): boolean {
  if (!path || path.includes("\0")) return false;
  if (path.startsWith("/") || path.startsWith("\\") || /^[A-Za-z]:/.test(path)) return false;
  const segments = path.split(/[/\\]/);
  return !segments.some((seg) => seg === "..");
}

function isTextLikeFile(file: File): boolean {
  if (file.type.startsWith("text/")) return true;
  const lower = file.name.toLowerCase();
  return lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".markdown") || lower.endsWith(".poem");
}

/** Convert a browser File (from picker, folder input, or drop) into an IntakeSource. */
export function fileToIntakeSource(file: File, index = 0): IntakeSource {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  const id = `src-${Date.now()}-${index}-${randomToken(4)}`;

  return {
    id,
    name: file.name,
    mimeType: file.type || undefined,
    sizeBytes: file.size,
    relativePath: rel || undefined,
    read: async (signal: AbortSignal): Promise<IntakePayload> => {
      if (signal.aborted) {
        throw new DOMException("Import cancelled", "AbortError");
      }
      const buffer = await file.arrayBuffer();
      if (signal.aborted) {
        throw new DOMException("Import cancelled", "AbortError");
      }
      const bytes = new Uint8Array(buffer);
      let textContent: string | undefined;
      if (isTextLikeFile(file)) {
        textContent = new TextDecoder().decode(bytes);
      }
      let previewUrl: string | undefined;
      if (
        (file.type.startsWith("image/") || file.type.startsWith("audio/")) &&
        typeof URL !== "undefined" &&
        typeof URL.createObjectURL === "function"
      ) {
        previewUrl = URL.createObjectURL(file);
      }
      return { bytes, textContent, previewUrl };
    },
  };
}

/** Managed intake queue with thumbnail tracking, deduplication, retry, and cancellation. */
export class ImportQueue {
  private items: IntakeQueueItem[] = [];
  private listeners = new Set<QueueListener>();
  private controllers = new Map<string, AbortController>();
  private sessionHashes = new Set<string>();
  private activeCount = 0;
  private concurrency: number;
  private hasKnownHash?: (sha256: string) => boolean;
  private onItemReady?: (item: IntakeQueueItem) => void;
  private idleResolvers: Array<() => void> = [];

  constructor(options: ImportQueueOptions = {}) {
    this.concurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY);
    this.hasKnownHash = options.hasKnownHash;
    this.onItemReady = options.onItemReady;
  }

  getItems(): IntakeQueueItem[] {
    return this.items.map((item) => ({ ...item }));
  }

  subscribe(listener: QueueListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Wait until all queued and processing items have settled. */
  whenIdle(): Promise<void> {
    const hasPending = this.items.some((i) => i.status === "queued" || i.status === "processing");
    if (!hasPending && this.activeCount === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  enqueueFiles(files: FileList | File[]): IntakeQueueItem[] {
    const list = Array.from(files);
    const sources = list.map((file, idx) => fileToIntakeSource(file, idx));
    return this.enqueueSources(sources);
  }

  enqueueSources(sources: IntakeSource[]): IntakeQueueItem[] {
    const added: IntakeQueueItem[] = sources.map((source) => ({
      id: `q-${source.id}`,
      source,
      status: "queued",
      progress: 0,
      thumbnailUrl: source.previewUrl,
      thumbnailAlt: source.name,
      attempts: 0,
    }));

    this.items = [...this.items, ...added];
    this.emit();
    this.pump();
    return added.map((item) => ({ ...item }));
  }

  retry(itemId: string): boolean {
    const existing = this.items.find((i) => i.id === itemId);
    if (!existing || (existing.status !== "failed" && existing.status !== "cancelled")) {
      return false;
    }
    this.updateItem(itemId, {
      status: "queued",
      progress: 0,
      error: undefined,
    });
    this.pump();
    return true;
  }

  cancel(itemId: string): boolean {
    const existing = this.items.find((i) => i.id === itemId);
    if (!existing) return false;
    if (existing.status !== "queued" && existing.status !== "processing") {
      return false;
    }

    const controller = this.controllers.get(itemId);
    if (controller) {
      controller.abort();
      this.controllers.delete(itemId);
    }

    this.updateItem(itemId, {
      status: "cancelled",
      error: "Cancelled by user.",
    });
    this.checkIdle();
    return true;
  }

  cancelAll(): void {
    for (const item of this.items) {
      if (item.status === "queued" || item.status === "processing") {
        this.cancel(item.id);
      }
    }
  }

  clearCompleted(): void {
    this.items = this.items.filter(
      (i) => i.status === "queued" || i.status === "processing" || i.status === "failed",
    );
    this.emit();
  }

  private emit(): void {
    const snapshot = this.getItems();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  private updateItem(itemId: string, patch: Partial<IntakeQueueItem>): void {
    this.items = this.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item));
    this.emit();
  }

  private pump(): void {
    while (this.activeCount < this.concurrency) {
      const next = this.items.find((i) => i.status === "queued");
      if (!next) break;
      this.activeCount += 1;
      void this.processItem(next.id);
    }
    this.checkIdle();
  }

  private checkIdle(): void {
    const hasPending = this.items.some((i) => i.status === "queued" || i.status === "processing");
    if (!hasPending && this.activeCount === 0 && this.idleResolvers.length > 0) {
      const resolvers = this.idleResolvers.splice(0);
      for (const resolve of resolvers) resolve();
    }
  }

  private async processItem(itemId: string): Promise<void> {
    const current = this.items.find((i) => i.id === itemId);
    if (!current || current.status !== "queued") {
      this.activeCount = Math.max(0, this.activeCount - 1);
      this.checkIdle();
      return;
    }

    const controller = new AbortController();
    this.controllers.set(itemId, controller);

    this.updateItem(itemId, {
      status: "processing",
      progress: 20,
      attempts: current.attempts + 1,
      error: undefined,
    });

    try {
      const src = current.source;
      if (!isSafeFilename(src.name) || (src.relativePath && !isSafeRelativePath(src.relativePath))) {
        throw new Error("Rejected unsafe file path.");
      }
      if (src.sizeBytes > MAX_INTAKE_BYTES) {
        throw new Error("File exceeds the 250 MB intake limit.");
      }

      const payload: IntakePayload = src.read
        ? await src.read(controller.signal)
        : {
            bytes: src.bytes,
            textContent: src.textContent,
            previewUrl: src.previewUrl,
            width: src.width,
            height: src.height,
            durationSeconds: src.durationSeconds,
          };

      if (controller.signal.aborted) {
        return;
      }

      this.updateItem(itemId, { progress: 65 });

      const textContent = payload.textContent ?? src.textContent;
      const hashInput =
        payload.bytes ??
        (textContent !== undefined ? textContent : `${src.name}:${src.sizeBytes}:${src.mimeType ?? ""}`);
      const sha256 = await computeSha256(hashInput);

      if (controller.signal.aborted) {
        return;
      }

      const isDuplicate =
        this.sessionHashes.has(sha256) || Boolean(this.hasKnownHash && this.hasKnownHash(sha256));

      if (isDuplicate) {
        this.updateItem(itemId, {
          status: "duplicate",
          progress: 100,
          sha256,
          error: "Already in your portfolio (matching content hash).",
        });
        return;
      }

      const suggestion = classifyIntake({
        name: src.name,
        mimeType: src.mimeType,
        textContent,
        width: payload.width ?? src.width,
        height: payload.height ?? src.height,
        durationSeconds: payload.durationSeconds ?? src.durationSeconds,
      });

      const resolvedSource: IntakeSource = {
        ...src,
        bytes: payload.bytes ?? src.bytes,
        textContent,
        previewUrl: payload.previewUrl ?? src.previewUrl,
        width: payload.width ?? src.width,
        height: payload.height ?? src.height,
        durationSeconds: payload.durationSeconds ?? src.durationSeconds,
      };

      this.sessionHashes.add(sha256);

      const completedItem: IntakeQueueItem = {
        ...current,
        source: resolvedSource,
        status: "done",
        progress: 100,
        thumbnailUrl: resolvedSource.previewUrl,
        thumbnailAlt: suggestion.title,
        sha256,
        suggestion,
        attempts: current.attempts + 1,
      };

      this.items = this.items.map((i) => (i.id === itemId ? completedItem : i));
      if (this.onItemReady) {
        this.onItemReady(completedItem);
      }
      this.emit();
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        this.updateItem(itemId, {
          status: "cancelled",
          error: "Cancelled by user.",
        });
      } else {
        const message = err instanceof Error ? err.message : "Failed to import file.";
        this.updateItem(itemId, {
          status: "failed",
          progress: 0,
          error: message,
        });
      }
    } finally {
      this.controllers.delete(itemId);
      this.activeCount = Math.max(0, this.activeCount - 1);
      this.pump();
    }
  }
}
