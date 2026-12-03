import { SlidersHorizontal } from 'lucide-react';
import { useId } from 'react';
import { PermissionEditor } from '@/components/dialogs/PermissionDialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Separator } from '@/components/ui/separator';
import { useTransfers } from '@/contexts/TransferContext';
import type { ConflictPolicy } from '@/types';

const CONFLICTS: [ConflictPolicy, string, string][] = [
  ['skip', 'Skip', 'Leave the existing file alone'],
  ['rename', 'Keep both', 'Save the copy as “name (1)”'],
  ['overwrite', 'Replace', 'Overwrite the existing file'],
  ['fail', 'Stop', 'Fail the transfer on the first conflict'],
];

export function TransferSettings({
  compact = false,
  side = 'bottom',
}: {
  compact?: boolean;
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  const id = useId();
  const { settings, setSettings } = useTransfers();
  const perm = settings.permissions;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size={compact ? 'icon-sm' : 'sm'} aria-label="Transfer settings">
          <SlidersHorizontal aria-hidden="true" />
          {!compact && 'Settings'}
        </Button>
      </PopoverTrigger>
      <PopoverContent side={side} align="center" className="w-80 space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">When a file already exists</legend>
          <RadioGroup value={settings.conflict} onValueChange={(v) => setSettings({ ...settings, conflict: v as ConflictPolicy })}>
            {CONFLICTS.map(([value, label, hint]) => (
              <div key={value} className="flex items-start gap-2">
                <RadioGroupItem id={`${id}-c-${value}`} value={value} className="mt-0.5" />
                <Label htmlFor={`${id}-c-${value}`} className="block font-normal">
                  {label}
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </Label>
              </div>
            ))}
          </RadioGroup>
        </fieldset>

        <Separator />

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">File permissions</legend>
          <RadioGroup
            value={perm.strategy}
            onValueChange={(v) =>
              setSettings({
                ...settings,
                permissions: v === 'custom' ? { strategy: 'custom', mode: '644' } : { strategy: v as 'preserve' | 'default' },
              })
            }
          >
            {(
              [
                ['preserve', 'Preserve original permissions', 'Copies rwx bits; setuid, setgid and sticky are dropped'],
                ['default', 'Use destination defaults', 'The destination server’s umask decides'],
                ['custom', 'Apply custom permissions', 'Folders also get execute where read is set'],
              ] as const
            ).map(([value, label, hint]) => (
              <div key={value} className="flex items-start gap-2">
                <RadioGroupItem id={`${id}-p-${value}`} value={value} className="mt-0.5" />
                <Label htmlFor={`${id}-p-${value}`} className="block font-normal">
                  {label}
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </Label>
              </div>
            ))}
          </RadioGroup>
          {perm.strategy === 'custom' && (
            <div className="pt-2">
              <PermissionEditor
                idPrefix={`${id}-custom`}
                value={perm.mode}
                onChange={(mode) => setSettings({ ...settings, permissions: { strategy: 'custom', mode } })}
              />
            </div>
          )}
        </fieldset>
        <p className="text-xs text-muted-foreground">If the destination refuses a permission change, the file still arrives and the transfer lists a warning.</p>
      </PopoverContent>
    </Popover>
  );
}
