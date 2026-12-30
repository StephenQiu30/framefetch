'use client';

import { InfoIcon } from '@phosphor-icons/react';
import CountUp from '@/components/react-bits/CountUp';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTrigger,
} from '@/components/ui/popover';

function parseNumericMetric(raw: string): {
  value: number;
  decimals: number;
  suffix: string;
} | null {
  const match = raw.trim().match(/^([0-9,]+(?:\.([0-9]+))?)(%?)$/);
  if (!match) return null;
  const numeric = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(numeric)) return null;
  return {
    value: numeric,
    decimals: match[2]?.length ?? 0,
    suffix: match[3] ?? '',
  };
}

export function AnalyticsMetrics({
  label,
  metrics,
}: {
  label: string;
  metrics: { label: string; value: string; detail: string }[];
}) {
  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {metrics.map((metric) => {
        const parsed = parseNumericMetric(metric.value);
        return (
          <li className="min-w-0" key={metric.label}>
            <Card className="h-full" size="sm">
              <CardContent className="flex flex-col gap-2">
                <div
                  className="flex w-full items-center justify-between gap-2 text-xs font-medium text-muted-foreground"
                  data-slot="item-title"
                >
                  {metric.label}
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        aria-label={`${metric.label}说明`}
                        size="icon-xs"
                        variant="ghost"
                      >
                        <InfoIcon aria-hidden />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      aria-label={`${metric.label}说明`}
                    >
                      <PopoverDescription>{metric.detail}</PopoverDescription>
                    </PopoverContent>
                  </Popover>
                </div>
                <p className="font-mono text-2xl font-medium tracking-tight text-foreground tabular-nums sm:text-3xl">
                  {parsed ? (
                    <CountUp
                      decimals={parsed.decimals}
                      duration={0.6}
                      from={parsed.value}
                      separator=","
                      suffix={parsed.suffix}
                      to={parsed.value}
                      trigger="load"
                    />
                  ) : (
                    metric.value
                  )}
                </p>
                <span className="sr-only">{metric.detail}</span>
              </CardContent>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
