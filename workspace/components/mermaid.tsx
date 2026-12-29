// Fumadocs official Mermaid recipe: https://fumadocs.dev/docs/markdown/mermaid
'use client';

import { ZoomIn, ZoomOut } from 'lucide-react';
import { Suspense, use, useId, useState, useSyncExternalStore } from 'react';

export function Mermaid({ chart }: { chart: string }) {
  // `false` on the server and during hydration
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const pending = (
    <p role="status" className="text-sm text-fd-muted-foreground">
      正在绘制图表…
    </p>
  );
  return isClient ? (
    <Suspense fallback={pending}>
      <MermaidContent chart={chart} />
    </Suspense>
  ) : (
    pending
  );
}

const cache = new Map<string, Promise<unknown>>();

function cachePromise<T>(
  key: string,
  setPromise: () => Promise<T>,
): Promise<T> {
  const cached = cache.get(key);
  if (cached) {
    return cached as Promise<T>;
  }

  const promise = setPromise();
  cache.set(key, promise);
  return promise;
}

function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ['class'] });
  return () => observer.disconnect();
}

function MermaidContent({ chart }: { chart: string }) {
  const id = useId();
  const [zoomed, setZoomed] = useState(false);
  const Icon = zoomed ? ZoomOut : ZoomIn;
  const theme = useSyncExternalStore(subscribeTheme, () =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'default',
  );
  const { default: mermaid } = use(
    cachePromise('mermaid', () => import('mermaid')),
  );

  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    fontFamily: 'inherit',
    theme,
  });

  const { svg, bindFunctions } = use(
    cachePromise(`${chart}-${theme}`, () => {
      return mermaid.render(id, chart.replaceAll('\\n', '\n'));
    }),
  );

  return (
    <figure className="not-prose my-6 min-w-0">
      <figcaption className="flex justify-end mb-2">
        <button
          type="button"
          aria-controls={id + '-viewport'}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-sm hover:bg-fd-accent"
          onClick={() => setZoomed(!zoomed)}
        >
          <Icon aria-hidden size={16} />
          {zoomed ? '适应宽度' : '放大图表'}
        </button>
      </figcaption>
      <div
        id={id + '-viewport'}
        role="region"
        aria-label={zoomed ? '图表已放大，可滚动查看细节' : '图表全览'}
        tabIndex={zoomed ? 0 : undefined}
        className="diagram"
        data-zoomed={zoomed}
        ref={(container) => {
          if (container) bindFunctions?.(container);
        }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </figure>
  );
}
