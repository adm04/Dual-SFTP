import { LoaderCircle, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { isDirLike } from '@/lib/files';
import type { FileItem, Side } from '@/types';

export function DeleteConfirmationDialog({
  items,
  side,
  onOpenChange,
  onConfirm,
}: {
  items: FileItem[] | null;
  side: Side;
  onOpenChange: (o: boolean) => void;
  onConfirm: (recursive: boolean) => Promise<void>;
}) {
  const id = useId();
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const open = items !== null && items.length > 0;
  const folders = items?.filter((i) => i.type === 'dir').length ?? 0;
  const linksToDirs = items?.filter((i) => i.type === 'symlink' && isDirLike(i)).length ?? 0;
  const recursive = folders > 0;
  const single = items?.length === 1 ? items[0] : null;

  useEffect(() => {
    if (open) {
      setAcknowledged(false);
      setBusy(false);
    }
  }, [open]);

  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm(recursive);
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{single ? `Delete “${single.name}”?` : `Delete ${items?.length ?? 0} items?`}</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently removes {single ? 'it' : 'them'} from Server {side}. There is no undo.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {!single && items && (
          <ul className="scroll-thin max-h-32 overflow-y-auto rounded-md border bg-surface-2 px-3 py-2 font-mono text-xs">
            {items.map((i) => (
              <li key={i.path} className="truncate">
                {i.name}
                {i.type === 'dir' ? '/' : ''}
              </li>
            ))}
          </ul>
        )}

        {recursive && (
          <div className="space-y-3 rounded-md border border-destructive/40 p-3">
            <p className="flex gap-2 text-sm">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <span>
                {folders === 1 ? 'A folder is' : `${folders} folders are`} selected. Every file and folder nested inside will be
                removed as well.
              </span>
            </p>
            <div className="flex items-center gap-2">
              <Checkbox id={id} checked={acknowledged} onCheckedChange={(v) => setAcknowledged(v === true)} />
              <Label htmlFor={id} className="font-normal">
                Delete folders and everything inside them
              </Label>
            </div>
          </div>
        )}
        {linksToDirs > 0 && (
          <p className="text-xs text-muted-foreground">Symbolic links are removed; the folders they point to are not touched.</p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={busy || (recursive && !acknowledged)}>
            {busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            {busy ? 'Deleting' : 'Delete permanently'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
