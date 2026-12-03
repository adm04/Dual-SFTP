import { CircleAlert, LoaderCircle, Unplug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ConnectionForm } from '@/components/connection/ConnectionForm';
import { useSession } from '@/contexts/SessionContext';
import type { Explorer } from '@/hooks/useExplorer';
import { cn } from '@/lib/utils';
import { FileExplorer } from './FileExplorer';

export function ServerPanel({ explorer, other, className }: { explorer: Explorer; other: Explorer; className?: string }) {
  const { disconnect } = useSession();
  const { status, side } = explorer;

  return (
    <section
      aria-label={`Server ${side}`}
      className={cn('@container/panel flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-surface', className)}
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <h2 className="text-sm font-semibold">Server {side}</h2>
        {status.state === 'connected' && (
          <span className="min-w-0 truncate font-mono text-[0.8125rem] text-muted-foreground" title={status.fingerprint}>
            {status.username}@{status.host}
            {status.port !== 22 ? `:${status.port}` : ''}
          </span>
        )}
        {status.state === 'connecting' && (
          <span className="inline-flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground" role="status">
            <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
            Connecting to {status.host}
          </span>
        )}
        {status.state === 'failed' && (
          <span className="inline-flex items-center gap-1.5 text-[0.8125rem] text-destructive">
            <CircleAlert className="size-3.5" aria-hidden="true" />
            Connection failed
          </span>
        )}
        {status.state === 'disconnected' && <span className="text-[0.8125rem] text-muted-foreground">Not connected</span>}
        {status.state === 'connected' && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void disconnect(side)}>
                <Unplug aria-hidden="true" />
                <span className="hidden @lg/panel:inline">Disconnect</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Close the connection to Server {side}</TooltipContent>
          </Tooltip>
        )}
      </header>

      {status.state === 'connected' ? (
        <FileExplorer explorer={explorer} other={other} />
      ) : (
        <div className="scroll-thin flex min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-6">
          <div className="m-auto w-full">
            <ConnectionForm side={side} />
          </div>
        </div>
      )}
    </section>
  );
}
