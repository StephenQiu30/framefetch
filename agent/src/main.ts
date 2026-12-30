import 'reflect-metadata';
import { Controller, Get, Injectable, Module, ServiceUnavailableException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { checkDomain } from './analysis.js';
import { gatewayAvailable } from './availability.js';
import { AnalysisConsumer } from './consumer.js';

@Injectable()
class AnalysisWorker {
  private db?: PrismaClient;
  private consumer?: AnalysisConsumer;

  async onModuleInit() {
    if (!/^(1|true|on|yes)$/i.test(process.env.ANALYSIS_ENABLED ?? '') ||
        !process.env.AI_PROVIDER_ENCRYPTION_KEY) return;
    const connectionString = process.env.DATABASE_URL?.replace(/^postgresql\+asyncpg:/, 'postgresql:');
    const brokers = process.env.KAFKA_BOOTSTRAP_SERVERS?.split(',').map(s => s.trim());
    if (!connectionString || !brokers?.length || brokers.some(b => !b)) throw Error('configuration');
    const config = await checkDomain();
    const db = this.db = new PrismaClient({ adapter: new PrismaPg({
      connectionString, max: 3, connectionTimeoutMillis: 3000, statement_timeout: 5000,
    }) });
    await db.analysisWorkerHeartbeat.findFirst({ select: { workerId: true } });
    this.consumer = new AnalysisConsumer(db, config, brokers);
    await this.consumer.start();
  }

  async status() {
    if (!this.consumer?.ready || !this.db || !await gatewayAvailable())
      throw new ServiceUnavailableException();
    try { await this.db.$queryRaw`SELECT 1`; }
    catch { throw new ServiceUnavailableException(); }
    return { ready: true };
  }

  async onModuleDestroy() {
    try { await this.consumer?.stop(); }
    finally { await this.db?.$disconnect(); }
  }
}

@Controller()
class Health {
  constructor(private worker: AnalysisWorker) {}
  @Get('health/live') live() { return { live: true }; }
  @Get('health/ready') ready() { return this.worker.status(); }
}

@Module({ controllers: [Health], providers: [AnalysisWorker] })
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
    await app.listen(3100, '127.0.0.1');
  } catch {
    console.error('Agent startup failed');
    process.exit(1);
  }
}
