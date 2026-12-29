import { All, Controller, HttpException, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Gateway } from './gateway.js';

@Controller('internal')
export class GatewayController {
  constructor(private readonly gateway: Gateway) {}

  @All('model')
  async dispatch(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    const auth = request.headers.authorization;
    const engine = request.headers['x-engine'];
    const base = request.headers['x-official-base'];
    if (!auth?.startsWith('Bearer ') || typeof engine !== 'string' || typeof base !== 'string')
      return reply.code(400).send({});
    const key = auth.slice(7);
    const cancel = new AbortController();
    const close = () => cancel.abort();
    reply.raw.once('close', close);
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(900_000)]);
    try {
      if (request.method === 'GET')
        return reply.send(await this.gateway.models(engine, base, key, signal));
      if (request.method === 'POST')
        return reply.send(await this.gateway.chat(engine, base, key,
          request.body as Record<string, unknown>, signal));
      return reply.code(405).send({});
    } catch (error) {
      return reply.code(error instanceof HttpException ? error.getStatus() : 502).send({});
    } finally {
      reply.raw.off('close', close);
    }
  }
}
