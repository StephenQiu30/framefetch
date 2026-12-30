import type { ReactNode } from 'react';
import { BackLink } from './back-link';

export function ToolHeader({
  title,
  titleId,
  titleAs: Heading = 'h1',
  action,
  home = false,
}: {
  title: string;
  titleAs?: 'h1' | 'h2';
  titleId?: string;
  action?: ReactNode;
  home?: boolean;
}) {
  return (
    <header
      data-slot="tool-header"
      className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2"
    >
      <div className="flex min-w-0 items-center gap-2">
        {!home && <BackLink fallbackHref="/" compact />}
        <Heading id={titleId} className="text-xl font-medium tracking-tight">
          {title}
        </Heading>
      </div>
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {action}
      </div>
    </header>
  );
}
