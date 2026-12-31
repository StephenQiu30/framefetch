'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { RequestError } from '@/api/request';
import {
  importFailure,
  inspectSelection,
  inventory,
  removeImport,
  upload,
  type Inventory,
  type ImportReceipt,
  type Progress,
} from './client';

export function useImports(
  active: boolean,
  autoRefresh: boolean,
  exit: () => void,
) {
  const [library, setLibrary] = useState<Inventory>();
  const [file, setFile] = useState<File>();
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState('');
  const [syncError, setSyncError] = useState('');
  const [progress, setProgress] = useState<Progress>();
  const [removing, setRemoving] = useState(false);
  const action = useRef<AbortController | null>(null);
  const reading = useRef<AbortController | null>(null);
  const selection = useRef(0);

  const load = useCallback(async () => {
    reading.current?.abort();
    const current = new AbortController();
    reading.current = current;
    try {
      const data = await inventory(current.signal);
      if (!current.signal.aborted) {
        setLibrary(data);
        setSyncError('');
      }
    } catch (error) {
      if (current.signal.aborted) return;
      if (error instanceof RequestError && error.status === 401) exit();
      else setSyncError(importFailure(error));
    } finally {
      if (reading.current === current) reading.current = null;
    }
  }, [exit]);

  const pending = library?.items.some(
    (item) => item.status === 'checking' || item.status === 'queued',
  );
  const refresh = useCallback(() => {
    if (!document.hidden && !reading.current && !action.current) void load();
  }, [load]);
  useEffect(() => {
    if (!active) return;
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
      reading.current?.abort();
      reading.current = null;
    };
  }, [active, refresh]);
  useEffect(() => {
    if (!active || !autoRefresh || !pending || syncError) return;
    const timer = window.setInterval(refresh, 4000);
    return () => window.clearInterval(timer);
  }, [active, autoRefresh, pending, syncError, refresh]);

  const clear = useCallback(() => {
    selection.current++;
    setFile(undefined);
    setConfirmed(false);
    setMessage('');
  }, []);
  useLayoutEffect(() => {
    const reset = () => {
      action.current?.abort();
      reading.current?.abort();
      action.current = reading.current = null;
      setProgress(undefined);
      setRemoving(false);
      setLibrary(undefined);
      setSyncError('');
      clear();
    };
    window.addEventListener('pagehide', reset);
    return () => {
      window.removeEventListener('pagehide', reset);
      reset();
    };
  }, [clear]);

  async function choose(input: File) {
    if (!library || action.current) return;
    clear();
    const selected = selection.current;
    try {
      const error = await inspectSelection(input, library.max_bytes);
      if (selected !== selection.current) return;
      if (error) setMessage(error);
      else setFile(input);
    } catch {
      if (selected === selection.current)
        setMessage('无法读取此文件，请重新选择。');
    }
  }

  async function run(operation: (signal: AbortSignal) => Promise<void>) {
    if (action.current) return;
    const current = new AbortController();
    action.current = current;
    reading.current?.abort();
    setMessage('');
    try {
      await operation(current.signal);
    } catch (error) {
      if (current.signal.aborted) return;
      if (error instanceof RequestError && error.status === 401) exit();
      else setMessage(importFailure(error));
    } finally {
      if (action.current === current) {
        action.current = null;
        setProgress(undefined);
        setRemoving(false);
        void load();
      }
    }
  }

  function submit() {
    if (!file || !library || !confirmed || syncError) return;
    void run(async (signal) => {
      setProgress({ phase: 'hash', bytes: 0 });
      const item = await upload(file, library.part_bytes, signal, setProgress);
      if (signal.aborted) return;
      clear();
      setMessage(
        item.status === 'ready'
          ? '该视频已在我的素材中，无需重复上传。'
          : '传输完成。校验结果将在我的素材中显示。',
      );
    });
  }

  function pause() {
    action.current?.abort();
    setMessage('传输已暂停。请核对最新状态，重新确认原文件可继续上传。');
    setConfirmed(false);
  }

  function remove(item: ImportReceipt) {
    void run(async (signal) => {
      setRemoving(true);
      await removeImport(item, signal);
      if (!signal.aborted)
        setMessage(
          item.status === 'ready' ? '素材已删除。' : '已移除本次导入。',
        );
    });
  }

  return {
    library,
    file,
    progress,
    confirmed,
    setConfirmed,
    choose,
    clear,
    submit,
    pause,
    remove,
    load,
    message,
    syncError,
    busy: !!progress || removing,
  };
}
