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

type Feedback = { kind: 'invalid' | 'unknown' | 'offline'; text: string };
type Operation = 'submit' | 'lookup' | 'poll';

export function useDownload(
  lookup: boolean,
  active: boolean,
  exit: () => void,
) {
  const [input, setInput] = useState('');
  const [job, setJob] = useState<Job>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [busy, setBusy] = useState<Operation>();
  const controller = useRef<AbortController | null>(null);

  // Next.js can keep the previous route's DOM in a hidden React Activity.
  // Clear its private state on departure, even if another tab signs out later.
  useLayoutEffect(() => {
    function clear() {
      controller.current?.abort();
      controller.current = null;
      setInput('');
      setJob(undefined);
      setFeedback(undefined);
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
      if (lookup) {
        controller.current?.abort();
        controller.current = null;
        setBusy(undefined);
        setJob(undefined);
      }
      setInput(value);
      setFeedback(undefined);
    },
    [lookup],
  );

  const request = useCallback(
    async (operation: Operation, value: string) => {
      const submit = operation === 'submit';
      if (controller.current) return;
      if (submit ? !publicLink(value) : !jobPattern.test(value)) {
        setFeedback({
          kind: 'invalid',
          text: submit
            ? '请检查链接，使用单条公开视频地址。'
            : '请输入完整的任务编号。',
        });
        return;
      }
      const current = new AbortController();
      const { signal } = current;
      controller.current = current;
      setBusy(operation);
      // A new submission must never show another job as its receipt.
      if (submit) setJob(undefined);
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
          setJob({ id: result.id, status: result.status });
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
          setJob(result);
        }
        setFeedback(undefined);
      } catch (error) {
        if (signal.aborted) return;
        const status = error instanceof RequestError ? error.status : undefined;
        if (status === 401 || status === 403) {
          exit();
          return;
        }
        if (status === 422 || status === 413 || status === 404) {
          if (!submit) setJob(undefined);
          setFeedback({
            kind: 'invalid',
            text: submit
              ? '请检查链接，使用单条公开视频地址。'
              : status === 404
                ? '未找到任务，请核对编号。'
                : '请输入完整的任务编号。',
          });
        } else if (submit) {
          setFeedback({
            kind: 'unknown',
            text: '尚未确认是否受理，请勿重复提交。已有编号可在「查询任务」中查看。',
          });
        } else {
          setFeedback({
            kind: 'offline',
            text: '暂时无法查询，状态可能已过期。请检查连接后重试。',
          });
        }
      } finally {
        if (controller.current === current) {
          controller.current = null;
          setBusy(undefined);
        }
      }
    },
    [exit],
  );

  // Timed reads only. Every write requires a fresh, explicit submission.
  useEffect(() => {
    if (
      !active ||
      busy ||
      feedback ||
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
  }, [active, busy, feedback, job, request]);

  return {
    input,
    job,
    feedback,
    busy,
    change,
    submit: () => {
      if (input.trim() && feedback?.kind !== 'unknown')
        return request(lookup ? 'lookup' : 'submit', input.trim());
    },
    refresh: () => job && request('lookup', job.id),
  };
}
