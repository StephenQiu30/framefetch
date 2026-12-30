import { cn } from 'cn';
import type { ComponentProps } from 'react';
import { Skeleton } from '@/components/ui/skeleton';

export function MediaResult({
  children,
  className,
  ...props
}: ComponentProps<'div'>) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-6', className)} {...props}>
      {children}
    </div>
  );
}

export function MediaResultSkeleton({
  label,
  selectionPanel = false,
}: {
  label: string;
  selectionPanel?: boolean;
}) {
  return (
    <MediaResult aria-label={label} role="status">
      <div aria-hidden className="grid gap-4">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="mx-auto aspect-video w-full max-w-3xl" />
        <Skeleton className="h-5 w-1/2" />
      </div>
      <div aria-hidden className="grid gap-3 pt-5">
        <Skeleton className="h-5 w-32" />
        <Skeleton className={selectionPanel ? 'h-36 w-full' : 'h-16 w-full'} />
        <Skeleton className="h-9 w-36" />
      </div>
    </MediaResult>
  );
}
