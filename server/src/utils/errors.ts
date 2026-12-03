export type ErrorCode =
  | 'AUTH_FAILED'
  | 'CONNECTION_REFUSED'
  | 'HOST_UNREACHABLE'
  | 'HOST_NOT_FOUND'
  | 'HOST_BLOCKED'
  | 'HOSTKEY_MISMATCH'
  | 'HOSTKEY_REJECTED'
  | 'HOSTKEY_UNKNOWN'
  | 'KEY_INVALID'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'NOT_EMPTY'
  | 'NETWORK'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'TRANSFER_FAILED'
  | 'INVALID_INPUT'
  | 'INVALID_PATH'
  | 'PATH_OUT_OF_SCOPE'
  | 'NOT_CONNECTED'
  | 'RATE_LIMITED'
  | 'SESSION_INVALID'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED'
  | 'REMOTE_FAILURE'
  | 'INTERNAL';

export interface PublicError {
  code: ErrorCode;
  message: string;
}

const HTTP_STATUS: Partial<Record<ErrorCode, number>> = {
  AUTH_FAILED: 401,
  SESSION_INVALID: 401,
  PERMISSION_DENIED: 403,
  PATH_OUT_OF_SCOPE: 403,
  HOST_BLOCKED: 403,
  NOT_FOUND: 404,
  ALREADY_EXISTS: 409,
  NOT_EMPTY: 409,
  NOT_CONNECTED: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  CANCELLED: 499,
  INTERNAL: 500,
  REMOTE_FAILURE: 502,
  NETWORK: 502,
  TIMEOUT: 504,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
  get httpStatus(): number {
    return HTTP_STATUS[this.code] ?? 400;
  }
  toPublic(): PublicError {
    return { code: this.code, message: this.message };
  }
}

/** SFTP v3 status codes (draft-ietf-secsh-filexfer-02). */
const SFTP_STATUS = {
  EOF: 1,
  NO_SUCH_FILE: 2,
  PERMISSION_DENIED: 3,
  FAILURE: 4,
  BAD_MESSAGE: 5,
  NO_CONNECTION: 6,
  CONNECTION_LOST: 7,
  OP_UNSUPPORTED: 8,
} as const;

interface ErrLike {
  name?: string;
  code?: unknown;
  level?: unknown;
  message?: unknown;
}

/**
 * Convert any thrown value into a safe AppError. The original message is never
 * forwarded verbatim (it may contain paths of other users or library internals);
 * a readable, fixed message per category is used instead.
 */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const e = (err ?? {}) as ErrLike;
  const msg = typeof e.message === 'string' ? e.message : '';

  if (e.name === 'AbortError' || e.code === 'ABORT_ERR') {
    return new AppError('CANCELLED', 'The operation was cancelled.');
  }

  if (typeof e.code === 'number') {
    switch (e.code) {
      case SFTP_STATUS.NO_SUCH_FILE:
        return new AppError('NOT_FOUND', 'The file or folder was not found on the remote server.');
      case SFTP_STATUS.PERMISSION_DENIED:
        return new AppError('PERMISSION_DENIED', 'Permission denied by the remote server.');
      case SFTP_STATUS.NO_CONNECTION:
      case SFTP_STATUS.CONNECTION_LOST:
        return new AppError('NETWORK', 'The connection to the remote server was lost.');
      case SFTP_STATUS.OP_UNSUPPORTED:
        return new AppError('UNSUPPORTED', 'The remote server does not support this operation.');
      case SFTP_STATUS.FAILURE:
        return new AppError('REMOTE_FAILURE', 'The remote server could not complete the operation.');
      default:
        return new AppError('REMOTE_FAILURE', 'The remote server returned an error.');
    }
  }

  if (e.level === 'client-authentication' || /authentication methods failed/i.test(msg)) {
    return new AppError('AUTH_FAILED', 'Authentication failed. Check the username and credentials.');
  }
  if (/cannot parse privatekey|unsupported key format|bad passphrase|malformed/i.test(msg)) {
    return new AppError('KEY_INVALID', 'The private key could not be read. Check the key format and passphrase.');
  }
  if (/encrypted private .*key detected, but no passphrase/i.test(msg)) {
    return new AppError('KEY_INVALID', 'This private key is encrypted. Enter its passphrase.');
  }
  if (/host denied|verification failed/i.test(msg)) {
    return new AppError('HOSTKEY_REJECTED', 'The host key was not accepted, so the connection was closed.');
  }

  switch (e.code) {
    case 'ECONNREFUSED':
      return new AppError('CONNECTION_REFUSED', 'Connection refused. Check the host and port, and that SSH is running.');
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return new AppError('HOST_NOT_FOUND', 'The host name could not be resolved.');
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
    case 'ETIMEDOUT':
      return new AppError('HOST_UNREACHABLE', 'The host is unreachable.');
    case 'ECONNRESET':
    case 'EPIPE':
      return new AppError('NETWORK', 'The network connection was interrupted.');
    default:
      break;
  }
  if (/timed out while waiting for handshake/i.test(msg)) {
    return new AppError('HOST_UNREACHABLE', 'The host did not respond in time.');
  }
  if (/no response|keepalive/i.test(msg)) {
    return new AppError('NETWORK', 'The remote server stopped responding.');
  }
  return new AppError('INTERNAL', 'An unexpected error occurred.');
}

export function publicError(err: unknown): PublicError {
  return toAppError(err).toPublic();
}
