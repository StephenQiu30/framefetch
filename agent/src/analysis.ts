import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Gateway, resolveModel } from './gateway.js';
import { PiStep } from './step.js';
import { PostgresJournal } from './journal.js';
import type { PrismaClient } from '@prisma/client';

// A journal is bound to one leased run and attempt by the execution owner.
// begin must atomically check ownership, reserve budget and insert the step.
export interface RunJournal {
  begin(key: string, digest: string): Promise<
    { status: 'new' | 'unknown' | 'failed' } | { status: 'replay'; value: string }
  >;
  complete(key: string, digest: string, value: string): Promise<void>;
}

@Injectable()
export class Analysis {
  constructor(private readonly pi: PiStep, private readonly gateway: Gateway) {}

  runLeased(db: PrismaClient, lease: { runId: string; owner: string; attempt: number },
            step: Parameters<Analysis['run']>[1], getCredential: () => Promise<string>) {
    const journal = new PostgresJournal(db, { ...lease, binding: step.binding });
    return this.run(journal, step, getCredential);
  }

  async run(journal: RunJournal, step: {
    key: string; engine: string; baseUrl: string; model: string; instructions: string; input: string;
    binding: string; signal: AbortSignal;
  }, getCredential: () => Promise<string>) {
    const { key, instructions, input, signal } = step;
    signal.throwIfAborted();
    const model = resolveModel(step.engine, step.baseUrl, step.model);
    if (!step.binding ||
        !key || key.length > 64 || !instructions.trim() || !input.trim() ||
        input.length + instructions.length > 64000) throw Error('invalid_step');
    const digest = createHash('sha256')
      .update(JSON.stringify([step.binding, model.provider, model.baseUrl, model.id, instructions, input])).digest('hex');
    const stored = await journal.begin(key, digest);
    signal.throwIfAborted();
    if (stored.status === 'replay') return stored.value;
    if (stored.status !== 'new') throw Error('step_' + stored.status);
    // Any failure from here leaves the reservation for reconciliation.
    const apiKey = await getCredential().catch(() => { throw Error('credential_unavailable'); });
    if (!apiKey.trim()) throw Error('credential_unavailable');
    const value = await this.pi.execute(model, this.gateway.bind(model, apiKey).run,
      instructions, input, signal);
    signal.throwIfAborted();
    await journal.complete(key, digest, value);
    return value;
  }
}
