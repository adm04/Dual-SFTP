import { FolderPlus, Upload } from 'lucide-react';
import { useMemo, useState, type DragEvent, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import { DeleteConfirmationDialog } from '@/components/dialogs/DeleteConfirmationDialog';
import { NameDialog } from '@/components/dialogs/NameDialog';
import { PermissionDialog } from '@/components/dialogs/PermissionDialog';
import { PropertiesDialog } from '@/components/dialogs/PropertiesDialog';
import { UploadDialog } from '@/components/dialogs/UploadDialog';
import { Button } from '@/components/ui/button';
import { useTransfers } from '@/contexts/TransferContext';
import type { Explorer } from '@/hooks/useExplorer';
import { formatBytes } from '@/lib/format';
import { cn } from '@/lib/utils';
import { api, downloadFile } from '@/services/api';
import { errorMessage } from '@/services/socket';
import type { FileItem } from '@/types';
import { ExplorerToolbar } from './ExplorerToolbar';
import type { FileActionHandlers } from './FileMenu';
import { FileTable } from './FileTable';
import { EmptyState, ErrorState, LoadingState } from './States';

type DialogState =
  | { type: 'mkdir' }
  | { type: 'rename'; item: FileItem }
  | { type: 'delete'; items: FileItem[] }
  | { type: 'chmod'; item: FileItem }
  | { type: 'info'; item: FileItem }
  | { type: 'upload'; files?: File[] }
  | null;

export function FileExplorer({ explorer, other }: { explorer: Explorer; other: Explorer }) {
  const { side } = explorer;
  const { start } = useTransfers();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dropping, setDropping] = useState(false);
  const close = () => setDialog(null);

  const actions = useMemo<FileActionHandlers>(
    () => ({
      open: (item) => explorer.open(item),
      download: (item) => {
        downloadFile(side, item.path).catch((e) => toast.error('Download failed', { description: errorMessage(e) }));
      },
      transfer: (items) => {
        if (!other.connected) return;
        void start(
          side,
          items.map((i) => i.path),
          other.path,
        );
      },
      rename: (item) => setDialog({ type: 'rename', item }),
      chmod: (item) => setDialog({ type: 'chmod', item }),
      info: (item) => setDialog({ type: 'info', item }),
      remove: (items) => items.length > 0 && setDialog({ type: 'delete', items }),
    }),
    // explorer.open is stable per side; other.path changes are intended to refresh this
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [side, other.connected, other.path, start, explorer.open],
  );

  const onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, [role="menu"]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      explorer.selectAll();
    } else if (e.key === 'Backspace' && target.tagName === 'TR') {
      e.preventDefault();
      explorer.up();
    } else if (e.key === 'Escape') {
      explorer.clearSelection();
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDropping(false);
    if (e.dataTransfer.files.length > 0) setDialog({ type: 'upload', files: [...e.dataTransfer.files] });
  };

  const selectedBytes = explorer.selectedItems.reduce((n, i) => n + (i.type === 'file' ? i.size : 0), 0);

  let body;
  if (explorer.loading && explorer.items.length === 0) body = <LoadingState />;
  else if (explorer.error && explorer.items.length === 0) body = <ErrorState message={explorer.error} onRetry={() => void explorer.refresh()} />;
  else
    body = (
      <FileTable
        explorer={explorer}
        actions={actions}
        otherConnected={other.connected}
        empty={
          !explorer.loading && (
            <EmptyState
              filter={explorer.filter.trim() && explorer.items.length > 0 ? explorer.filter : undefined}
              actions={
                <>
                  <Button variant="outline" size="sm" onClick={() => setDialog({ type: 'mkdir' })}>
                    <FolderPlus aria-hidden="true" />
                    New folder
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setDialog({ type: 'upload' })}>
                    <Upload aria-hidden="true" />
                    Upload
                  </Button>
                </>
              }
            />
          )
        }
      />
    );

  return (
    <div
      className={cn('@container relative flex min-h-0 flex-1 flex-col', dropping && 'bg-selection')}
      onKeyDown={onKeyDown}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDropping(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false);
      }}
      onDrop={onDrop}
    >
      <ExplorerToolbar explorer={explorer} onNewFolder={() => setDialog({ type: 'mkdir' })} onUpload={() => setDialog({ type: 'upload' })} />
      {explorer.error && explorer.items.length > 0 && (
        <p className="border-b px-3 py-1.5 text-xs text-destructive" role="alert">
          {explorer.error}
        </p>
      )}
      {body}
      <footer className="flex h-8 shrink-0 items-center gap-3 border-t px-3 text-xs text-muted-foreground" aria-live="polite">
        <span>
          {explorer.visible.length} {explorer.visible.length === 1 ? 'item' : 'items'}
          {explorer.filter && explorer.visible.length !== explorer.items.length ? ` of ${explorer.items.length}` : ''}
        </span>
        {explorer.selected.size > 0 && (
          <span className="text-foreground">
            {explorer.selected.size} selected{selectedBytes > 0 ? `, ${formatBytes(selectedBytes)}` : ''}
          </span>
        )}
      </footer>

      <NameDialog
        open={dialog?.type === 'mkdir'}
        onOpenChange={(o) => !o && close()}
        title="New folder"
        description={`Created inside ${explorer.path} on Server ${side}.`}
        label="Folder name"
        submitLabel="Create folder"
        onSubmit={async (name) => {
          await api.mkdir(side, explorer.path, name);
          await explorer.refresh(true);
          toast.success(`Created ${name}`);
        }}
      />
      <NameDialog
        open={dialog?.type === 'rename'}
        onOpenChange={(o) => !o && close()}
        title="Rename"
        description={dialog?.type === 'rename' ? `Rename “${dialog.item.name}” on Server ${side}.` : ''}
        label="New name"
        initial={dialog?.type === 'rename' ? dialog.item.name : ''}
        submitLabel="Rename"
        onSubmit={async (name) => {
          if (dialog?.type !== 'rename') return;
          await api.rename(side, dialog.item.path, name);
          await explorer.refresh(true);
          toast.success(`Renamed to ${name}`);
        }}
      />
      <DeleteConfirmationDialog
        items={dialog?.type === 'delete' ? dialog.items : null}
        side={side}
        onOpenChange={(o) => !o && close()}
        onConfirm={async (recursive) => {
          if (dialog?.type !== 'delete') return;
          try {
            const r = await api.remove(
              side,
              dialog.items.map((i) => i.path),
              recursive,
            );
            if (r.failures.length > 0) {
              toast.warning(`${r.failures.length} item${r.failures.length > 1 ? 's' : ''} could not be deleted`, {
                description: r.failures[0]?.error.message,
              });
            } else {
              toast.success(dialog.items.length === 1 ? `Deleted ${dialog.items[0]!.name}` : `Deleted ${dialog.items.length} items`);
            }
          } catch (e) {
            toast.error('Delete failed', { description: errorMessage(e) });
          }
          await explorer.refresh(true);
        }}
      />
      <PermissionDialog
        item={dialog?.type === 'chmod' ? dialog.item : null}
        onOpenChange={(o) => !o && close()}
        onApply={async (mode, recursive) => {
          if (dialog?.type !== 'chmod') return;
          const r = await api.chmod(side, dialog.item.path, mode, recursive);
          await explorer.refresh(true);
          if (r.failed > 0) toast.warning(`Updated ${r.changed}, ${r.failed} failed`, { description: r.firstError });
          else toast.success(recursive ? `Permissions set to ${mode} on ${r.changed} items` : `Permissions set to ${mode}`);
        }}
      />
      <PropertiesDialog item={dialog?.type === 'info' ? dialog.item : null} side={side} onOpenChange={(o) => !o && close()} />
      <UploadDialog
        open={dialog?.type === 'upload'}
        onOpenChange={(o) => !o && close()}
        side={side}
        dir={explorer.path}
        initialFiles={dialog?.type === 'upload' ? dialog.files : undefined}
      />
    </div>
  );
}
