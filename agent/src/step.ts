import { Injectable } from '@nestjs/common';
import { Agent, type StreamFn } from '@earendil-works/pi-agent-core';
import type { Api, AssistantMessage, Model } from '@earendil-works/pi-ai';

// One private request corresponds to one provider turn. Only the task host can
// authorise a tool, execute it against local material, or start the next turn.
@Injectable()
export class PiStep {
  async turn(model: Model<Api>, streamFn: StreamFn, instructions: string,
             input: string, signal: AbortSignal): Promise<AssistantMessage> {
    signal.throwIfAborted();
    let invoked = false;
    let completed: AssistantMessage | undefined;
    const agent = new Agent({
      initialState: { systemPrompt: instructions, model, tools: [] },
      streamFn: (selected, context, options) => {
        signal.throwIfAborted();
        if (invoked) throw new Error('step_budget_exhausted');
        invoked = true;
        return streamFn(selected, context, { ...options, maxRetries: 0, maxTokens: 4096 });
      },
      finishTurn: ({ message }) => {
        completed = message;
        return { action: 'end' };
      },
    });
    const abort = () => agent.abort();
    signal.addEventListener('abort', abort, { once: true });
    try {
      await agent.prompt(input);
      signal.throwIfAborted();
      if (completed) return completed;
    } catch {
      // Provider errors may contain private material.
    } finally {
      signal.removeEventListener('abort', abort);
    }
    throw new Error(signal.aborted ? 'step_aborted' : 'step_unconfirmed');
  }

  async execute(model: Model<Api>, streamFn: StreamFn, instructions: string,
                input: string, cancellation: AbortSignal): Promise<string> {
    const signal = AbortSignal.any([cancellation, AbortSignal.timeout(90_000)]);
    const message = await this.turn(model, streamFn, instructions, input, signal);
    if (message.stopReason === 'stop' && !message.content.some(p => p.type === 'toolCall')) {
      const text = message.content.filter(p => p.type === 'text')
        .map(p => p.text).join('').trim();
      if (text && text.length <= 64000) return text;
    }
    throw new Error(signal.aborted ? 'step_aborted' : 'step_unconfirmed');
  }
}
