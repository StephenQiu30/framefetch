import { Controller, HttpException, Post, Req, Res } from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Gateway } from './gateway.js';

@Controller('internal')
export class GatewayController {
  constructor(private readonly gateway: Gateway) {}

  @Post('probe')
  probe(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return this.dispatch(request, reply, 'probe');
  }

  @Post('turn')
  turn(@Req() request: FastifyRequest, @Res() reply: FastifyReply) {
    return this.dispatch(request, reply, 'turn');
  }

  private async dispatch(request: FastifyRequest, reply: FastifyReply, operation: 'probe' | 'turn') {
    const auth = request.headers.authorization;
    if (!auth?.startsWith('Bearer ') || auth.length > 4103 || !auth.slice(7).trim() ||
        request.headers['x-official-base'] || request.headers['x-engine'])
      return reply.code(400).send({});
    const cancel = new AbortController();
    const close = () => cancel.abort();
    reply.raw.once('close', close);
    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(operation === 'probe' ? 10_000 : 900_000)]);
    try {
      const value = await this.gateway[operation](request.body, auth.slice(7), signal);
      return reply.code(200).send(value);
    } catch (error) {
      return reply.code(error instanceof HttpException ? error.getStatus() : 502).send({});
    } finally {
      reply.raw.off('close', close);
    }
  }
}
