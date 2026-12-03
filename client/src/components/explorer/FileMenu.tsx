import { ArrowLeftRight, Download, FolderOpen, Info, KeyRound, Pencil, Trash2 } from 'lucide-react';
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Kbd } from '@/components/ui/kbd';
import { isDirLike } from '@/lib/files';
import type { FileItem, Side } from '@/types';

export interface FileActionHandlers {
  open: (item: FileItem) => void;
  download: (item: FileItem) => void;
  transfer: (items: FileItem[]) => void;
  rename: (item: FileItem) => void;
  chmod: (item: FileItem) => void;
  info: (item: FileItem) => void;
  remove: (items: FileItem[]) => void;
}

/**
 * The same actions for the right-click menu and the row's "more" button. When the item
 * is part of a multi-selection, bulk actions apply to the whole selection.
 */
export function FileMenuItems({
  kind,
  item,
  targets,
  side,
  otherConnected,
  actions,
}: {
  kind: 'context' | 'dropdown';
  item: FileItem;
  targets: FileItem[];
  side: Side;
  otherConnected: boolean;
  actions: FileActionHandlers;
}) {
  const Item = kind === 'context' ? ContextMenuItem : DropdownMenuItem;
  const Separator = kind === 'context' ? ContextMenuSeparator : DropdownMenuSeparator;
  const other = side === 'A' ? 'B' : 'A';
  const many = targets.length > 1;
  const isDir = isDirLike(item);

  return (
    <>
      {isDir ? (
        <Item onSelect={() => actions.open(item)}>
          <FolderOpen aria-hidden="true" />
          Open
        </Item>
      ) : (
        <Item onSelect={() => actions.download(item)} disabled={item.type !== 'file'}>
          <Download aria-hidden="true" />
          Download
        </Item>
      )}
      <Item onSelect={() => actions.transfer(targets)} disabled={!otherConnected}>
        <ArrowLeftRight aria-hidden="true" />
        {many ? `Transfer ${targets.length} items to Server ${other}` : `Transfer to Server ${other}`}
      </Item>
      <Separator />
      <Item onSelect={() => actions.rename(item)} disabled={many}>
        <Pencil aria-hidden="true" />
        Rename
        <Kbd className="ml-auto">F2</Kbd>
      </Item>
      <Item onSelect={() => actions.chmod(item)} disabled={many || item.type === 'symlink'}>
        <KeyRound aria-hidden="true" />
        Change permissions
      </Item>
      <Item onSelect={() => actions.info(item)} disabled={many}>
        <Info aria-hidden="true" />
        Properties
      </Item>
      <Separator />
      <Item variant="destructive" onSelect={() => actions.remove(targets)}>
        <Trash2 aria-hidden="true" />
        {many ? `Delete ${targets.length} items` : 'Delete'}
        <Kbd className="ml-auto">Del</Kbd>
      </Item>
    </>
  );
}
