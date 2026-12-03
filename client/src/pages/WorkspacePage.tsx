import { useState } from 'react';
import { ServerPanel } from '@/components/explorer/ServerPanel';
import { TransferControls } from '@/components/transfer/TransferControls';
import { TransferQueue } from '@/components/transfer/TransferQueue';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useExplorer } from '@/hooks/useExplorer';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import type { Side } from '@/types';

export function WorkspacePage() {
  const a = useExplorer('A');
  const b = useExplorer('B');
  const wide = useMediaQuery('(min-width: 768px)');
  const [active, setActive] = useState<Side>('A');

  if (wide) {
    return (
      <main id="workspace" className="mx-auto grid min-h-0 w-full max-w-[1920px] flex-1 grid-rows-[minmax(0,1fr)_auto] gap-3 p-3">
        <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_5.25rem_minmax(0,1fr)]">
          <ServerPanel explorer={a} other={b} />
          <TransferControls a={a} b={b} />
          <ServerPanel explorer={b} other={a} />
        </div>
        <TransferQueue className="max-h-[32dvh] min-h-10" />
      </main>
    );
  }

  // Phones: one explorer at a time, with transfer actions always within reach.
  const current = active === 'A' ? a : b;
  const other = active === 'A' ? b : a;
  return (
    <main id="workspace" className="flex min-h-0 w-full flex-1 flex-col gap-2 p-2">
      <Tabs value={active} onValueChange={(v) => setActive(v as Side)}>
        <TabsList className="grid h-10 w-full grid-cols-2">
          <TabsTrigger value="A" className="h-8">
            Server A{a.selected.size > 0 ? ` (${a.selected.size})` : ''}
          </TabsTrigger>
          <TabsTrigger value="B" className="h-8">
            Server B{b.selected.size > 0 ? ` (${b.selected.size})` : ''}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <ServerPanel key={active} explorer={current} other={other} className="min-h-[55dvh] flex-1" />
      <TransferControls a={a} b={b} orientation="horizontal" />
      <TransferQueue className="max-h-[40dvh]" />
    </main>
  );
}
