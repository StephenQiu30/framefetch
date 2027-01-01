'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createApiDownloadsPost } from '@/api/generated/createApiDownloadsPost';
import { statusApiDownloadsJobIdGet } from '@/api/generated/statusApiDownloadsJobIdGet';
import { RequestError } from '@/api/request';
import { type Job, jobPattern, publicLink, validFile } from './contract';

type Notice = 'unknown' | 'offline' | 'missing';
type Operation = 'submit' | 'lookup' | 'poll';

const invalidLink = '请检查链接，使用单条公开视频地址。';
const invalidId = '请输入完整的任务编号。';

export function useDownload(
  lookup: boolean,
  pollEnabled: boolean,
  exit: () => void,
) {
  const [input, setInput] = useState('');
  const [job, setJob] = useState<Job & { checkedAt: Date }>();
  const [fieldError, setFieldError] = useState<{ message: string }>();
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState<Operation>();
  const controller = useRef<AbortController | null>(null);

  // Only this submission can arm an automatic save. A late receipt must
  // not restore permission after the tab or document has been hidden.
  const autoSave = useRef<AbortController | string | null>(null);
  useLayoutEffect(() => {
    function stop() {
      autoSave.current = null;
    }
    if (!pollEnabled) stop();
    document.addEventListener('visibilitychange', stop);
    return () => {
      document.removeEventListener('visibilitychange', stop);
      stop();
    };
  }, [pollEnabled]);

  const takeAutoSave = useCallback(() => {
    if (!job || job.status !== 'completed' || autoSave.current !== job.id)
      return false;
    autoSave.current = null;
    return pollEnabled && !document.hidden;
  }, [job, pollEnabled]);

  // Next.js can keep the previous route's DOM in a hidden React Activity.
  // Clear its private state on departure, even if another tab signs out later.
  useLayoutEffect(() => {
    function clear() {
      autoSave.current = null;
      controller.current?.abort();
      controller.current = null;
      setInput('');
      setJob(undefined);
      setFieldError(undefined);
      setNotice(undefined);
      setBusy(undefined);
    }
    window.addEventListener('pagehide', clear);
    return () => {
      window.removeEventListener('pagehide', clear);
      clear();
    };
  }, []);

  const change = useCallback(
    (value: string) => {
      autoSave.current = null;
      if (lookup) {
        controller.current?.abort();
        controller.current = null;
        setBusy(undefined);
        setJob(undefined);
      }
      // Editing the next link must not resume a disconnected task.
      setNotice((previous) =>
        lookup || previous === 'unknown' ? undefined : previous,
      );
      setInput(value);
      setFieldError(undefined);
    },
    [lookup],
  );

  const request = useCallback(
    async (operation: Operation, value: string) => {
      const submit = operation === 'submit';
      if (controller.current) return;
      if (submit ? !publicLink(value) : !jobPattern.test(value)) {
        setFieldError({ message: submit ? invalidLink : invalidId });
        return;
      }
      const current = new AbortController();
      const { signal } = current;
      controller.current = current;
      if (operation !== 'poll')
        autoSave.current =
          submit && pollEnabled && !document.hidden ? current : null;
      setBusy(operation);
      // A new submission must never show another job as its receipt.
      if (submit || lookup) setFieldError(undefined);
      if (submit) {
        setJob(undefined);
        setNotice(undefined);
      }
      try {
        if (submit) {
          const result = await createApiDownloadsPost(
            { url: value },
            { signal },
          );
          if (signal.aborted) return;
          if (
            !result ||
            !jobPattern.test(result.id) ||
            result.status !== 'queued'
          )
            throw new Error('Invalid receipt');
          if (autoSave.current === current) autoSave.current = result.id;
          setJob({
            id: result.id,
            status: result.status,
            checkedAt: new Date(),
          });
          setInput('');
        } else {
          const id = value.toLowerCase();
          const result = await statusApiDownloadsJobIdGet(
            { job_id: id },
            { signal },
          );
          if (signal.aborted) return;
          if (
            !result ||
            result.id !== id ||
            !['queued', 'running', 'completed', 'failed'].includes(
              result.status,
            ) ||
            (result.status === 'completed' && !validFile(result.result))
          )
            throw new Error('Invalid status');
          if (result.status === 'failed') autoSave.current = null;
          setJob({ ...result, checkedAt: new Date() });
        }
        setNotice(undefined);
      } catch (error) {
        if (signal.aborted) return;
        autoSave.current = null;
        const status = error instanceof RequestError ? error.status : undefined;
        if (status === 401 || status === 403) {
          exit();
          return;
        }
        if (status === 422 || status === 413 || status === 404) {
          if (!submit) setJob(undefined);
          if (lookup || submit) {
            setNotice(undefined);
            setFieldError({
              message: submit
                ? invalidLink
                : status === 404
                  ? '未找到任务，请核对编号。'
                  : invalidId,
            });
          } else {
            setNotice('missing');
          }
        } else {
          setNotice(submit ? 'unknown' : 'offline');
        }
      } finally {
        if (controller.current === current) {
          controller.current = null;
          setBusy(undefined);
        }
      }
    },
    [exit, lookup, pollEnabled],
  );

  // Timed reads only. Every write requires a fresh, explicit submission.
  useEffect(() => {
    if (
      !pollEnabled ||
      busy ||
      notice ||
      !job ||
      (job.status !== 'running' && job.status !== 'queued')
    )
      return;
    const id = job.id;
    let timer: number;
    function schedule() {
      window.clearTimeout(timer);
      if (!document.hidden)
        timer = window.setTimeout(() => void request('poll', id), 4000);
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [pollEnabled, busy, notice, job, request]);

  return {
    input,
    job,
    fieldError,
    notice,
    busy,
    change,
    takeAutoSave,
    openJob: (id: string) => {
      change(id);
      void request('lookup', id);
    },
    submit: () => {
      if (input.trim() && notice !== 'unknown')
        return request(lookup ? 'lookup' : 'submit', input.trim());
    },
    refresh: () => job && request('lookup', job.id),
  };
}
