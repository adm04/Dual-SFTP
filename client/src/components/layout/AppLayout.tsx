import { RotateCcw } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import type { ReactNode } from 'react';
import { HostKeyDialog } from '@/components/connection/HostKeyDialog';
import { Button } from '@/components/ui/button';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useSession } from '@/contexts/SessionContext';
import { LogoMark } from './Logo';
import { TopNavigation } from './TopNavigation';

function SessionEnded() {
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-overlay p-4 backdrop-blur-sm" role="alertdialog" aria-labelledby="ended-title" aria-modal="true">
      <div className="w-full max-w-sm rounded-xl border bg-popover p-6 text-center">
        <LogoMark className="mx-auto size-7 text-muted-foreground" />
        <h2 id="ended-title" className="mt-4 text-base font-semibold">
          Session ended
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Both connections were closed and the session was removed from server memory. Nothing was kept.
        </p>
        <Button className="mt-5 w-full" onClick={() => window.location.reload()} autoFocus>
          <RotateCcw aria-hidden="true" />
          Start a new session
        </Button>
      </div>
    </div>
  );
}

export function AppLayout({ children }: { children: ReactNode }) {
  const { link } = useSession();
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={400}>
        <div className="flex h-dvh min-h-0 flex-col">
          <a
            href="#workspace"
            className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:top-2 focus-visible:left-2 focus-visible:z-50 focus-visible:rounded-md focus-visible:bg-popover focus-visible:px-3 focus-visible:py-2"
          >
            Skip to workspace
          </a>
          <TopNavigation />
          {children}
        </div>
        <HostKeyDialog />
        {link === 'expired' && <SessionEnded />}
        <Toaster position="bottom-right" closeButton />
      </TooltipProvider>
    </MotionConfig>
  );
}
