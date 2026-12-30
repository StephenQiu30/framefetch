'use client';

import { TableIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Separator } from '@/components/ui/separator';

export const ANALYTICS_CHART_ASPECT = 'aspect-[4/3] w-full';
export const ANALYTICS_TREND_ASPECT = 'aspect-[4/3] w-full sm:aspect-[4/1]';

export function AnalyticsChartPanel({
  children,
  details,
  detailsLabel,
  id,
  title,
}: {
  children: ReactNode;
  details?: ReactNode;
  detailsLabel?: string;
  id: string;
  title: string;
}) {
  return (
    <Collapsible className="h-full min-w-0">
      <Card aria-labelledby={`${id}-title`} className="h-full min-w-0">
        <CardHeader className="items-center border-b border-border/80 pb-3.5">
          <CardTitle>
            <h2 id={`${id}-title`}>{title}</h2>
          </CardTitle>
          {details ? (
            <CardAction className="row-span-1 self-center">
              <CollapsibleTrigger asChild>
                <Button
                  aria-label={detailsLabel}
                  size="icon-sm"
                  title={detailsLabel}
                  variant="ghost"
                >
                  <TableIcon aria-hidden />
                </Button>
              </CollapsibleTrigger>
            </CardAction>
          ) : null}
        </CardHeader>
        <CardContent>{children}</CardContent>
        {details ? (
          <CollapsibleContent>
            <Separator />
            <CardContent className="pt-4">{details}</CardContent>
          </CollapsibleContent>
        ) : null}
      </Card>
    </Collapsible>
  );
}
