export type Side = 'A' | 'B';
export type Endpoint = Side | 'browser';
export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'failed';
export type EntryType = 'file' | 'dir' | 'symlink' | 'other';

export interface PublicError {
  code: string;
  message: string;
}

export interface SideStatus {
  side: Side;
  state: ConnectionState;
  host?: string;
  port?: number;
  username?: string;
  root?: string;
  initialPath?: string;
  fingerprint?: string;
  algorithm?: string;
  connectedAt?: number;
  error?: PublicError;
}

export type AuthInput =
  | { type: 'password'; password: string }
  | { type: 'key'; privateKey: string; passphrase?: string };

export interface ConnectionInput {
  host: string;
  port: number;
  username: string;
  auth: AuthInput;
  rootPath?: string;
  expectedFingerprint?: string;
}

export interface FileItem {
  name: string;
  path: string;
  type: EntryType;
  targetType?: EntryType;
  size: number;
  mode: number;
  permissions: string;
  symbolic: string;
  modifiedAt: number;
  uid: number;
  gid: number;
}

export interface Listing {
  path: string;
  root: string;
  items: FileItem[];
}

export type TransferKind = 'transfer' | 'upload' | 'download';
export type TransferStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type ConflictPolicy = 'overwrite' | 'skip' | 'rename' | 'fail';
export type PermissionPolicy =
  | { strategy: 'preserve' }
  | { strategy: 'default' }
  | { strategy: 'custom'; mode: string };

export interface TransferSettings {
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
  speed: number;
  etaSeconds: number | null;
  scanning: boolean;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  error?: PublicError;
  warnings: string[];
}

export interface HostKeyPrompt {
  requestId: string;
  side: Side;
  host: string;
  port: number;
  fingerprint: string;
  algorithm: string;
  timeoutMs: number;
}

export interface SessionInfo {
  token: string;
  idleTimeoutMs: number;
  strictHostKeyChecking: boolean;
  maxUploadBytes: number;
}

export type Ack<T> = { ok: true; data: T } | { ok: false; error: PublicError };
