import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

export function WorkspaceCard({ children }: { children: ReactNode }) {
  return (
    <Card className="min-w-0 bg-muted p-4 sm:p-6 lg:px-8 lg:py-5">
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
      data-workspace-tabs=""
      aria-label={label}
      className="flex w-full max-w-full gap-1 bg-transparent p-0 group-data-horizontal/tabs:h-auto sm:w-fit sm:gap-6"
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
      value={value}
      disabled={disabled}
      className="h-11 min-w-0 rounded-sm px-0 text-xs data-active:shadow-none sm:h-8 sm:text-[13px] max-sm:[&_svg]:hidden max-sm:whitespace-normal max-sm:leading-tight"
    >
      {children}
    </TabsTrigger>
  );
}
