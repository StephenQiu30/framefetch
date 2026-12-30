import { setTimeout as delay } from 'node:timers/promises';
import type { PrismaClient } from '@prisma/client';
import { Kafka, logLevel, type EachMessagePayload } from 'kafkajs';
import { deliver, execute, NotSettled, type Capabilities } from './analysis.js';
import { Availability } from './availability.js';
import { inspect } from './preflight.js';

export const channel = { topic: 'framefetch.analysis', groupId: 'framefetch.analysis.workers' };

export class AnalysisConsumer {
  private consumer;
  private producer;
  private availability;
  private closing = false;
  private deadConnected = false;

  constructor(private db: PrismaClient, private config: Capabilities, brokers: string[],
              private subscription = channel) {
    const kafka = new Kafka({ clientId: 'framefetch-agent', brokers, logLevel: logLevel.NOTHING });
    this.consumer = kafka.consumer({ groupId: subscription.groupId, allowAutoTopicCreation: false,
      sessionTimeout: 30_000, heartbeatInterval: 2500 });
    this.producer = kafka.producer({ allowAutoTopicCreation: false });
    this.availability = new Availability(db, config);
  }

  get ready() { return this.availability.ready; }

  async start() {
    const { consumer, availability, subscription: { topic } } = this;
    const { GROUP_JOIN, HEARTBEAT, REBALANCING, DISCONNECT, CRASH, STOP } = consumer.events;
    consumer.on(GROUP_JOIN, ({ payload }) =>
      availability.join(!this.closing && !!payload.memberAssignment[topic]?.length));
    consumer.on(HEARTBEAT, () => availability.heartbeat());
    for (const event of [REBALANCING, DISCONNECT, STOP])
      consumer.on(event, () => availability.join(false));
    consumer.on(CRASH, async ({ payload }) => {
      await availability.join(false);
      if (!this.closing && !payload.restart) {
        console.error('Agent consumer stopped');
        process.kill(process.pid, 'SIGTERM');
      }
    });
    await consumer.connect();
    await consumer.subscribe({ topic, fromBeginning: true });
    await consumer.run({ autoCommit: false, eachMessage: payload => this.process(payload) });
  }

  private async process({ topic, partition, message, heartbeat }: EachMessagePayload) {
    const controller = new AbortController();
    const signal = AbortSignal.any([this.availability.signal, controller.signal]);
    const pulse = async () => {
      while (!signal.aborted) {
        await delay(3000, undefined, { signal });
        await heartbeat();
      }
    };
    const pulsing = pulse().catch(() => controller.abort());
    try {
      const actions = {
        inspect: (ref: Parameters<typeof inspect>[1]) => inspect(this.db, ref),
        execute: (body: Buffer, active: AbortSignal) => execute(body, AbortSignal.any([
          active, AbortSignal.timeout(Math.ceil(this.config.timeout * 1000) + 30_000),
        ])),
        quarantine: async () => {
          if (!this.deadConnected) {
            await this.producer.connect();
            this.deadConnected = true;
          }
          signal.throwIfAborted();
          await this.producer.send({ topic: topic + '.dead', acks: -1, messages: [{
            key: partition + '/' + message.offset,
            value: JSON.stringify({ reason: 'invalid_analysis_reference', partition, offset: message.offset }),
          }] });
        },
        commit: async (offset: string) => {
          await heartbeat();
          signal.throwIfAborted();
          await this.consumer.commitOffsets([{ topic, partition, offset }]);
        },
      };
      // No replay headers are defined for a paid analysis command.
      const value = message.headers?.['x-replay-count'] || message.headers?.['x-original-event-id']
        ? null : message.value;
      for (;;) {
        signal.throwIfAborted();
        if (this.ready) {
          try {
            await deliver({ value, offset: message.offset }, actions, signal);
            return;
          } catch (error) {
            if (!(error instanceof NotSettled)) throw error;
          }
        }
        await delay(1500, undefined, { signal });
      }
    } finally {
      controller.abort();
      await pulsing;
    }
  }

  async stop() {
    this.closing = true;
    await this.availability.join(false);
    try { await this.consumer.disconnect(); }
    finally { if (this.deadConnected) await this.producer.disconnect(); }
  }
}
