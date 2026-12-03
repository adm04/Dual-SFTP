import { LoaderCircle, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { isValidOctal, matrixToMode, modeToMatrix, PERMS, toOctal, toSymbolic, WHO, type PermissionMatrix } from '@/lib/permissions';
import { errorMessage } from '@/services/socket';
import type { FileItem } from '@/types';

const WHO_LABEL = { owner: 'Owner', group: 'Group', others: 'Others' } as const;
const PERM_LABEL = { read: 'Read', write: 'Write', execute: 'Execute' } as const;

export const PRESETS = [
  { mode: '755', note: 'folders, scripts' },
  { mode: '644', note: 'regular files' },
  { mode: '700', note: 'private folder' },
  { mode: '600', note: 'private file, keys' },
];

/** The checkbox grid and octal input used by the dialog and by transfer settings. */
export function PermissionEditor({ value, onChange, idPrefix }: { value: string; onChange: (octal: string) => void; idPrefix: string }) {
  const valid = isValidOctal(value);
  const mode = valid ? parseInt(value, 8) : 0;
  const matrix = modeToMatrix(mode);

  const toggle = (who: keyof PermissionMatrix, perm: (typeof PERMS)[number], checked: boolean) => {
    const next: PermissionMatrix = { ...matrix, [who]: { ...matrix[who], [perm]: checked } };
    onChange(toOctal(matrixToMode(next, mode)));
  };

  return (
    <div className="space-y-4">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th scope="col" className="pb-2 font-normal">
              <span className="sr-only">Who</span>
            </th>
            {PERMS.map((p) => (
              <th key={p} scope="col" className="pb-2 text-center font-normal">
                {PERM_LABEL[p]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WHO.map((who) => (
            <tr key={who} className="border-t">
              <th scope="row" className="py-2 text-left font-normal">
                {WHO_LABEL[who]}
              </th>
              {PERMS.map((p) => (
                <td key={p} className="py-2 text-center">
                  <Checkbox
                    id={`${idPrefix}-${who}-${p}`}
                    checked={matrix[who][p]}
                    disabled={!valid}
                    onCheckedChange={(v) => toggle(who, p, v === true)}
                    aria-label={`${WHO_LABEL[who]} ${PERM_LABEL[p].toLowerCase()}`}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-octal`}>Numeric</Label>
          <Input
            id={`${idPrefix}-octal`}
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^0-7]/g, '').slice(0, 4))}
            inputMode="numeric"
            aria-invalid={!valid}
            className="w-24 font-mono"
          />
        </div>
        <div className="pb-2">
          <p className="text-xs text-muted-foreground">Symbolic</p>
          <p className="font-mono text-sm" aria-live="polite">
            {valid ? toSymbolic(mode) : 'invalid'}
          </p>
        </div>
      </div>
      {!valid && <p className="text-sm text-destructive">Use 3 or 4 octal digits (0 to 7), for example 755.</p>}

      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <Button key={p.mode} type="button" variant="outline" size="xs" onClick={() => onChange(p.mode)} title={p.note}>
            <span className="font-mono">{p.mode}</span>
            <span className="text-muted-foreground">{p.note}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

export function PermissionDialog({
  item,
  onOpenChange,
  onApply,
}: {
  item: FileItem | null;
  onOpenChange: (o: boolean) => void;
  onApply: (mode: string, recursive: boolean) => Promise<void>;
}) {
  const id = useId();
  const [value, setValue] = useState('644');
  const [recursive, setRecursive] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDir = item?.type === 'dir';

  useEffect(() => {
    if (!item) return;
    setValue(toOctal(item.mode));
    setRecursive(false);
    setConfirming(false);
    setError(null);
    setBusy(false);
  }, [item]);

  const apply = async () => {
    if (!isValidOctal(value)) return;
    if (recursive && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onApply(value, recursive);
      onOpenChange(false);
    } catch (e) {
      setError(errorMessage(e));
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={item !== null} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change permissions</DialogTitle>
          <DialogDescription className="break-all">
            <span className="font-mono">{item?.path}</span>, currently{' '}
            <span className="font-mono text-foreground">
              {item ? `${toSymbolic(item.mode)} (${toOctal(item.mode)})` : ''}
            </span>
          </DialogDescription>
        </DialogHeader>

        <PermissionEditor value={value} onChange={setValue} idPrefix={id} />

        {isDir && (
          <div className="flex items-center justify-between gap-4 rounded-md border p-3">
            <div>
              <Label htmlFor={`${id}-rec`}>Apply to everything inside</Label>
              <p className="text-xs text-muted-foreground">Every nested file and folder gets the same mode. Links are skipped.</p>
            </div>
            <Switch
              id={`${id}-rec`}
              checked={recursive}
              onCheckedChange={(v) => {
                setRecursive(v);
                setConfirming(false);
              }}
            />
          </div>
        )}

        {confirming && (
          <p className="flex gap-2 rounded-md border border-warning/40 p-3 text-sm" role="alert">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <span>
              This changes every item under <span className="font-mono">{item?.name}</span> to{' '}
              <span className="font-mono">{value}</span>. Press apply again to confirm.
            </span>
          </p>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={apply} disabled={busy || !isValidOctal(value)}>
            {busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}
            {confirming ? 'Apply to all' : 'Apply'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
