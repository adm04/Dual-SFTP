import type { PublicError } from '../utils/errors.js';

export type Side = 'A' | 'B';
export type Endpoint = Side | 'browser';
export type TransferKind = 'transfer' | 'upload' | 'download';
export type TransferStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type ConflictPolicy = 'overwrite' | 'skip' | 'rename' | 'fail';

export type PermissionPolicy =
  | { strategy: 'preserve' }
  | { strategy: 'default' }
  | { strategy: 'custom'; mode: number };

export interface TransferSpec {
  from: Side;
  to: Side;
  sources: string[];
  destinationDir: string;
  conflict: ConflictPolicy;
  permissions: PermissionPolicy;
}

export interface TransferSnapshot {
  id: string;
  kind: TransferKind;
  source: Endpoint;
  destination: Endpoint;
  name: string;
  destinationPath?: string;
  status: TransferStatus;
  totalBytes: number;
  transferredBytes: number;
  totalFiles: number;
  completedFiles: number;
  skippedFiles: number;
  currentFile?: string;
  /** Bytes per second, smoothed. */
  speed: number;
  etaSeconds: number | null;
  scanning: boolean;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  error?: PublicError;
  warnings: string[];
}
