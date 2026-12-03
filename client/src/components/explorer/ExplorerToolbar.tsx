import { ArrowUp, FolderPlus, RefreshCw, Search, Upload, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Explorer } from '@/hooks/useExplorer';
import { cn } from '@/lib/utils';
import { PathBreadcrumb } from './PathBreadcrumb';

function ToolButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" onClick={onClick} disabled={disabled} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function ExplorerToolbar({
  explorer,
  onNewFolder,
  onUpload,
}: {
  explorer: Explorer;
  onNewFolder: () => void;
  onUpload: () => void;
}) {
  const atRoot = explorer.path === explorer.root;
  return (
    <div className="space-y-2 border-b px-2 py-2">
      <div className="flex items-center gap-1">
        <ToolButton label="Up one level" onClick={explorer.up} disabled={atRoot || explorer.loading}>
          <ArrowUp aria-hidden="true" />
        </ToolButton>
        <ToolButton label="Refresh" onClick={() => void explorer.refresh()} disabled={explorer.loading}>
          <RefreshCw className={cn(explorer.loading && 'animate-spin motion-reduce:animate-none')} aria-hidden="true" />
        </ToolButton>
        <PathBreadcrumb root={explorer.root} path={explorer.path} onNavigate={(p) => void explorer.navigate(p)} />
        <ToolButton label="New folder" onClick={onNewFolder}>
          <FolderPlus aria-hidden="true" />
        </ToolButton>
        <ToolButton label="Upload files" onClick={onUpload}>
          <Upload aria-hidden="true" />
        </ToolButton>
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          value={explorer.filter}
          onChange={(e) => explorer.setFilter(e.target.value)}
          placeholder="Filter this folder"
          aria-label={`Filter files on Server ${explorer.side}`}
          className="h-8 pl-8 text-sm"
          spellCheck={false}
          onKeyDown={(e) => e.key === 'Escape' && explorer.setFilter('')}
        />
        {explorer.filter && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="absolute top-1/2 right-1.5 -translate-y-1/2"
            onClick={() => explorer.setFilter('')}
            aria-label="Clear filter"
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}
