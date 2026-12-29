import { Injectable } from '@nestjs/common';
import { Agent, type StreamFn } from '@earendil-works/pi-agent-core';
import type { Api, Model } from '@earendil-works/pi-ai';

// The caller owns the durable step reservation and the official provider binding.
@Injectable()
export class PiStep {
  async execute(model: Model<Api>, streamFn: StreamFn, instructions: string,
                input: string, cancellation: AbortSignal): Promise<string> {
    const signal = AbortSignal.any([cancellation, AbortSignal.timeout(90_000)]);
    signal.throwIfAborted();
    let invoked = false;
    const agent = new Agent({
      initialState: { systemPrompt: instructions, model, tools: [] },
      streamFn: (selected, context, options) => {
        signal.throwIfAborted();
        if (invoked) throw new Error('step_budget_exhausted');
        invoked = true;
        return streamFn(selected, context, { ...options, maxRetries: 0, maxTokens: 4096 });
      },
    });
    const abort = () => agent.abort();
    signal.addEventListener('abort', abort, { once: true });
    try {
      await agent.prompt(input);
      signal.throwIfAborted();
      const message = agent.state.messages.at(-1);
      if (message?.role === 'assistant' && message.stopReason === 'stop') {
        const text = message.content.filter(part => part.type === 'text')
          .map(part => part.text).join('').trim();
        if (text && text.length <= 64000) return text;
      }
    } catch {
      // Provider errors may contain private input. Never relay their text.
    } finally {
      signal.removeEventListener('abort', abort);
    }
    throw new Error(signal.aborted ? 'step_aborted' : 'step_unconfirmed');
  }
}
