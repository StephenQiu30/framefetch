'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const channelName = 'framefetch-session';

export function useSession(expires: number | null) {
  const broadcast = useRef<BroadcastChannel | null>(null);
  const [error, setError] = useState('');
  const [closing, setClosing] = useState(false);
  const exit = useCallback(() => {
    setClosing(true);
    window.location.replace('/login');
  }, []);

  useEffect(() => {
    if (!expires) return;
    const timer = window.setTimeout(exit, Math.max(expires - Date.now(), 0));
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel(channelName);
    broadcast.current = channel;
    if (channel) channel.onmessage = exit;
    const controller = new AbortController();
    async function check() {
      if (document.hidden) return;
      try {
        const response = await fetch('/api/session', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) exit();
        else
          setError(response.ok ? '' : '暂时无法确认登录状态，请刷新后重试。');
      } catch {
        if (!controller.signal.aborted)
          setError('暂时无法确认登录状态，请检查网络后刷新。');
      }
    }
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pageshow', check);
    // A restored route may have missed logout messages while it was hidden.
    void check();
    return () => {
      window.clearTimeout(timer);
      channel?.close();
      broadcast.current = null;
      controller.abort();
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pageshow', check);
    };
  }, [expires, exit]);

  async function logout() {
    setClosing(true);
    try {
      const response = await fetch('/api/session', {
        method: 'DELETE',
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        broadcast.current?.postMessage('logout');
        window.location.replace('/');
        return;
      }
    } catch {
      // Keep the user informed if the server did not confirm revocation.
    }
    setError('退出未确认，请检查网络后重试。');
    setClosing(false);
  }
  return { closing, logout, error, exit };
}
