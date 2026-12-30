import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import type { PrismaClient } from '@prisma/client';
import type { Capabilities } from './analysis.js';

export function gatewayAvailable() {
  return new Promise<boolean>(resolve => {
    const request = get({ socketPath: '/run/framefetch/gateway.sock', path: '/health/live',
      signal: AbortSignal.timeout(2_000) }, response => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.once('error', () => resolve(false));
  });
}

// Serialise registration and revocation. A delayed heartbeat cannot resurrect a
// worker after it has given up its partition. The API also expires stale rows.
export class Availability {
  private readonly workerId = 'agent-' + randomUUID();
  private serial = Promise.resolve();
  private session?: AbortController;
  private lastKafka = 0;
  private lastRegistration = 0;
  private registered = false;
  private timer?: NodeJS.Timeout;

  constructor(private db: PrismaClient, private config: Capabilities,
              private probe = gatewayAvailable) {}

  get ready() {
    return this.assigned && this.registered &&
      Date.now() - this.lastRegistration < this.config.interval * 2000 + 5_000;
  }
  private get assigned() {
    return !!this.session && Date.now() - this.lastKafka < 30_000;
  }
  get signal() { return this.session?.signal ?? AbortSignal.abort(); }
  heartbeat() { this.lastKafka = Date.now(); }

  join(assigned: boolean) {
    this.session?.abort();
    this.session = assigned ? new AbortController() : undefined;
    this.lastRegistration = 0;
    this.heartbeat();
    clearInterval(this.timer);
    if (assigned) this.timer = setInterval(() => this.refresh(), this.config.interval * 1000);
    return this.refresh();
  }

  refresh() {
    this.serial = this.serial.then(async () => {
      const where = { workerId: this.workerId };
      if (!this.assigned || !await this.probe() || !this.assigned) {
        this.lastRegistration = 0;
        if (this.registered) await this.db.analysisWorkerHeartbeat.deleteMany({ where });
        this.registered = false;
        return;
      }
      const fields = { appVersion: this.config.version, messageSchemaVersion: this.config.schema,
        lastSeenAt: new Date() };
      this.registered = true;
      await this.db.analysisWorkerHeartbeat.upsert({ where, create: { ...where, ...fields }, update: fields });
      this.lastRegistration = Date.now();
    }).catch(() => {
      this.lastRegistration = 0;
      console.error('Agent worker registration unavailable');
    });
    return this.serial;
  }
}
