import { CircleAlert, FolderOpen, SearchX } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export function EmptyState({ filter, actions }: { filter?: string; actions?: ReactNode }) {
  if (filter) {
    return (
      <div className="flex flex-col items-center px-6 py-14 text-center">
        <SearchX className="size-6 text-muted-foreground" aria-hidden="true" />
        <p className="mt-3 text-sm text-foreground">Nothing here matches “{filter}”</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <FolderOpen className="size-6 text-muted-foreground" aria-hidden="true" />
      <p className="mt-3 text-sm text-foreground">This folder is empty</p>
      <p className="mt-1 text-sm text-muted-foreground">Upload files, create a folder, or transfer from the other server.</p>
      {actions && <div className="mt-4 flex gap-2">{actions}</div>}
    </div>
  );
}

export function LoadingState() {
  return (
    <div className="space-y-px px-3 py-2" role="status" aria-label="Loading folder">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-9 items-center gap-3">
          <div className="size-4 animate-pulse rounded-sm bg-muted" />
          <div className="h-3 animate-pulse rounded-sm bg-muted" style={{ width: `${28 + ((i * 37) % 45)}%` }} />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center" role="alert">
      <CircleAlert className="size-6 text-destructive" aria-hidden="true" />
      <p className="mt-3 text-sm text-foreground">This folder could not be opened</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{message}</p>
      <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
