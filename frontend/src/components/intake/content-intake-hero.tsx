'use client';

import {
  ClockCounterClockwise,
  Eraser,
  FileText,
  FileVideo,
  LinkSimple,
} from '@phosphor-icons/react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/lib/i18n/i18n-provider';
import { CompactIntake } from './intake-control-row';

export type IntakeMode = 'link' | 'video' | 'screenplay' | 'watermark';

const sources = [
  { mode: 'link', icon: LinkSimple, label: 'intake.link' },
  { mode: 'video', icon: FileVideo, label: 'intake.video' },
  { mode: 'screenplay', icon: FileText, label: 'intake.screenplay' },
  { mode: 'watermark', icon: Eraser, label: 'intake.watermark' },
] as const;

const headings = {
  link: ['intake.downloadTitle', 'intake.downloadDescription'],
  video: ['intake.videoTitle', 'intake.videoDescription'],
  screenplay: ['intake.screenplayTitle', 'intake.screenplayDescription'],
  watermark: ['intake.watermarkTitle', 'intake.watermarkDescription'],
} as const;

export function IntakeSurface({
  mode,
  children,
  sampleDescription,
  guest,
}: {
  mode: IntakeMode;
  children: ReactNode;
  sampleDescription?: string;
  guest?: boolean;
}) {
  const t = useT();
  const [title, description] = headings[mode];
  if (guest || sampleDescription !== undefined) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          titleAs="h2"
          title={t(title)}
          description={sampleDescription}
        />
        <CompactIntake value={true}>{children}</CompactIntake>
      </div>
    );
  }
  return (
    <section
      className="flex min-w-0 flex-col gap-6 sm:gap-5"
      aria-labelledby="intake-title"
    >
      <div className="relative flex min-h-24 items-center justify-between">
        <PageHeader
          size="lg"
          titleId="intake-title"
          titleClassName="pr-28 max-[360px]:text-2xl sm:pr-0 sm:text-4xl lg:text-[2.625rem] font-medium"
          title={t(title)}
          description={t(description)}
        />
        <FrameRibbon />
      </div>
      {children}
    </section>
  );
}

// Round trigonometric coordinates so server and browser generate identical SVG attributes.
function coordinate(value: number) {
  return Number(value.toFixed(3));
}

function FrameRibbon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 390 128"
      className="pointer-events-none absolute right-0 top-2 w-28 shrink-0 text-muted-foreground/50 sm:static sm:w-[32%] sm:max-w-96"
      fill="none"
      stroke="currentColor"
    >
      {Array.from({ length: 37 }, (_, index) => {
        const t = index / 36;
        const angle = t * Math.PI * 2 - 0.68;
        const width = coordinate(58 - 32 * Math.sin(t * Math.PI) ** 2);
        const height = coordinate(63 + 15 * Math.sin(t * Math.PI));
        return (
          <rect
            key={angle}
            x={-width / 2}
            y={-height / 2}
            width={width}
            height={height}
            rx={3}
            className="stroke-[2] sm:stroke-[1.2]"
            strokeOpacity={0.14 + 0.8 * t}
            transform={`translate(${coordinate(36 + 312 * t)} ${coordinate(65 + 18 * Math.sin(angle))}) rotate(${coordinate(-21 * Math.cos(angle))})`}
          />
        );
      })}
    </svg>
  );
}

export function ContentIntakeHero({
  disabled,
  guest,
  linkForm,
  mode,
  onModeChange,
  screenplayForm,
  videoForm,
  watermarkForm,
}: {
  disabled: boolean;
  guest?: boolean;
  linkForm: ReactNode;
  mode: IntakeMode;
  onModeChange: (mode: IntakeMode) => void;
  screenplayForm: ReactNode;
  videoForm: ReactNode;
  watermarkForm: ReactNode;
}) {
  const t = useT();
  return (
    <IntakeSurface mode={mode} guest={guest}>
      <Tabs
        className={
          guest
            ? 'w-full min-w-0 gap-5'
            : 'grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:[&>[role=tabpanel]]:col-span-full'
        }
        onValueChange={(value) => onModeChange(value as IntakeMode)}
        value={mode}
      >
        <TabsList
          aria-label={t('intake.sourceLabel')}
          className="grid w-full max-w-full grid-cols-2 gap-x-1 gap-y-3 group-data-horizontal/tabs:h-auto sm:flex sm:w-fit lg:data-[variant=line]:gap-x-5 data-[variant=line]:[&>button]:py-2 md:data-[variant=line]:[&>button]:text-base"
          variant={guest ? 'default' : 'line'}
        >
          {sources.map(({ mode: value, icon: Icon, label }) => (
            <TabsTrigger
              key={value}
              className="min-w-0 after:bg-foreground"
              disabled={disabled}
              value={value}
            >
              <Icon aria-hidden className="text-ring" />
              {t(label)}
            </TabsTrigger>
          ))}
        </TabsList>
        {!guest && (
          <Button
            asChild
            variant="ghost"
            className="row-start-3 justify-self-start text-muted-foreground lg:col-start-2 lg:row-start-1 lg:self-center"
          >
            <Link href="/history/activity">
              <ClockCounterClockwise aria-hidden data-icon="inline-start" />
              {t('chrome.activity')}
            </Link>
          </Button>
        )}
        <TabsContent value="link">{linkForm}</TabsContent>
        <TabsContent value="watermark">{watermarkForm}</TabsContent>
        <TabsContent value="video">{videoForm}</TabsContent>
        <TabsContent value="screenplay">{screenplayForm}</TabsContent>
      </Tabs>
    </IntakeSurface>
  );
}
