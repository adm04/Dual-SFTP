import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api } from '@/services/api';
import { errorMessage, socket } from '@/services/socket';
import type { Side, TransferSettings, TransferSnapshot } from '@/types';

interface TransferValue {
  transfers: TransferSnapshot[];
  activeCount: number;
  settings: TransferSettings;
  setSettings: (s: TransferSettings) => void;
  /** Increments whenever something finishes landing on a side, so that pane can refresh. */
  landed: Record<Side, number>;
  start: (from: Side, sources: string[], destinationDir: string) => Promise<void>;
  cancel: (id: string) => Promise<void>;
  clearFinished: () => Promise<void>;
}

const TransferContext = createContext<TransferValue | null>(null);
const FINISHED = new Set(['completed', 'failed', 'cancelled']);

const label = (e: string) => (e === 'browser' ? 'your browser' : `Server ${e}`);

export function TransferProvider({ children }: { children: ReactNode }) {
  const [byId, setById] = useState<Map<string, TransferSnapshot>>(new Map());
  const [landed, setLanded] = useState<Record<Side, number>>({ A: 0, B: 0 });
  const [settings, setSettings] = useState<TransferSettings>({
    conflict: 'skip',
    permissions: { strategy: 'preserve' },
  });
  const seenFinished = useRef(new Set<string>());

  useEffect(() => {
    const onUpdate = (s: TransferSnapshot) => {
      setById((prev) => {
        const next = new Map(prev);
        next.set(s.id, s);
        return next;
      });
      if (!FINISHED.has(s.status) || seenFinished.current.has(s.id)) return;
      seenFinished.current.add(s.id);
      if (s.destination === 'A' || s.destination === 'B') {
        const side = s.destination;
        setLanded((l) => ({ ...l, [side]: l[side] + 1 }));
      }
      const route = `${label(s.source)} to ${label(s.destination)}`;
      if (s.status === 'completed') {
        const extra = [
          s.skippedFiles > 0 ? `${s.skippedFiles} skipped because they already existed` : '',
          s.warnings.length > 0 ? `${s.warnings.length} warning${s.warnings.length > 1 ? 's' : ''}` : '',
        ].filter(Boolean);
        const msg = `${s.kind === 'download' ? 'Downloaded' : s.kind === 'upload' ? 'Uploaded' : 'Transferred'} ${s.name}`;
        if (s.warnings.length > 0) toast.warning(msg, { description: [route, ...extra].join('. ') });
        else toast.success(msg, { description: [route, ...extra].join('. ') });
      } else if (s.status === 'failed') {
        toast.error(`${s.name} failed`, { description: s.error?.message ?? route });
      }
    };
    const onReset = () => {
      setById(new Map());
      seenFinished.current.clear();
    };
    socket.on('transfer:update', onUpdate);
    socket.on('session:ready', onReset);
    return () => {
      socket.off('transfer:update', onUpdate);
      socket.off('session:ready', onReset);
    };
  }, []);

  const start = useCallback(
    async (from: Side, sources: string[], destinationDir: string) => {
      try {
        await api.startTransfer(from, sources, destinationDir, settings);
      } catch (e) {
        toast.error('Transfer could not start', { description: errorMessage(e) });
      }
    },
    [settings],
  );

  const cancel = useCallback(async (id: string) => {
    try {
      await api.cancelTransfer(id);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, []);

  const clearFinished = useCallback(async () => {
    await api.clearTransfers().catch(() => undefined);
    setById((prev) => new Map([...prev].filter(([, s]) => !FINISHED.has(s.status))));
  }, []);

  const transfers = useMemo(() => [...byId.values()].sort((a, b) => b.createdAt - a.createdAt), [byId]);
  const activeCount = useMemo(() => transfers.filter((t) => !FINISHED.has(t.status)).length, [transfers]);

  const value = useMemo<TransferValue>(
    () => ({ transfers, activeCount, settings, setSettings, landed, start, cancel, clearFinished }),
    [transfers, activeCount, settings, landed, start, cancel, clearFinished],
  );
  return <TransferContext.Provider value={value}>{children}</TransferContext.Provider>;
}

export function useTransfers(): TransferValue {
  const ctx = useContext(TransferContext);
  if (!ctx) throw new Error('useTransfers must be used inside TransferProvider');
  return ctx;
}
