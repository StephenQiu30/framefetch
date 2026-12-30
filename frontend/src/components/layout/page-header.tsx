import { cn } from 'cn';
import type { ReactNode } from 'react';

type PageHeaderProps = {
  action?: ReactNode;
  className?: string;
  description?: ReactNode;
  title: ReactNode;
  size?: 'default' | 'lg';
  titleClassName?: string;
  titleId?: string;
  titleAs?: 'h1' | 'h2' | 'p';
};

export function PageHeader({
  action,
  className,
  description,
  title,
  size = 'default',
  titleClassName,
  titleId,
  titleAs: Title = 'h1',
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-6',
        className,
      )}
      data-slot="page-header"
    >
      <div className="min-w-0 max-w-3xl [overflow-wrap:anywhere]">
        <Title
          className={cn(
            'text-balance font-medium tracking-[-0.028em] text-foreground',
            size === 'lg' ? 'type-section' : 'type-page-title',
            titleClassName,
          )}
          data-slot="page-title"
          id={titleId}
        >
          {title}
        </Title>
        {description ? (
          <p
            className={cn(
              'mt-2.5 max-w-prose text-pretty leading-relaxed text-muted-foreground',
              size === 'lg' ? 'text-base' : 'text-sm',
            )}
          >
            {description}
          </p>
        ) : null}
      </div>
      {action ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2 [&>*]:max-w-full md:max-w-1/2 md:shrink-0 md:justify-end">
          {action}
        </div>
      ) : null}
    </header>
  );
}
