import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { GatewayController } from './gateway.controller.js';
import { Gateway } from './gateway.js';
import { lstat, unlink } from 'node:fs/promises';

@Controller()
class Health {
  @Get('health/live') live() { return { live: true }; }
}

export function createGateway(gateway = new Gateway()) {
  @Module({ controllers: [Health, GatewayController], providers: [{ provide: Gateway, useValue: gateway }] })
  class GatewayModule {}
  return NestFactory.create<NestFastifyApplication>(GatewayModule, new FastifyAdapter({
    logger: false, bodyLimit: 64 * 1024 ** 2, requestTimeout: 30_000,
  }), { logger: false, abortOnError: false });
}

if (import.meta.main) {
  const socket = '/run/framefetch/gateway.sock';
  try {
    process.umask(0o077);
    const entry = await lstat(socket).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (entry?.isSocket()) await unlink(socket);
    const app = await createGateway();
    app.enableShutdownHooks();
    await app.listen(socket);
  } catch {
    console.error('Gateway startup failed');
    process.exit(1);
  }
}
