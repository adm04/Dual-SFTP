import { cn } from '@/lib/utils';

/** Two panes joined by a channel: the product in one mark. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn('size-5', className)}>
      <rect x="2.5" y="4" width="7.5" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="14" y="4" width="7.5" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 10h4M10 14h4" stroke="var(--primary)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2 text-foreground">
      <LogoMark />
      <span className="text-[0.9375rem] font-semibold">DualSFTP</span>
    </span>
  );
}
