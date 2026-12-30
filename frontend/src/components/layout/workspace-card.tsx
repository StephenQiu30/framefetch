import { cn } from 'cn';
import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

export function WorkspaceCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('min-w-0 p-4 sm:p-5 lg:p-6', className)}>
      {children}
    </Card>
  );
}

export function WorkspaceTabList({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <TabsList
      aria-label={label}
      className="flex w-full max-w-full flex-wrap justify-start sm:w-fit"
      data-workspace-tabs=""
    >
      {children}
    </TabsList>
  );
}

export function WorkspaceTab({
  children,
  value,
  disabled,
}: {
  children: ReactNode;
  value: string;
  disabled?: boolean;
}) {
  return (
    <TabsTrigger
      className="min-w-0 flex-none px-2.5 sm:px-3"
      disabled={disabled}
      value={value}
    >
      {children}
    </TabsTrigger>
  );
}
