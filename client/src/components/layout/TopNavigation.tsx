import { ArrowLeftRight, CircleAlert, CircleCheck, CircleDashed, LoaderCircle, Settings } from 'lucide-react';
import { useState } from 'react';
import CountUp from '@/components/reactbits/CountUp';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSession } from '@/contexts/SessionContext';
import { useTransfers } from '@/contexts/TransferContext';
import { cn } from '@/lib/utils';
import type { SideStatus } from '@/types';
import { Logo } from './Logo';
import { SecurityBadge } from './SecurityBadge';
import { SettingsDialog } from './SettingsDialog';
import { ThemeToggle } from './ThemeToggle';

const STATE_TEXT: Record<SideStatus['state'], string> = {
  connected: 'connected',
  connecting: 'connecting',
  disconnected: 'not connected',
  failed: 'connection failed',
};

function SideChip({ status }: { status: SideStatus }) {
  const Icon =
    status.state === 'connected'
      ? CircleCheck
      : status.state === 'connecting'
        ? LoaderCircle
        : status.state === 'failed'
          ? CircleAlert
          : CircleDashed;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[0.8125rem]',
            status.state === 'connected' ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          <Icon
            aria-hidden="true"
            className={cn(
              'size-3.5',
              status.state === 'connected' && 'text-success',
              status.state === 'failed' && 'text-destructive',
              status.state === 'connecting' && 'animate-spin motion-reduce:animate-none',
            )}
          />
          <span>Server {status.side}</span>
          <span className="sr-only">{STATE_TEXT[status.state]}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        Server {status.side}: {STATE_TEXT[status.state]}
        {status.state === 'connected' && status.host ? ` to ${status.username}@${status.host}` : ''}
      </TooltipContent>
    </Tooltip>
  );
}

export function TopNavigation() {
  const { statuses, link } = useSession();
  const { activeCount } = useTransfers();
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <header className="border-b bg-surface">
      <div className="mx-auto flex h-12 max-w-[1920px] items-center gap-3 px-3 sm:px-4">
        <Logo />
        <nav aria-label="Primary" className="ml-2 hidden md:block">
          <a
            href="#workspace"
            aria-current="page"
            className="inline-flex h-7 items-center gap-1.5 rounded-md bg-accent px-2.5 text-[0.8125rem] font-medium text-foreground"
          >
            <ArrowLeftRight className="size-3.5" aria-hidden="true" />
            File transfer
          </a>
        </nav>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {link !== 'online' && (
            <span className="text-[0.8125rem] text-warning" role="status">
              {link === 'connecting' ? 'Starting secure session' : link === 'expired' ? 'Session ended' : 'Offline, retrying'}
            </span>
          )}
          <div className="hidden items-center sm:flex" aria-label="Connection status">
            <SideChip status={statuses.A} />
            <SideChip status={statuses.B} />
          </div>
          <span
            className="inline-flex h-7 items-center gap-1.5 px-2 text-[0.8125rem] text-muted-foreground"
            aria-live="polite"
            title="Active transfers"
          >
            <span className="font-mono tabular-nums text-foreground">
              <CountUp to={activeCount} from={0} duration={0.4} trigger="load" mode="roll" />
            </span>
            <span className="hidden lg:inline">active {activeCount === 1 ? 'transfer' : 'transfers'}</span>
            <span className="lg:hidden">active</span>
          </span>
          <SecurityBadge className="hidden md:inline-flex" />
          <SecurityBadge className="md:hidden" compact />
          <ThemeToggle />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
                <Settings aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Settings</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
    </header>
  );
}
