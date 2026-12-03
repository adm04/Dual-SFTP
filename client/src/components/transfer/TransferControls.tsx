import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useTransfers } from '@/contexts/TransferContext';
import { isValidOctal } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import type { Explorer } from '@/hooks/useExplorer';
import { TransferSettings } from './TransferSettings';

function DirectionButton({ from, to, orientation }: { from: Explorer; to: Explorer; orientation: 'vertical' | 'horizontal' }) {
  const { start, settings } = useTransfers();
  const count = from.selected.size;
  const settingsValid = settings.permissions.strategy !== 'custom' || isValidOctal(settings.permissions.mode);
  const ready = from.connected && to.connected && count > 0 && settingsValid;
  const Arrow = from.side === 'A' ? ArrowRight : ArrowLeft;
  const reason = !from.connected
    ? `Connect Server ${from.side} first`
    : !to.connected
      ? `Connect Server ${to.side} first`
      : count === 0
        ? `Select items on Server ${from.side}`
        : !settingsValid
          ? 'Fix the custom permissions in transfer settings'
          : `Copy ${count} ${count === 1 ? 'item' : 'items'} into ${to.path} on Server ${to.side}`;

  const onClick = () => {
    void start(
      from.side,
      from.selectedItems.map((i) => i.path),
      to.path,
    );
    from.clearSelection();
  };

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn(orientation === 'vertical' ? 'w-full' : 'flex-1')}>
          <Button
            variant={ready ? 'default' : 'outline'}
            disabled={!ready}
            onClick={onClick}
            aria-label={reason}
            className={cn(
              'w-full',
              orientation === 'vertical' ? 'h-auto flex-col gap-1 px-1 py-2.5' : 'h-9',
            )}
          >
            {/* A stays left and B right, matching the panes; only the arrow flips. */}
            <span className="inline-flex items-center gap-1 font-mono text-xs">
              A<Arrow className="size-3.5" aria-hidden="true" />B
            </span>
            <span className={cn('text-xs tabular-nums', ready ? 'opacity-90' : 'text-muted-foreground')}>
              {count > 0 ? `${count} selected` : 'none'}
            </span>
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side={orientation === 'vertical' ? 'right' : 'top'} className="max-w-64">
        {reason}
      </TooltipContent>
    </Tooltip>
  );
}

export function TransferControls({ a, b, orientation = 'vertical' }: { a: Explorer; b: Explorer; orientation?: 'vertical' | 'horizontal' }) {
  return (
    <div
      role="group"
      aria-label="Transfer between servers"
      className={cn(
        'flex items-center gap-2',
        orientation === 'vertical' ? 'h-full flex-col justify-center px-1.5' : 'w-full flex-row px-1',
      )}
    >
      <DirectionButton from={a} to={b} orientation={orientation} />
      <DirectionButton from={b} to={a} orientation={orientation} />
      {/* Between the panes the column is tall but the space above and below the button is not,
          so open sideways there; in the phone layout the bar is a row, so open upward. */}
      <TransferSettings compact side={orientation === 'vertical' ? 'right' : 'top'} />
    </div>
  );
}
