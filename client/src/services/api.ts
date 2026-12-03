import { ApiError, request } from './socket';
import type {
  ConnectionInput,
  FileItem,
  Listing,
  Side,
  SideStatus,
  TransferSettings,
  TransferSnapshot,
} from '@/types';

const LONG = 10 * 60_000;

export const api = {
  connect: (side: Side, input: ConnectionInput) => request<SideStatus>('conn:connect', { side, ...input }, 3 * 60_000),
  test: (side: Side, input: ConnectionInput) =>
    request<{ fingerprint: string; algorithm: string; root: string }>('conn:test', { side, ...input }, 3 * 60_000),
  disconnect: (side: Side) => request<SideStatus>('conn:disconnect', { side }),
  statuses: () => request<Record<Side, SideStatus>>('conn:status'),
  respondHostKey: (requestId: string, accept: boolean) => request('hostkey:respond', { requestId, accept }),

  list: (side: Side, path: string) => request<Listing>('fs:list', { side, path }),
  stat: (side: Side, path: string) => request<FileItem>('fs:stat', { side, path }),
  mkdir: (side: Side, parent: string, name: string) => request<{ path: string }>('fs:mkdir', { side, parent, name }),
  rename: (side: Side, path: string, newName: string) => request<{ path: string }>('fs:rename', { side, path, newName }),
  remove: (side: Side, paths: string[], recursive: boolean) =>
    request<{ filesDeleted: number; foldersDeleted: number; failures: { path: string; error: { message: string } }[] }>(
      'fs:delete',
      { side, paths, recursive },
      LONG,
    ),
  chmod: (side: Side, path: string, mode: string, recursive: boolean) =>
    request<{ changed: number; failed: number; skippedLinks: number; firstError?: string }>(
      'fs:chmod',
      { side, path, mode, recursive },
      LONG,
    ),

  startTransfer: (from: Side, sources: string[], destinationDir: string, settings: TransferSettings) =>
    request<TransferSnapshot>('transfer:start', {
      from,
      to: from === 'A' ? 'B' : 'A',
      sources,
      destinationDir,
      conflict: settings.conflict,
      permissions: settings.permissions,
    }),
  cancelTransfer: (id: string) => request<{ cancelled: boolean }>('transfer:cancel', { id }),
  clearTransfers: () => request<{ removed: number }>('transfer:clear'),

  downloadTicket: (side: Side, path: string) => request<{ url: string }>('download:ticket', { side, path }),
  ping: () => request('activity:ping'),
  endSession: () => request('session:end'),
};

export type UploadConflict = 'fail' | 'overwrite' | 'rename';

/**
 * Upload a browser File. The body is the file itself: the browser streams it and the
 * server pipes it into the SFTP write stream without saving it anywhere.
 */
export async function uploadFile(opts: {
  token: string;
  side: Side;
  dir: string;
  file: File;
  conflict: UploadConflict;
  signal?: AbortSignal;
}): Promise<{ path: string }> {
  const params = new URLSearchParams({ side: opts.side, dir: opts.dir, name: opts.file.name, conflict: opts.conflict });
  const res = await fetch(`/api/upload?${params.toString()}`, {
    method: 'POST',
    headers: { 'X-Session-Token': opts.token, 'Content-Type': 'application/octet-stream' },
    body: opts.file,
    signal: opts.signal,
    cache: 'no-store',
    credentials: 'omit',
  });
  const body = (await res.json().catch(() => null)) as { path?: string; error?: { code: string; message: string } } | null;
  if (!res.ok) throw new ApiError(body?.error?.code ?? 'INTERNAL', body?.error?.message ?? `Upload failed (${res.status}).`);
  return { path: body?.path ?? '' };
}

/** Ask the server for a one-time link, then let the browser download it natively. */
export async function downloadFile(side: Side, path: string): Promise<void> {
  const { url } = await api.downloadTicket(side, path);
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener noreferrer';
  a.download = '';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
