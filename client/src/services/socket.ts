import { io, type Socket } from 'socket.io-client';
import type { Ack, PublicError } from '@/types';

export class ApiError extends Error implements PublicError {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
  }
}

/**
 * One Socket.io connection per browser tab. The server ties every SFTP session to this
 * connection: when it closes, the server closes both SFTP connections and forgets them.
 */
export const socket: Socket = io({
  path: '/socket.io',
  transports: ['websocket'],
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1_000,
  reconnectionDelayMax: 8_000,
  timeout: 10_000,
});

export function request<T>(event: string, payload: unknown = {}, timeoutMs = 60_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (!socket.connected) {
      reject(new ApiError('NETWORK', 'Not connected to the DualSFTP server.'));
      return;
    }
    socket.timeout(timeoutMs).emit(event, payload, (err: Error | null, res: Ack<T>) => {
      if (err) return reject(new ApiError('TIMEOUT', 'The server did not respond in time.'));
      if (!res || typeof res !== 'object') return reject(new ApiError('INTERNAL', 'Unexpected response from the server.'));
      if (res.ok) resolve(res.data);
      else reject(new ApiError(res.error.code, res.error.message));
    });
  });
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.name === 'AbortError') return 'Cancelled.';
  return 'Something went wrong. Please try again.';
}
