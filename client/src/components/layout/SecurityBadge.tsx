import { ShieldCheck } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export const PRIVACY_MESSAGE =
  'Your credentials and files are never intentionally persisted by DualSFTP. Connections and transfers are processed temporarily in memory.';

export function SecurityBadge({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-md border border-success/30 bg-success/8 px-2 text-[0.8125rem] font-medium text-success',
            'transition-[background-color,border-color] hover:bg-success/14',
            className,
          )}
          aria-label="Zero data storage: how DualSFTP handles your data"
        >
          <ShieldCheck className="size-3.5" aria-hidden="true" />
          {!compact && <span>Zero data storage</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 text-sm">
        <p className="font-medium text-foreground">Zero data storage</p>
        <p className="mt-1.5 text-muted-foreground">{PRIVACY_MESSAGE}</p>
        <ul className="mt-3 space-y-1.5 text-muted-foreground">
          <li>No database, cookies, localStorage, sessionStorage or IndexedDB.</li>
          <li>File content streams server to server without touching disk.</li>
          <li>Sessions end on disconnect, on closing the tab, or after 15 idle minutes.</li>
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          Memory is released, but JavaScript cannot guarantee it is physically wiped. Details in Settings.
        </p>
      </PopoverContent>
    </Popover>
  );
}
