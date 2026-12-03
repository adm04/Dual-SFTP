import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Separator } from '@/components/ui/separator';
import { useSession } from '@/contexts/SessionContext';
import { useTheme, type Theme } from '@/contexts/ThemeContext';
import { formatBytes } from '@/lib/format';
import { PRIVACY_MESSAGE } from './SecurityBadge';

export function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { theme, setTheme } = useTheme();
  const { session, endSession, link } = useSession();
  const minutes = session ? Math.round(session.idleTimeoutMs / 60_000) : 15;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Preferences apply to this tab only and are not saved.</DialogDescription>
        </DialogHeader>

        <section className="space-y-3">
          <h3 className="text-sm font-medium">Theme</h3>
          <RadioGroup value={theme} onValueChange={(v) => setTheme(v as Theme)} className="flex gap-6">
            {(['dark', 'light'] as const).map((t) => (
              <div key={t} className="flex items-center gap-2">
                <RadioGroupItem id={`theme-${t}`} value={t} />
                <Label htmlFor={`theme-${t}`} className="font-normal capitalize">
                  {t}
                </Label>
              </div>
            ))}
          </RadioGroup>
        </section>

        <Separator />

        <section className="space-y-2 text-sm">
          <h3 className="font-medium">This session</h3>
          <dl className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-muted-foreground">
            <dt>Status</dt>
            <dd className="text-foreground">{link === 'online' ? 'Active, held in server memory' : 'Not active'}</dd>
            <dt>Idle timeout</dt>
            <dd className="text-foreground">{minutes} minutes</dd>
            <dt>Host keys</dt>
            <dd className="text-foreground">
              {session?.strictHostKeyChecking ? 'Strict: only pinned fingerprints' : 'You confirm unknown keys'}
            </dd>
            <dt>Upload limit</dt>
            <dd className="text-foreground">{session ? formatBytes(session.maxUploadBytes) : '-'}</dd>
          </dl>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            disabled={link !== 'online'}
            onClick={() => {
              void endSession();
              onOpenChange(false);
            }}
          >
            <LogOut aria-hidden="true" />
            End session and forget everything
          </Button>
        </section>

        <Separator />

        <section className="space-y-2 text-sm text-muted-foreground">
          <h3 className="font-medium text-foreground">Privacy and its limits</h3>
          <p>{PRIVACY_MESSAGE}</p>
          <p>
            When a session ends, DualSFTP cancels transfers, destroys streams, closes both SSH connections and drops every
            reference it held. JavaScript cannot guarantee that freed memory is physically overwritten, so treat the
            server you run DualSFTP on as trusted.
          </p>
          <p>
            Downloads are saved by your browser to your device, which is the point of a download. Your browser or password
            manager may offer to remember what you type; DualSFTP marks its fields to discourage that, but the choice is
            yours.
          </p>
        </section>
      </DialogContent>
    </Dialog>
  );
}
