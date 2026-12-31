// @vitest-environment jsdom
import { AssistantRuntimeProvider, useLocalRuntime } from '@assistant-ui/react';
import { render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { Thread } from '@/components/assistant-ui/elements/thread.aui';
import { TooltipProvider } from '@/components/ui/tooltip';

const run = vi.fn(async () => {
  throw new Error('An empty Thread must never call a model');
});
function TestThread() {
  const runtime = useLocalRuntime({ run });
  return (
    <TooltipProvider>
      <AssistantRuntimeProvider runtime={runtime}>
        <Thread />
      </AssistantRuntimeProvider>
    </TooltipProvider>
  );
}

test('官方 Thread 可空载挂载与卸载，无模型请求', () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const view = render(<TestThread />);
  expect(view.getByRole('textbox')).toBeInstanceOf(HTMLTextAreaElement);
  view.unmount();
  expect(view.container.childElementCount).toBe(0);
  expect(run).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
