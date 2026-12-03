import { Eye, EyeOff, KeyRound, LockKeyhole } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

export type AuthMethod = 'password' | 'key';

export interface AuthFields {
  method: AuthMethod;
  password: string;
  privateKey: string;
  passphrase: string;
}

export function AuthenticationSelector({
  value,
  onChange,
  disabled,
}: {
  value: AuthFields;
  onChange: (v: AuthFields) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const [showPassword, setShowPassword] = useState(false);
  const [showPassphrase, setShowPassphrase] = useState(false);
  const set = (patch: Partial<AuthFields>) => onChange({ ...value, ...patch });

  return (
    <Tabs value={value.method} onValueChange={(m) => set({ method: m as AuthMethod })} className="gap-3">
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="password" disabled={disabled}>
          <LockKeyhole aria-hidden="true" />
          Password
        </TabsTrigger>
        <TabsTrigger value="key" disabled={disabled}>
          <KeyRound aria-hidden="true" />
          Private key
        </TabsTrigger>
      </TabsList>

      <TabsContent value="password" className="space-y-1.5">
        <Label htmlFor={`${id}-password`}>Password</Label>
        <div className="relative">
          <Input
            id={`${id}-password`}
            type={showPassword ? 'text' : 'password'}
            value={value.password}
            onChange={(e) => set({ password: e.target.value })}
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
            spellCheck={false}
            disabled={disabled}
            className="pr-10"
            required={value.method === 'password'}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="absolute top-1/2 right-1 size-7 -translate-y-1/2"
            onClick={() => setShowPassword((s) => !s)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
          </Button>
        </div>
      </TabsContent>

      <TabsContent value="key" className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-key`}>Private key</Label>
          <Textarea
            id={`${id}-key`}
            value={value.privateKey}
            onChange={(e) => set({ privateKey: e.target.value })}
            placeholder={'-----BEGIN OPENSSH PRIVATE KEY-----\n...'}
            className="h-28 resize-none font-mono text-xs leading-relaxed"
            spellCheck={false}
            autoComplete="off"
            disabled={disabled}
            required={value.method === 'key'}
          />
          <p className="text-xs text-muted-foreground">PEM and OpenSSH formats. Held in memory for the handshake only.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-passphrase`}>
            Passphrase <span className="font-normal text-muted-foreground">(if the key is encrypted)</span>
          </Label>
          <div className="relative">
            <Input
              id={`${id}-passphrase`}
              type={showPassphrase ? 'text' : 'password'}
              value={value.passphrase}
              onChange={(e) => set({ passphrase: e.target.value })}
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              disabled={disabled}
              className="pr-10"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute top-1/2 right-1 size-7 -translate-y-1/2"
              onClick={() => setShowPassphrase((s) => !s)}
              aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
              aria-pressed={showPassphrase}
            >
              {showPassphrase ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </Button>
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
}
