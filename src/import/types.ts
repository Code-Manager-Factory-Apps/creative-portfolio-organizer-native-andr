import type { Id, MediaKind } from "../contracts";

export type IntakeStatus =
  | "queued"
  | "processing"
  | "done"
  | "failed"
  | "cancelled"
  | "duplicate";

export interface IntakePayload {
  bytes?: Uint8Array;
  textContent?: string;
  previewUrl?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
}

export interface IntakeSource {
  id: string;
  name: string;
  mimeType?: string;
  sizeBytes: number;
  relativePath?: string;
  textContent?: string;
  bytes?: Uint8Array;
  previewUrl?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  /** Optional async reader for deferred/native stream intake or fault injection in tests. */
  read?: (signal: AbortSignal) => Promise<IntakePayload>;
}

export interface SuggestedMetadata {
  title: string;
  kind: MediaKind;
  collectionName: string;
  description: string;
  confidence: "high" | "medium" | "low";
  reasons: string[];
}

export interface IntakeQueueItem {
  id: string;
  source: IntakeSource;
  status: IntakeStatus;
  progress: number;
  thumbnailUrl?: string;
  thumbnailAlt?: string;
  error?: string;
  sha256?: string;
  suggestion?: SuggestedMetadata;
  publishedPieceId?: Id;
  attempts: number;
}
