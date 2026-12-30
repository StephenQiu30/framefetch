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
      data-slot="page-header"
      className={cn(
        'flex flex-col gap-4 md:flex-row md:items-end md:justify-between md:gap-6',
        className,
      )}
    >
      <div className="min-w-0 max-w-4xl [overflow-wrap:anywhere]">
        <Title
          data-slot="page-title"
          className={cn(
            'text-balance font-medium tracking-tight',
            size === 'lg'
              ? 'text-3xl sm:text-[2.125rem]'
              : 'text-2xl sm:text-3xl',
            titleClassName,
          )}
          id={titleId}
        >
          {title}
        </Title>
        {description ? (
          <p
            className={cn(
              'mt-3 max-w-prose text-pretty leading-relaxed text-muted-foreground',
              size === 'lg' ? 'text-base' : 'text-sm',
            )}
          >
            {description}
          </p>
        ) : null}
      </div>
      {action ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2 [&>*]:max-w-full md:justify-end md:pt-0.5 md:shrink-0 md:max-w-1/2">
          {action}
        </div>
      ) : null}
    </header>
  );
}
