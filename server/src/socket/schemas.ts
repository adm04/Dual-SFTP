import { z } from 'zod';

export const side = z.enum(['A', 'B']);
const remotePath = z.string().min(1).max(4096);
const name = z.string().min(1).max(255);
const octal = z.string().regex(/^[0-7]{3,4}$/, 'Permissions must be 3 or 4 octal digits');

const auth = z.discriminatedUnion('type', [
  z.object({ type: z.literal('password'), password: z.string().min(1).max(1024) }),
  z.object({
    type: z.literal('key'),
    privateKey: z
      .string()
      .min(1)
      .max(32 * 1024)
      .refine((k) => /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(k), 'Paste a PEM or OpenSSH private key'),
    passphrase: z.string().max(1024).optional(),
  }),
]);

export const connectSchema = z.object({
  side,
  host: z.string().trim().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1).max(128),
  auth,
  rootPath: z.string().max(4096).optional(),
  expectedFingerprint: z
    .string()
    .trim()
    .regex(/^SHA256:[A-Za-z0-9+/]{43}$/, 'Fingerprints look like SHA256: followed by 43 characters')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export const sideOnly = z.object({ side });
export const empty = z.object({}).passthrough();
export const hostKeyResponse = z.object({ requestId: z.string().uuid(), accept: z.boolean() });
export const listSchema = z.object({ side, path: remotePath });
export const mkdirSchema = z.object({ side, parent: remotePath, name });
export const renameSchema = z.object({ side, path: remotePath, newName: name });
export const deleteSchema = z.object({ side, paths: z.array(remotePath).min(1).max(500), recursive: z.boolean() });
export const chmodSchema = z.object({ side, path: remotePath, mode: octal, recursive: z.boolean() });

const permissions = z.discriminatedUnion('strategy', [
  z.object({ strategy: z.literal('preserve') }),
  z.object({ strategy: z.literal('default') }),
  z.object({ strategy: z.literal('custom'), mode: octal }),
]);

export const transferSchema = z
  .object({
    from: side,
    to: side,
    sources: z.array(remotePath).min(1).max(500),
    destinationDir: remotePath,
    conflict: z.enum(['overwrite', 'skip', 'rename', 'fail']),
    permissions,
  })
  .refine((v) => v.from !== v.to, 'Source and destination must differ');

export const transferIdSchema = z.object({ id: z.string().uuid() });
export const downloadSchema = z.object({ side, path: remotePath });

export function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'Invalid request.';
  const field = issue.path.join('.');
  return field ? `${field}: ${issue.message}` : issue.message;
}
