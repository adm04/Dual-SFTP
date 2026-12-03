import { ArrowDown, ArrowUp } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import type { Explorer, SortKey } from '@/hooks/useExplorer';
import { cn } from '@/lib/utils';
import type { FileActionHandlers } from './FileMenu';
import { FileRow } from './FileRow';

function SortHeader({
  label,
  sortKey,
  explorer,
  className,
}: {
  label: string;
  sortKey: SortKey;
  explorer: Explorer;
  className?: string;
}) {
  const active = explorer.sort.key === sortKey;
  const Icon = explorer.sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (explorer.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn('h-8 font-normal', className)}
    >
      <button
        type="button"
        onClick={() => explorer.toggleSort(sortKey)}
        className={cn(
          'inline-flex items-center gap-1 rounded-sm text-xs transition-colors hover:text-foreground',
          active ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        {label}
        {active && <Icon className="size-3" aria-hidden="true" />}
      </button>
    </th>
  );
}

export function FileTable({
  explorer,
  actions,
  otherConnected,
  empty,
}: {
  explorer: Explorer;
  actions: FileActionHandlers;
  otherConnected: boolean;
  empty: ReactNode;
}) {
  const { visible, selected } = explorer;
  const allSelected = visible.length > 0 && visible.every((i) => selected.has(i.path));
  const someSelected = !allSelected && visible.some((i) => selected.has(i.path));
  const targets = useCallback(() => explorer.selectedItems, [explorer.selectedItems]);

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-auto">
      <table className="w-full table-fixed border-collapse" aria-label={`Files on Server ${explorer.side}`} aria-multiselectable="true">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr className="border-b text-left">
            <th scope="col" className="h-8 w-9 pl-3">
              <Checkbox
                checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                onCheckedChange={(v) => (v === true ? explorer.selectAll() : explorer.clearSelection())}
                aria-label="Select all"
                disabled={visible.length === 0}
              />
            </th>
            <SortHeader label="Name" sortKey="name" explorer={explorer} />
            <SortHeader label="Size" sortKey="size" explorer={explorer} className="w-24 pr-3 text-right" />
            <th scope="col" className="hidden h-8 w-36 pr-3 text-xs font-normal text-muted-foreground @xl:table-cell">
              Permissions
            </th>
            <SortHeader label="Last modified" sortKey="modifiedAt" explorer={explorer} className="hidden w-44 pr-3 @2xl:table-cell" />
            <th scope="col" className="h-8 w-10">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {visible.map((item) => (
            <FileRow
              key={item.path}
              item={item}
              side={explorer.side}
              selected={selected.has(item.path)}
              targets={targets}
              otherConnected={otherConnected}
              actions={actions}
              onSelect={explorer.select}
            />
          ))}
        </tbody>
      </table>
      {visible.length === 0 && empty}
    </div>
  );
}
