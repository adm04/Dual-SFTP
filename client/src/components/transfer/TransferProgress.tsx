import { ArrowRight, TriangleAlert, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import StatusMark, { type StatusMarkStatus } from '@/components/reactbits/StatusMark';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatBytes, formatDuration, formatSpeed, percent } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Endpoint, TransferSnapshot, TransferStatus } from '@/types';

const MARK: Record<TransferStatus, StatusMarkStatus> = {
  queued: 'pending',
  running: 'running',
  completed: 'done',
  failed: 'failed',
  cancelled: 'cancelled',
};

const STATUS_TEXT: Record<TransferStatus, string> = {
  queued: 'Queued',
  running: 'Transferring',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const endpoint = (e: Endpoint) => (e === 'browser' ? 'Browser' : `Server ${e}`);

export function TransferProgress({ t, onCancel }: { t: TransferSnapshot; onCancel: (id: string) => void }) {
  const reduce = useReducedMotion();
  const pct = t.status === 'completed' ? 100 : percent(t.transferredBytes, t.totalBytes);
  const active = t.status === 'queued' || t.status === 'running';
  const statusText = t.status === 'running' && t.scanning ? 'Scanning' : STATUS_TEXT[t.status];

  return (
    <li className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-border/60 px-3 py-2 last:border-b-0 md:grid-cols-[1.25rem_minmax(0,1.4fr)_minmax(0,1fr)_7rem_5.5rem_4.5rem_2rem]">
      <StatusMark
        status={MARK[t.status]}
        progress={t.status === 'running' && !t.scanning && t.totalBytes > 0 ? pct / 100 : undefined}
        color={t.status === 'running' ? 'var(--primary)' : 'var(--muted-foreground)'}
        doneColor="var(--success)"
        errorColor="var(--destructive)"
        size={18}
      />

      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm text-foreground" title={t.name}>
            {t.name}
          </span>
          {t.warnings.length > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" className="shrink-0 rounded-sm text-warning" aria-label={`${t.warnings.length} warnings`}>
                  <TriangleAlert className="size-3.5" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent className="max-w-80">
                <ul className="space-y-1">
                  {t.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          <span>{endpoint(t.source)}</span>
          <ArrowRight className="size-3 shrink-0" aria-label="to" />
          <span>{endpoint(t.destination)}</span>
          <span className="truncate">
            {t.status === 'failed' && t.error ? `, ${t.error.message}` : ''}
            {t.status === 'running' && t.currentFile && t.totalFiles > 1 ? `, ${t.currentFile.split('/').pop()}` : ''}
          </span>
        </div>
      </div>

      {/* Progress: bar animates with transform only. */}
      <div className="col-span-3 col-start-2 row-start-2 md:col-span-1 md:col-start-auto md:row-start-auto">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="tabular-nums">
            {t.scanning ? `${t.totalFiles} files found` : `${formatBytes(t.transferredBytes)} of ${formatBytes(t.totalBytes)}`}
          </span>
          <span className="tabular-nums text-foreground">{Math.floor(pct)}%</span>
        </div>
        <div
          className="mt-1 h-1 overflow-hidden rounded-full bg-track"
          role="progressbar"
          aria-label={`${t.name} progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.floor(pct)}
        >
          <motion.div
            className={cn(
              'h-full origin-left rounded-full',
              t.status === 'failed' ? 'bg-destructive' : t.status === 'completed' ? 'bg-success' : t.status === 'cancelled' ? 'bg-muted-foreground' : 'bg-primary',
            )}
            initial={false}
            animate={{ scaleX: pct / 100 }}
            transition={reduce ? { duration: 0 } : { type: 'tween', ease: 'easeOut', duration: 0.3 }}
          />
        </div>
      </div>

      <span className="hidden text-xs md:block">
        <span className="block text-muted-foreground">{statusText}</span>
        {t.totalFiles > 1 && (
          <span className="tabular-nums text-muted-foreground">
            {t.completedFiles + t.skippedFiles} of {t.totalFiles} files
          </span>
        )}
      </span>
      <span className="hidden font-mono text-xs tabular-nums md:block">{active ? formatSpeed(t.speed) : '-'}</span>
      <span className="hidden font-mono text-xs tabular-nums text-muted-foreground md:block" title="Estimated time remaining">
        {t.status === 'running' ? formatDuration(t.etaSeconds) : '-'}
      </span>

      <div className="col-start-3 row-start-1 flex justify-end md:col-start-auto md:row-start-auto">
        {active && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-xs" onClick={() => onCancel(t.id)} aria-label={`Cancel ${t.name}`}>
                <X aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Cancel</TooltipContent>
          </Tooltip>
        )}
      </div>
    </li>
  );
}
