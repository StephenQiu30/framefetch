import 'reflect-metadata';
import { Controller, Get, Injectable, Module, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Kafka, logLevel, type Consumer } from 'kafkajs';
import { inspect } from './preflight.js';
import { Analysis } from './analysis.js';
import { PiStep } from './step.js';
import { Gateway } from './gateway.js';

@Injectable()
class Observer {
  private db?: PrismaClient;
  private consumer?: Consumer;
  private joined = false;
  readonly counts = { invalid: 0, stale: 0, inactive: 0, queued: 0, unconfirmed: 0 };

  async onModuleInit() {
    const connectionString = process.env.AGENT_DATABASE_URL;
    const brokers = process.env.AGENT_KAFKA_BROKERS?.split(',').map(s => s.trim());
    if (!connectionString && !brokers) return;
    if (!connectionString || !brokers?.length || brokers.some(b => !b)) throw Error('configuration');
    const db = this.db = new PrismaClient({ adapter: new PrismaPg({
      connectionString, max: 2, connectionTimeoutMillis: 3000, statement_timeout: 5000,
    }) });
    await db.analysisRun.findFirst({ select: { id: true } });
    const consumer = this.consumer = new Kafka({
      clientId: 'framefetch-agent', brokers, logLevel: logLevel.NOTHING,
    }).consumer({ groupId: 'framefetch-agent-observer', allowAutoTopicCreation: false });
    consumer.on(consumer.events.GROUP_JOIN, () => { this.joined = true; });
    for (const event of [consumer.events.DISCONNECT, consumer.events.CRASH, consumer.events.STOP])
      consumer.on(event, () => { this.joined = false; });
    await consumer.connect();
    await consumer.subscribe({ topic: 'framefetch.analysis', fromBeginning: false });
    await consumer.run({ eachMessage: async ({ message }) => {
      this.counts[await inspect(db, message.value)]++;
    } });
  }

  async status() {
    if (!this.joined || !this.db) throw new ServiceUnavailableException();
    try { await this.db.$queryRaw`SELECT 1`; }
    catch { throw new ServiceUnavailableException(); }
    return { mode: 'observe', counts: this.counts };
  }

  async onModuleDestroy() {
    try { await this.consumer?.disconnect(); }
    finally { await this.db?.$disconnect(); }
  }
}

@Controller()
class Health {
  constructor(private observer: Observer) {}
  @Get('health/live') live() { return { live: true }; }
  @Get('health/ready') ready() { return this.observer.status(); }
}

@Module({ controllers: [Health], providers: [Observer, PiStep, Analysis, Gateway] })
class AgentModule {}

export async function createApp() {
  return NestFactory.create<NestFastifyApplication>(AgentModule, new FastifyAdapter({
    logger: false, bodyLimit: 1024,
  }), { logger: false, abortOnError: false });
}

if (import.meta.main) {
  try {
    const app = await createApp();
    app.enableShutdownHooks();
    await app.listen(Number(process.env.AGENT_PORT ?? 3100), '127.0.0.1');
  } catch {
    console.error('Agent startup failed');
    process.exit(1);
  }
}
