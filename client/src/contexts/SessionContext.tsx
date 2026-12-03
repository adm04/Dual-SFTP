import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api } from '@/services/api';
import { socket } from '@/services/socket';
import type { ConnectionInput, HostKeyPrompt, PublicError, SessionInfo, Side, SideStatus } from '@/types';

export type LinkState = 'connecting' | 'online' | 'offline' | 'expired';

interface SessionValue {
  link: LinkState;
  session: SessionInfo | null;
  statuses: Record<Side, SideStatus>;
  hostKeyPrompt: HostKeyPrompt | null;
  connect: (side: Side, input: ConnectionInput) => Promise<SideStatus>;
  test: (side: Side, input: ConnectionInput) => Promise<{ fingerprint: string; algorithm: string }>;
  disconnect: (side: Side) => Promise<void>;
  respondHostKey: (requestId: string, accept: boolean) => Promise<void>;
  endSession: () => Promise<void>;
}

const EMPTY: Record<Side, SideStatus> = {
  A: { side: 'A', state: 'disconnected' },
  B: { side: 'B', state: 'disconnected' },
};

const SessionContext = createContext<SessionValue | null>(null);
const PING_EVERY_MS = 60_000;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [link, setLink] = useState<LinkState>('connecting');
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [statuses, setStatuses] = useState<Record<Side, SideStatus>>(EMPTY);
  const [prompts, setPrompts] = useState<HostKeyPrompt[]>([]);
  const hadSession = useRef(false);

  useEffect(() => {
    const onReady = (info: SessionInfo) => {
      if (hadSession.current) {
        toast.info('A new secure session was started. Reconnect your servers to continue.');
      }
      hadSession.current = true;
      setSession(info);
      setStatuses(EMPTY);
      setPrompts([]);
      setLink('online');
    };
    const onStatus = (s: SideStatus) => setStatuses((prev) => ({ ...prev, [s.side]: s }));
    const onPrompt = (p: HostKeyPrompt) => setPrompts((prev) => [...prev, p]);
    const onPromptExpired = ({ requestId }: { requestId: string }) =>
      setPrompts((prev) => prev.filter((p) => p.requestId !== requestId));
    const onExpired = () => {
      setLink('expired');
      setSession(null);
      setStatuses(EMPTY);
      setPrompts([]);
      socket.io.opts.reconnection = false;
    };
    const onSessionError = (e: PublicError) => toast.error(e.message);
    const onDisconnect = () => {
      setSession(null);
      setStatuses(EMPTY);
      setPrompts([]);
      setLink((l) => (l === 'expired' ? l : 'offline'));
    };
    const onConnectError = () => setLink((l) => (l === 'expired' ? l : 'offline'));

    socket.on('session:ready', onReady);
    socket.on('conn:status', onStatus);
    socket.on('hostkey:verify', onPrompt);
    socket.on('hostkey:expired', onPromptExpired);
    socket.on('session:expired', onExpired);
    socket.on('session:error', onSessionError);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.connect();
    return () => {
      socket.off('session:ready', onReady);
      socket.off('conn:status', onStatus);
      socket.off('hostkey:verify', onPrompt);
      socket.off('hostkey:expired', onPromptExpired);
      socket.off('session:expired', onExpired);
      socket.off('session:error', onSessionError);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.disconnect();
    };
  }, []);

  // Inactivity is measured from real user input, so an idle open tab still times out.
  useEffect(() => {
    let last = Date.now();
    const onActivity = () => {
      const now = Date.now();
      if (now - last < PING_EVERY_MS || !socket.connected) return;
      last = now;
      api.ping().catch(() => undefined);
    };
    const events = ['pointerdown', 'keydown', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, onActivity));
  }, []);

  const connect = useCallback((side: Side, input: ConnectionInput) => api.connect(side, input), []);
  const test = useCallback((side: Side, input: ConnectionInput) => api.test(side, input), []);
  const disconnect = useCallback(async (side: Side) => {
    await api.disconnect(side);
  }, []);
  const answered = useRef(new Set<string>());
  const respondHostKey = useCallback(async (requestId: string, accept: boolean) => {
    // Each prompt is answered exactly once, however many UI paths try to answer it.
    if (answered.current.has(requestId)) return;
    answered.current.add(requestId);
    setPrompts((prev) => prev.filter((p) => p.requestId !== requestId));
    await api.respondHostKey(requestId, accept).catch(() => undefined);
  }, []);
  const endSession = useCallback(async () => {
    await api.endSession().catch(() => undefined);
    socket.disconnect();
    setLink('expired');
  }, []);

  const value = useMemo<SessionValue>(
    () => ({
      link,
      session,
      statuses,
      hostKeyPrompt: prompts[0] ?? null,
      connect,
      test,
      disconnect,
      respondHostKey,
      endSession,
    }),
    [link, session, statuses, prompts, connect, test, disconnect, respondHostKey, endSession],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
