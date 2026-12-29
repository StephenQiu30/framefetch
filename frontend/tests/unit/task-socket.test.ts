import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveTaskSocketUrl, taskSocket } from '@/lib/task-socket';
import {
  emitTaskSnapshot,
  emitTaskUpdate,
  MockWebSocket,
} from '../helpers/websocket';

describe('taskSocket snapshots', () => {
  afterEach(() => taskSocket.reset());

  it('leaves a silent connection after missing two advertised heartbeats', async () => {
    vi.useFakeTimers();
    const taskId = '44444444-4444-4444-8444-444444444444';
    const status = vi.fn();
    try {
      taskSocket.subscribe('analysis', taskId, 0, vi.fn(), status);
      await Promise.resolve();
      const socket = MockWebSocket.instances.at(-1);
      if (!socket) throw new Error('Missing connected socket');
      const emit = (event: Record<string, unknown>) =>
        socket.onmessage?.(
          new MessageEvent('message', { data: JSON.stringify(event) }),
        );
      emit({ type: 'hello', heartbeat_seconds: 15 });
      emit({ type: 'subscribed', task_type: 'analysis', task_id: taskId });
      await vi.advanceTimersByTimeAsync(15_000);
      emit({ type: 'heartbeat' });
      await vi.advanceTimersByTimeAsync(17_000);
      expect(socket.readyState).toBe(MockWebSocket.OPEN);
      expect(status).toHaveBeenLastCalledWith('connected');
      await vi.advanceTimersByTimeAsync(14_001);
      expect(status).toHaveBeenLastCalledWith('degraded');
      expect(socket.readyState).toBe(MockWebSocket.CLOSED);
    } finally {
      taskSocket.reset();
      vi.useRealTimers();
    }
  });

  it('reports an accepted or rejected subscription per task after the socket opens', async () => {
    const taskId = '44444444-4444-4444-8444-444444444444';
    const analysis = vi.fn();
    const download = vi.fn();
    taskSocket.subscribe('analysis', taskId, 0, vi.fn(), analysis);
    taskSocket.subscribe('download', taskId, 0, vi.fn(), download);
    await Promise.resolve();
    const socket = MockWebSocket.instances.at(-1);
    if (!socket) throw new Error('Missing shared socket');
    expect(analysis).toHaveBeenLastCalledWith('connecting');
    expect(download).toHaveBeenLastCalledWith('connecting');
    const reply = (type: string, taskType: string) =>
      socket.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({ type, task_type: taskType, task_id: taskId }),
        }),
      );
    reply('subscribed', 'analysis');
    reply('subscription.rejected', 'download');
    expect(analysis).toHaveBeenLastCalledWith('connected');
    expect(download).toHaveBeenLastCalledWith('degraded');
    const another = vi.fn();
    taskSocket.subscribe('download', taskId, 0, vi.fn(), another);
    expect(another).toHaveBeenLastCalledWith('degraded');
    expect(socket.sent).toHaveLength(2);
    reply('subscribed', 'download');
    expect(another).toHaveBeenLastCalledWith('connected');
  });

  it('releases the server subscription only after the last listener leaves', async () => {
    const taskId = '44444444-4444-4444-8444-444444444444';
    const first = taskSocket.subscribe('analysis', taskId, 0, vi.fn());
    await Promise.resolve();
    const second = taskSocket.subscribe('analysis', taskId, 0, vi.fn());
    const remaining = taskSocket.subscribe('download', taskId, 0, vi.fn());
    const socket = MockWebSocket.instances.at(-1);
    if (!socket) throw new Error('Missing shared socket');
    first();
    expect(socket.sent).toHaveLength(2);
    second();
    expect(JSON.parse(socket.sent.at(-1) ?? 'null')).toEqual({
      type: 'unsubscribe',
      tasks: [{ task_type: 'analysis', task_id: taskId }],
    });
    expect(socket.readyState).toBe(MockWebSocket.OPEN);
    remaining();
    expect(socket.readyState).toBe(MockWebSocket.CLOSED);
  });

  it('ignores queued messages and cleanups from a previous session', async () => {
    const taskId = '44444444-4444-4444-8444-444444444444';
    const stale = taskSocket.subscribe('analysis', taskId, 0, vi.fn());
    await Promise.resolve();
    const old = MockWebSocket.instances.at(-1);
    if (!old) throw new Error('Missing old session socket');
    taskSocket.reset();
    const listener = vi.fn();
    taskSocket.subscribe('analysis', taskId, 0, listener);
    await Promise.resolve();
    old.onmessage?.(
      new MessageEvent('message', {
        data: JSON.stringify({
          type: 'task.updated',
          task_type: 'analysis',
          task_id: taskId,
          version: 1,
        }),
      }),
    );
    expect(listener).not.toHaveBeenCalled();
    stale();
    emitTaskUpdate('analysis', taskId, 1);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('accepts a recovery snapshot across a large version gap', async () => {
    const listener = vi.fn();
    const taskId = '44444444-4444-4444-8444-444444444444';
    taskSocket.subscribe('analysis', taskId, 1, listener);
    await Promise.resolve();

    emitTaskSnapshot('analysis', taskId, 130);
    emitTaskUpdate('analysis', taskId, 131);

    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls[0]?.[0]).toMatchObject({
      type: 'task.snapshot',
      version: 130,
    });
    const sent = MockWebSocket.instances.at(-1)?.sent ?? [];
    expect(sent.filter((message) => message.includes('"resync"'))).toHaveLength(
      0,
    );
  });

  it('uses the same origin in local development', () => {
    expect(
      resolveTaskSocketUrl({
        location: {
          origin: 'http://localhost:8101',
        },
      }),
    ).toBe('ws://localhost:8101/api/ws/tasks');
  });

  it('uses the secure same-origin task path in production', () => {
    expect(
      resolveTaskSocketUrl({
        location: {
          origin: 'https://frontend.example.com',
        },
      }),
    ).toBe('wss://frontend.example.com/api/ws/tasks');
  });

  it('leaves connecting state and schedules recovery after a stalled handshake', async () => {
    vi.useFakeTimers();
    MockWebSocket.autoOpen = false;
    const statusListener = vi.fn();
    const unsubscribe = taskSocket.subscribe(
      'download',
      '55555555-5555-4555-8555-555555555555',
      0,
      vi.fn(),
      statusListener,
    );
    try {
      expect(statusListener).toHaveBeenLastCalledWith('connecting');
      await vi.advanceTimersByTimeAsync(8_001);
      expect(statusListener).toHaveBeenLastCalledWith('degraded');
      expect(MockWebSocket.instances[0]?.readyState).toBe(MockWebSocket.CLOSED);
    } finally {
      unsubscribe();
      MockWebSocket.autoOpen = true;
      vi.useRealTimers();
    }
  });
});
