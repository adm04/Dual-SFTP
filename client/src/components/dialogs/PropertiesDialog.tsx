import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatBytes, formatDate } from '@/lib/format';
import { api } from '@/services/api';
import { errorMessage } from '@/services/socket';
import type { FileItem, Side } from '@/types';

const TYPE_LABEL = { file: 'File', dir: 'Folder', symlink: 'Symbolic link', other: 'Special file' } as const;

export function PropertiesDialog({ item, side, onOpenChange }: { item: FileItem | null; side: Side; onOpenChange: (o: boolean) => void }) {
  const [fresh, setFresh] = useState<FileItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFresh(null);
    setError(null);
    if (!item) return;
    let live = true;
    api
      .stat(side, item.path)
      .then((s) => live && setFresh(s))
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [item, side]);

  const data = fresh ?? item;
  const rows: [string, string][] = data
    ? [
        ['Type', TYPE_LABEL[data.type] + (data.type === 'symlink' && data.targetType ? ` to a ${TYPE_LABEL[data.targetType].toLowerCase()}` : '')],
        ['Location', data.path],
        ['Size', data.type === 'dir' ? '-' : `${formatBytes(data.size)} (${data.size.toLocaleString()} bytes)`],
        ['Permissions', `${data.symbolic} (${data.permissions})`],
        ['Owner', `uid ${data.uid}, gid ${data.gid}`],
        ['Last modified', formatDate(data.modifiedAt)],
        ['Server', `Server ${side}`],
      ]
    : [];

  return (
    <Dialog open={item !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="break-all">{item?.name}</DialogTitle>
          <DialogDescription>Read from the server just now.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className={k === 'Location' || k === 'Permissions' ? 'font-mono text-[0.8125rem] break-all' : ''}>{v}</dd>
            </div>
          ))}
        </dl>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
