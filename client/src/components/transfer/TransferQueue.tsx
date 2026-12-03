import { ChevronDown, ChevronUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTransfers } from '@/contexts/TransferContext';
import { cn } from '@/lib/utils';
import type { TransferSnapshot } from '@/types';
import { TransferProgress } from './TransferProgress';

type Filter = 'all' | 'active' | 'completed' | 'failed';

const MATCH: Record<Filter, (t: TransferSnapshot) => boolean> = {
  all: () => true,
  active: (t) => t.status === 'queued' || t.status === 'running',
  completed: (t) => t.status === 'completed',
  failed: (t) => t.status === 'failed' || t.status === 'cancelled',
};

export function TransferQueue({ className }: { className?: string }) {
  const { transfers, cancel, clearFinished, activeCount } = useTransfers();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState(true);
  const counts = useMemo(
    () => ({
      all: transfers.length,
      active: transfers.filter(MATCH.active).length,
      completed: transfers.filter(MATCH.completed).length,
      failed: transfers.filter(MATCH.failed).length,
    }),
    [transfers],
  );
  const shown = transfers.filter(MATCH[filter]);
  const finished = transfers.length - activeCount;

  return (
    <section aria-label="Transfer activity" className={cn('flex min-h-0 flex-col rounded-lg border bg-surface', className)}>
      <header className="flex h-10 shrink-0 items-center gap-3 border-b px-3">
        <h2 className="text-sm font-semibold">Transfers</h2>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)} className="hidden sm:flex">
          <TabsList className="h-7">
            {(
              [
                ['all', 'All'],
                ['active', 'Active'],
                ['completed', 'Completed'],
                ['failed', 'Failed or cancelled'],
              ] as const
            ).map(([v, l]) => (
              <TabsTrigger key={v} value={v} className="px-2 text-xs">
                {l}
                <span className="ml-1 tabular-nums text-muted-foreground">{counts[v]}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="xs" onClick={() => void clearFinished()} disabled={finished === 0}>
            Clear finished
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={open ? 'Collapse transfers' : 'Expand transfers'}
          >
            {open ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
          </Button>
        </div>
      </header>

      {open && (
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          {shown.length > 0 ? (
            <ul aria-live="polite" aria-relevant="additions">
              {shown.map((t) => (
                <TransferProgress key={t.id} t={t} onCancel={(id) => void cancel(id)} />
              ))}
            </ul>
          ) : (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">
              {transfers.length === 0
                ? 'Nothing transferred yet. Select files on one server and send them to the other.'
                : 'No transfers in this view.'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
