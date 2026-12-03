import { MoreHorizontal } from 'lucide-react';
import { memo, type KeyboardEvent, type MouseEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { iconFor, isDirLike } from '@/lib/files';
import { formatBytes, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { FileItem, Side } from '@/types';
import { FileMenuItems, type FileActionHandlers } from './FileMenu';

interface FileRowProps {
  item: FileItem;
  side: Side;
  selected: boolean;
  targets: () => FileItem[];
  otherConnected: boolean;
  actions: FileActionHandlers;
  onSelect: (item: FileItem, mode: 'single' | 'toggle' | 'range') => void;
}

function focusSibling(row: HTMLElement, dir: 1 | -1) {
  const next = (dir === 1 ? row.nextElementSibling : row.previousElementSibling) as HTMLElement | null;
  next?.focus();
}

export const FileRow = memo(function FileRow({ item, side, selected, targets, otherConnected, actions, onSelect }: FileRowProps) {
  const Icon = iconFor(item);
  const dirLike = isDirLike(item);

  const onClick = (e: MouseEvent) => {
    if (e.shiftKey) onSelect(item, 'range');
    else if (e.metaKey || e.ctrlKey) onSelect(item, 'toggle');
    else onSelect(item, 'single');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.target !== e.currentTarget) return;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault();
        focusSibling(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1);
        break;
      }
      case 'Enter':
        e.preventDefault();
        if (dirLike) actions.open(item);
        else actions.info(item);
        break;
      case ' ':
        e.preventDefault();
        onSelect(item, e.shiftKey ? 'range' : 'toggle');
        break;
      case 'Delete':
        e.preventDefault();
        actions.remove(selected ? targets() : [item]);
        break;
      case 'F2':
        e.preventDefault();
        actions.rename(item);
        break;
      default:
        break;
    }
  };

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open && !selected) onSelect(item, 'single');
      }}
    >
      <ContextMenuTrigger asChild>
        <tr
          tabIndex={0}
          aria-selected={selected}
          data-selected={selected || undefined}
          onClick={onClick}
          onDoubleClick={() => (dirLike ? actions.open(item) : actions.info(item))}
          onKeyDown={onKeyDown}
          className={cn(
            'group h-9 cursor-default border-b border-border/60 text-sm select-none',
            'transition-colors hover:bg-accent data-[selected]:bg-selection',
            'focus-visible:outline-offset-[-2px]',
          )}
        >
          <td className="w-9 pl-3" onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={selected}
              onCheckedChange={() => onSelect(item, 'toggle')}
              aria-label={`Select ${item.name}`}
              tabIndex={-1}
            />
          </td>
          <td className="max-w-0 py-1 pr-2">
            <span className="flex min-w-0 items-center gap-2">
              <Icon className={cn('size-4 shrink-0', dirLike ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
              <span className="truncate" title={item.name}>
                {item.name}
              </span>
              {item.type === 'symlink' && <span className="shrink-0 text-xs text-muted-foreground">link</span>}
            </span>
          </td>
          <td className="w-24 pr-3 text-right font-mono text-[0.8125rem] whitespace-nowrap text-muted-foreground tabular-nums">
            {dirLike ? '-' : formatBytes(item.size)}
          </td>
          <td className="hidden w-36 pr-3 font-mono text-[0.8125rem] whitespace-nowrap @xl:table-cell">
            <span className="text-foreground">{item.symbolic}</span>{' '}
            <span className="text-muted-foreground">{item.permissions}</span>
          </td>
          <td className="hidden w-44 pr-3 text-[0.8125rem] whitespace-nowrap text-muted-foreground tabular-nums @2xl:table-cell">
            {formatDate(item.modifiedAt)}
          </td>
          <td className="w-10 pr-2 text-right" onClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  tabIndex={-1}
                  aria-label={`Actions for ${item.name}`}
                  className="opacity-60 group-hover:opacity-100 group-data-[selected]:opacity-100 focus-visible:opacity-100"
                >
                  <MoreHorizontal aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <FileMenuItems
                  kind="dropdown"
                  item={item}
                  targets={selected ? targets() : [item]}
                  side={side}
                  otherConnected={otherConnected}
                  actions={actions}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </td>
        </tr>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-60">
        <FileMenuItems
          kind="context"
          item={item}
          targets={selected ? targets() : [item]}
          side={side}
          otherConnected={otherConnected}
          actions={actions}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
});
