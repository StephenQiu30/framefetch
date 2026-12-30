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
import { SurfaceLight } from '@/components/layout/surface-light';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useT } from '@/lib/i18n/i18n-provider';

export type IntakeMode = 'link' | 'video' | 'screenplay' | 'watermark';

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
        {children}
      </div>
    );
  }
  return (
    <section
      className="flex min-w-0 flex-col gap-6"
      aria-labelledby="intake-title"
    >
      <PageHeader
        titleId="intake-title"
        title={t(title)}
        description={t(description)}
        action={
          <Button asChild variant="ghost">
            <Link href="/history/activity">
              <ClockCounterClockwise aria-hidden data-icon="inline-start" />
              {t('chrome.activity')}
            </Link>
          </Button>
        }
      />
      <Card className="relative isolate bg-muted">
        <SurfaceLight />
        <CardContent className="relative min-w-0 sm:py-2 lg:px-6">
          {children}
        </CardContent>
      </Card>
    </section>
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
        className="w-full min-w-0 gap-5"
        onValueChange={(value) => onModeChange(value as IntakeMode)}
        value={mode}
      >
        <TabsList
          aria-label={t('intake.sourceLabel')}
          className="grid w-full max-w-full grid-cols-2 gap-x-1 gap-y-3 group-data-horizontal/tabs:h-auto sm:flex sm:w-fit"
          variant={guest ? 'default' : 'line'}
        >
          <TabsTrigger className="min-w-0" disabled={disabled} value="link">
            <LinkSimple aria-hidden />
            {t('intake.link')}
          </TabsTrigger>
          <TabsTrigger className="min-w-0" disabled={disabled} value="video">
            <FileVideo aria-hidden />
            {t('intake.video')}
          </TabsTrigger>
          <TabsTrigger
            className="min-w-0"
            disabled={disabled}
            value="screenplay"
          >
            <FileText aria-hidden />
            {t('intake.screenplay')}
          </TabsTrigger>
          <TabsTrigger
            className="min-w-0"
            disabled={disabled}
            value="watermark"
          >
            <Eraser aria-hidden />
            {t('intake.watermark')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="link">{linkForm}</TabsContent>
        <TabsContent value="watermark">{watermarkForm}</TabsContent>
        <TabsContent value="video">{videoForm}</TabsContent>
        <TabsContent value="screenplay">{screenplayForm}</TabsContent>
      </Tabs>
    </IntakeSurface>
  );
}
