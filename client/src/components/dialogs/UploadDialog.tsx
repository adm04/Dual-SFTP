import { CircleAlert, CircleCheck, FileUp, LoaderCircle, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useSession } from '@/contexts/SessionContext';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { uploadFile, type UploadConflict } from '@/services/api';
import { errorMessage } from '@/services/socket';
import type { Side } from '@/types';

type Row = { file: File; state: 'waiting' | 'uploading' | 'done' | 'failed' | 'cancelled'; message?: string };

export function UploadDialog({
  open,
  onOpenChange,
  side,
  dir,
  initialFiles,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  side: Side;
  dir: string;
  initialFiles?: File[];
}) {
  const id = useId();
  const { session } = useSession();
  const [rows, setRows] = useState<Row[]>([]);
  const [conflict, setConflict] = useState<UploadConflict>('rename');
  const [running, setRunning] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setRows((initialFiles ?? []).map((file) => ({ file, state: 'waiting' })));
      setRunning(false);
    } else {
      abort.current?.abort();
      setRows([]);
    }
  }, [open, initialFiles]);

  const add = (files: FileList | File[] | null) => {
    if (!files) return;
    const incoming = [...files].map((file) => ({ file, state: 'waiting' as const }));
    setRows((prev) => [...prev.filter((r) => r.state !== 'waiting' || !incoming.some((i) => i.file.name === r.file.name)), ...incoming]);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    add(e.dataTransfer.files);
  };

  const start = async () => {
    if (!session) return;
    setRunning(true);
    const controller = new AbortController();
    abort.current = controller;
    // One file at a time keeps memory flat and progress readable.
    for (let i = 0; i < rows.length; i++) {
      if (controller.signal.aborted) break;
      if (rows[i]!.state !== 'waiting') continue;
      setRows((prev) => prev.map((r, j) => (j === i ? { ...r, state: 'uploading' } : r)));
      try {
        await uploadFile({ token: session.token, side, dir, file: rows[i]!.file, conflict, signal: controller.signal });
        setRows((prev) => prev.map((r, j) => (j === i ? { ...r, state: 'done' } : r)));
      } catch (e) {
        const cancelled = controller.signal.aborted;
        setRows((prev) =>
          prev.map((r, j) => (j === i ? { ...r, state: cancelled ? 'cancelled' : 'failed', message: cancelled ? 'Cancelled' : errorMessage(e) } : r)),
        );
      }
    }
    abort.current = null;
    setRunning(false);
  };

  const waiting = rows.filter((r) => r.state === 'waiting').length;
  const total = rows.reduce((n, r) => n + r.file.size, 0);
  const tooLarge = session ? rows.some((r) => r.state === 'waiting' && r.file.size > session.maxUploadBytes) : false;

  return (
    <Dialog open={open} onOpenChange={(o) => !running && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload to Server {side}</DialogTitle>
          <DialogDescription className="break-all">
            Into <span className="font-mono">{dir}</span>. Files stream straight to the server and are not stored on the way.
          </DialogDescription>
        </DialogHeader>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            'flex flex-col items-center rounded-lg border border-dashed px-4 py-8 text-center transition-colors',
            dragging ? 'border-primary bg-selection' : 'border-input',
          )}
        >
          <FileUp className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="mt-2 text-sm">Drop files here</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => picker.current?.click()} disabled={running}>
            Choose files
          </Button>
          <input
            ref={picker}
            type="file"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {rows.length > 0 && (
          <ul className="scroll-thin max-h-48 space-y-1 overflow-y-auto text-sm" aria-label="Files to upload">
            {rows.map((r, i) => (
              <li key={`${r.file.name}-${i}`} className="flex items-center gap-2 rounded-md px-1 py-1">
                {r.state === 'uploading' && <LoaderCircle className="size-4 shrink-0 animate-spin text-primary" aria-hidden="true" />}
                {r.state === 'done' && <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" />}
                {(r.state === 'failed' || r.state === 'cancelled') && (
                  <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                )}
                {r.state === 'waiting' && <FileUp className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate" title={r.file.name}>
                  {r.file.name}
                  {r.message && <span className="block truncate text-xs text-destructive">{r.message}</span>}
                </span>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">{formatBytes(r.file.size)}</span>
                {r.state === 'waiting' && !running && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${r.file.name}`}
                    onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}
                  >
                    <X aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">If a file with the same name exists</legend>
          <RadioGroup value={conflict} onValueChange={(v) => setConflict(v as UploadConflict)} className="flex flex-wrap gap-x-5 gap-y-2" disabled={running}>
            {(
              [
                ['rename', 'Keep both'],
                ['overwrite', 'Replace'],
                ['fail', 'Stop with an error'],
              ] as const
            ).map(([v, l]) => (
              <div key={v} className="flex items-center gap-2">
                <RadioGroupItem id={`${id}-${v}`} value={v} />
                <Label htmlFor={`${id}-${v}`} className="font-normal">
                  {l}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </fieldset>
        {tooLarge && <p className="text-sm text-destructive">At least one file is larger than this server allows ({formatBytes(session!.maxUploadBytes)}).</p>}

        <DialogFooter className="items-center">
          <span className="mr-auto text-xs text-muted-foreground">
            {rows.length} {rows.length === 1 ? 'file' : 'files'}, {formatBytes(total)}
          </span>
          {running ? (
            <Button variant="outline" onClick={() => abort.current?.abort()}>
              Cancel upload
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                {waiting === 0 && rows.length > 0 ? 'Done' : 'Close'}
              </Button>
              <Button onClick={start} disabled={waiting === 0 || tooLarge}>
                Upload {waiting > 0 ? waiting : ''}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
