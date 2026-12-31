'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type Delivery =
  'idle' | 'requested' | 'not-ready' | 'unavailable' | 'missing';

interface SaveProps {
  src: string;
  label?: string;
  takeAutoSave?: () => boolean;
  delivery: Delivery;
  setDelivery: (state: Delivery) => void;
  onRefresh: () => void;
  onExit: () => void;
  refreshing: boolean;
}

export const deliveryMessages: Record<Delivery, string> = {
  idle: '文件已通过校验，可以保存到本地。',
  requested: '请查看浏览器下载列表。若下载未开始，可手动保存。',
  'not-ready': '文件尚未就绪，请先刷新任务状态。',
  unavailable: '暂时无法领取文件，请稍后重试。无需重复提交。',
  missing: '未找到文件，请刷新任务状态。',
};

export function SaveFile({
  src,
  label = '保存 MP4',
  takeAutoSave,
  delivery,
  setDelivery,
  onRefresh,
  onExit,
  refreshing,
}: SaveProps) {
  const [attempt, setAttempt] = useState(0);
  const refresh = delivery === 'not-ready' || delivery === 'missing';
  const requestFile = useCallback(() => {
    setDelivery('requested');
    setAttempt((n) => n + 1);
  }, [setDelivery]);

  useEffect(() => {
    if (delivery !== 'idle' || !takeAutoSave) return;
    // Wait for the visible receipt. Navigation or a manual action before
    // paint cancels this handoff without consuming a second download.
    const frame = requestAnimationFrame(() => {
      if (takeAutoSave()) requestFile();
    });
    return () => cancelAnimationFrame(frame);
  }, [delivery, requestFile, takeAutoSave]);

  // A 200 response is an attachment, handed straight to the browser. Only an
  // error document loads in the target frame. Never buffer an MP4 in JS.
  function handleDocument(frame: HTMLIFrameElement) {
    if (frame.contentDocument?.URL === 'about:blank') return;
    let status: unknown;
    try {
      const error: unknown = JSON.parse(
        frame.contentDocument?.body.innerText ?? '',
      );
      if (error && typeof error === 'object' && 'status' in error)
        status = error.status;
    } catch {
      // Connection errors can produce a browser-owned document.
    }
    if (status === 401 || status === 403) return onExit();
    setDelivery(
      status === 409 ? 'not-ready' : status === 404 ? 'missing' : 'unavailable',
    );
  }
  return (
    <>
      {refresh ? (
        <Button
          size="action"
          className="max-sm:w-full"
          variant="secondary"
          disabled={refreshing}
          onClick={() => {
            onRefresh();
            setDelivery('idle');
          }}
        >
          刷新状态
          <RefreshCw data-icon="inline-end" />
        </Button>
      ) : (
        <Button
          size="action"
          className="max-sm:w-full"
          disabled={refreshing}
          onClick={() => {
            takeAutoSave?.();
            requestFile();
          }}
        >
          {delivery === 'unavailable' ? '重新领取' : label}
          <Download data-icon="inline-end" />
        </Button>
      )}
      {attempt > 0 && delivery === 'requested' && (
        <iframe
          key={attempt}
          hidden
          title="文件领取"
          src={src}
          onLoad={(event) => handleDocument(event.currentTarget)}
          onError={() => setDelivery('unavailable')}
        />
      )}
    </>
  );
}
