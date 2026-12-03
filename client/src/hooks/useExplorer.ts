import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '@/contexts/SessionContext';
import { useTransfers } from '@/contexts/TransferContext';
import { isDirLike, parentOf } from '@/lib/files';
import { api } from '@/services/api';
import { errorMessage } from '@/services/socket';
import type { FileItem, Side, SideStatus } from '@/types';

export type SortKey = 'name' | 'size' | 'modifiedAt';
export interface SortState {
  key: SortKey;
  dir: 'asc' | 'desc';
}

export interface Explorer {
  side: Side;
  status: SideStatus;
  connected: boolean;
  path: string;
  root: string;
  items: FileItem[];
  visible: FileItem[];
  loading: boolean;
  error: string | null;
  filter: string;
  setFilter: (v: string) => void;
  sort: SortState;
  toggleSort: (key: SortKey) => void;
  selected: Set<string>;
  selectedItems: FileItem[];
  select: (item: FileItem, mode: 'single' | 'toggle' | 'range') => void;
  setSelection: (paths: string[]) => void;
  selectAll: () => void;
  clearSelection: () => void;
  navigate: (path: string) => Promise<void>;
  open: (item: FileItem) => void;
  up: () => void;
  refresh: (silent?: boolean) => Promise<void>;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function useExplorer(side: Side): Explorer {
  const { statuses } = useSession();
  const { landed } = useTransfers();
  const status = statuses[side];
  const connected = status.state === 'connected';

  const [path, setPath] = useState('/');
  const [root, setRoot] = useState('/');
  const [items, setItems] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<SortState>({ key: 'name', dir: 'asc' });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const requestId = useRef(0);
  const pathRef = useRef(path);
  pathRef.current = path;

  const load = useCallback(
    async (target: string, silent = false) => {
      const id = ++requestId.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const listing = await api.list(side, target);
        if (id !== requestId.current) return;
        const changedDir = listing.path !== pathRef.current;
        setItems(listing.items);
        setPath(listing.path);
        setRoot(listing.root);
        if (changedDir) {
          setSelected(new Set());
          setFilter('');
          anchor.current = null;
        } else {
          const still = new Set(listing.items.map((i) => i.path));
          setSelected((prev) => new Set([...prev].filter((p) => still.has(p))));
        }
      } catch (e) {
        if (id !== requestId.current) return;
        setError(errorMessage(e));
        if (!silent) setItems([]);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [side],
  );

  // Open the starting folder whenever a new connection is established.
  useEffect(() => {
    if (connected) {
      const start = status.initialPath ?? status.root ?? '/';
      setPath(start);
      pathRef.current = '';
      void load(start);
    } else {
      requestId.current++;
      setItems([]);
      setSelected(new Set());
      setError(null);
      setLoading(false);
      setFilter('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, status.connectedAt]);

  // Refresh quietly when a transfer or upload lands on this side.
  const landedCount = landed[side];
  useEffect(() => {
    if (connected && landedCount > 0) void load(pathRef.current, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landedCount]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q ? items.filter((i) => i.name.toLowerCase().includes(q)) : [...items];
    const factor = sort.dir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      const dirs = Number(isDirLike(b)) - Number(isDirLike(a));
      if (dirs !== 0) return dirs;
      if (sort.key === 'size') return (a.size - b.size) * factor || collator.compare(a.name, b.name);
      if (sort.key === 'modifiedAt') return (a.modifiedAt - b.modifiedAt) * factor || collator.compare(a.name, b.name);
      return collator.compare(a.name, b.name) * factor;
    });
  }, [items, filter, sort]);

  const select = useCallback(
    (item: FileItem, mode: 'single' | 'toggle' | 'range') => {
      setSelected((prev) => {
        if (mode === 'single') {
          anchor.current = item.path;
          return new Set([item.path]);
        }
        if (mode === 'toggle') {
          anchor.current = item.path;
          const next = new Set(prev);
          if (next.has(item.path)) next.delete(item.path);
          else next.add(item.path);
          return next;
        }
        const paths = visible.map((i) => i.path);
        const from = anchor.current ? paths.indexOf(anchor.current) : -1;
        const to = paths.indexOf(item.path);
        if (from < 0 || to < 0) {
          anchor.current = item.path;
          return new Set([item.path]);
        }
        const [a, b] = from < to ? [from, to] : [to, from];
        return new Set([...prev, ...paths.slice(a, b + 1)]);
      });
    },
    [visible],
  );

  const navigate = useCallback((target: string) => load(target), [load]);
  const open = useCallback((item: FileItem) => (isDirLike(item) ? void load(item.path) : undefined), [load]);
  const up = useCallback(() => {
    if (pathRef.current !== root) void load(parentOf(pathRef.current));
  }, [load, root]);

  const selectedItems = useMemo(() => items.filter((i) => selected.has(i.path)), [items, selected]);

  return {
    side,
    status,
    connected,
    path,
    root,
    items,
    visible,
    loading,
    error,
    filter,
    setFilter,
    sort,
    toggleSort: (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' })),
    selected,
    selectedItems,
    select,
    setSelection: (paths) => setSelected(new Set(paths)),
    selectAll: () => setSelected(new Set(visible.map((i) => i.path))),
    clearSelection: () => setSelected(new Set()),
    navigate,
    open,
    up,
    refresh: (silent = false) => load(pathRef.current, silent),
  };
}
