export enum TaskSocketStatusCode {
  Connecting = 'connecting',
  Connected = 'connected',
  Degraded = 'degraded',
  Disconnected = 'disconnected',
}

type TaskType = 'analysis' | 'download';
type Listener = (event: Record<string, unknown>) => void;
type StatusListener = (status: TaskSocketStatusCode) => void;
type Subscription = {
  taskType: TaskType;
  taskId: string;
  version: number;
  status: TaskSocketStatusCode;
  listeners: Set<{ listener: Listener; statusListener?: StatusListener }>;
};

const CONNECT_TIMEOUT_MS = 8_000;

export function resolveTaskSocketUrl({
  location = window.location,
}: {
  location?: Pick<Location, 'origin'>;
} = {}): string {
  const origin = new URL(location.origin);
  origin.protocol =
    origin.protocol === 'https:' || origin.protocol === 'wss:' ? 'wss:' : 'ws:';
  origin.pathname = '/api/ws/tasks';
  origin.search = '';
  origin.hash = '';
  return origin.toString();
}

class TaskSocketManager {
  private socket: WebSocket | null = null;
  private subscriptions = new Map<string, Subscription>();
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private deadline: number | null = null;
  private idleTimeoutMs = CONNECT_TIMEOUT_MS;

  subscribe(
    taskType: TaskType,
    taskId: string,
    version: number,
    listener: Listener,
    statusListener?: StatusListener,
  ) {
    const key = `${taskType}:${taskId}`;
    const existing = this.subscriptions.get(key);
    const current: Subscription = existing ?? {
      taskType,
      taskId,
      version,
      status:
        this.reconnectTimer === null
          ? TaskSocketStatusCode.Connecting
          : TaskSocketStatusCode.Degraded,
      listeners: new Set(),
    };
    current.version = Math.max(current.version, version);
    const handle = { listener, statusListener };
    current.listeners.add(handle);
    this.subscriptions.set(key, current);
    statusListener?.(current.status);
    this.connect();
    if (!existing && this.socket?.readyState === WebSocket.OPEN)
      this.sendSubscribe(current);
    return () => {
      if (this.subscriptions.get(key) !== current) return;
      current.listeners.delete(handle);
      if (current.listeners.size > 0) return;
      this.subscriptions.delete(key);
      if (this.subscriptions.size === 0) this.disconnect();
      else if (this.socket?.readyState === WebSocket.OPEN) {
        this.socket.send(
          JSON.stringify({
            type: 'unsubscribe',
            tasks: [{ task_type: taskType, task_id: taskId }],
          }),
        );
      }
    };
  }

  reset() {
    this.disconnect();
    this.subscriptions.clear();
    this.reconnectAttempt = 0;
  }

  private connect() {
    if (
      typeof window === 'undefined' ||
      this.socket ||
      this.reconnectTimer !== null
    )
      return;
    this.setStatus(TaskSocketStatusCode.Connecting);
    let socket: WebSocket;
    try {
      socket = new WebSocket(resolveTaskSocketUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    this.idleTimeoutMs = CONNECT_TIMEOUT_MS;
    this.watchDeadline(socket);
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.watchDeadline(socket);
      for (const subscription of this.subscriptions.values()) {
        this.sendSubscribe(subscription);
      }
    };
    socket.onmessage = (message) => {
      if (this.socket !== socket) return;
      this.receive(message.data);
      if (this.socket === socket) this.watchDeadline(socket);
    };
    socket.onerror = () => {
      if (this.socket === socket) this.setStatus(TaskSocketStatusCode.Degraded);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.clearDeadline();
      this.socket = null;
      if (event.code === 4401) {
        this.reset();
        return;
      }
      if (this.subscriptions.size > 0) this.scheduleReconnect();
      else this.setStatus(TaskSocketStatusCode.Disconnected);
    };
  }

  private receive(raw: string) {
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!event || typeof event !== 'object') return;
    if (event.type === 'hello') {
      const seconds = Number(event.heartbeat_seconds);
      if (Number.isFinite(seconds) && seconds >= 1 && seconds <= 300) {
        this.idleTimeoutMs = 2 * seconds * 1_000 + 1_000;
        this.reconnectAttempt = 0;
      }
      return;
    }
    if (event.type === 'resync.required') {
      for (const subscription of this.subscriptions.values()) {
        this.sendSubscribe(subscription, 'resync');
      }
      return;
    }
    const taskType = String(event.task_type) as TaskType;
    const taskId = String(event.task_id);
    const subscription = this.subscriptions.get(`${taskType}:${taskId}`);
    if (!subscription) return;
    if (event.type === 'subscribed' || event.type === 'subscription.rejected') {
      this.setStatus(
        event.type === 'subscribed'
          ? TaskSocketStatusCode.Connected
          : TaskSocketStatusCode.Degraded,
        subscription,
      );
      return;
    }
    if (event.type !== 'task.updated' && event.type !== 'task.snapshot') return;
    const version = Number(event.version);
    if (!Number.isSafeInteger(version)) return;
    if (version <= subscription.version) return;
    if (event.type === 'task.updated' && version > subscription.version + 1) {
      this.sendSubscribe(subscription, 'resync');
      return;
    }
    subscription.version = version;
    for (const { listener } of subscription.listeners) listener(event);
  }

  private sendSubscribe(subscription: Subscription, type = 'subscribe') {
    this.socket?.send(
      JSON.stringify({
        type,
        tasks: [
          {
            task_type: subscription.taskType,
            task_id: subscription.taskId,
            after_version: subscription.version,
          },
        ],
      }),
    );
  }

  private scheduleReconnect() {
    this.setStatus(TaskSocketStatusCode.Degraded);
    const base = Math.min(30_000, 1_000 * 2 ** this.reconnectAttempt++);
    const delay = base + Math.floor(Math.random() * Math.min(1_000, base / 4));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private disconnect() {
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.clearDeadline();
    const socket = this.socket;
    this.socket = null;
    socket?.close(1000, 'no subscriptions');
    this.setStatus(TaskSocketStatusCode.Disconnected);
  }

  private watchDeadline(socket: WebSocket) {
    this.clearDeadline();
    this.deadline = window.setTimeout(() => {
      if (this.socket !== socket) return;
      this.setStatus(TaskSocketStatusCode.Degraded);
      socket.close();
    }, this.idleTimeoutMs);
  }

  private clearDeadline() {
    if (this.deadline !== null) window.clearTimeout(this.deadline);
    this.deadline = null;
  }

  private setStatus(status: TaskSocketStatusCode, target?: Subscription) {
    for (const current of target ? [target] : this.subscriptions.values()) {
      if (current.status === status) continue;
      current.status = status;
      for (const { statusListener } of current.listeners)
        statusListener?.(status);
    }
  }
}

export const taskSocket = new TaskSocketManager();
