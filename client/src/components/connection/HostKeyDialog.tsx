import { ShieldAlert } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useSession } from '@/contexts/SessionContext';

export function HostKeyDialog() {
  const { hostKeyPrompt: prompt, respondHostKey } = useSession();

  return (
    <AlertDialog open={prompt !== null} onOpenChange={(open) => !open && prompt && void respondHostKey(prompt.requestId, false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-5 text-warning" aria-hidden="true" />
            Verify the server's identity
          </AlertDialogTitle>
          <AlertDialogDescription>
            Server {prompt?.side} at {prompt?.host}:{prompt?.port} presented a host key DualSFTP has not seen in this session.
            Compare it with the fingerprint your administrator gave you before trusting it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {prompt && (
          <div className="space-y-2 rounded-md border bg-surface-2 p-3">
            <p className="text-xs text-muted-foreground">{prompt.algorithm} fingerprint</p>
            <p className="font-mono text-sm break-all text-foreground">{prompt.fingerprint}</p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          If it does not match, someone may be intercepting the connection. Trust lasts until this session ends.
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => prompt && void respondHostKey(prompt.requestId, false)}>Reject</AlertDialogCancel>
          <AlertDialogAction onClick={() => prompt && void respondHostKey(prompt.requestId, true)}>
            Trust and connect
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
