import { ChevronRight, HardDrive } from 'lucide-react';
import { Fragment, useEffect, useRef } from 'react';
import { crumbs } from '@/lib/files';
import { cn } from '@/lib/utils';

export function PathBreadcrumb({
  root,
  path,
  onNavigate,
}: {
  root: string;
  path: string;
  onNavigate: (path: string) => void;
}) {
  const parts = crumbs(root, path);
  const scroller = useRef<HTMLOListElement>(null);

  // Keep the deepest folder in view when paths get long.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [path]);

  return (
    <nav aria-label="Current folder" className="min-w-0 flex-1">
      <ol ref={scroller} className="scroll-thin flex items-center gap-0.5 overflow-x-auto font-mono text-[0.8125rem] whitespace-nowrap">
        {parts.map((c, i) => {
          const last = i === parts.length - 1;
          return (
            <Fragment key={c.path}>
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
              <li className="shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate(c.path)}
                  aria-current={last ? 'page' : undefined}
                  className={cn(
                    'inline-flex h-7 items-center gap-1 rounded-sm px-1.5 transition-colors hover:bg-accent',
                    last ? 'text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {i === 0 && <HardDrive className="size-3.5" aria-hidden="true" />}
                  <span>{i === 0 && c.label === '/' ? 'root' : c.label}</span>
                </button>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
