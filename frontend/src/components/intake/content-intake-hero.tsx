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
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        size={sampleDescription ? 'default' : 'lg'}
        titleAs={guest || sampleDescription ? 'h2' : 'h1'}
        title={t(title)}
        description={guest ? undefined : (sampleDescription ?? t(description))}
        action={
          guest || sampleDescription ? undefined : (
            <Button asChild variant="outline">
              <Link href="/history/activity">
                <ClockCounterClockwise aria-hidden data-icon="inline-start" />
                {t('chrome.activity')}
              </Link>
            </Button>
          )
        }
      />
      <div
        data-slot="intake-surface"
        className="relative isolate rounded-xl p-3 sm:p-5"
      >
        <SurfaceLight />
        <div className="relative">{children}</div>
      </div>
    </div>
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
        className="w-full gap-4"
        onValueChange={(value) => onModeChange(value as IntakeMode)}
        value={mode}
      >
        <TabsList
          aria-label={t('intake.sourceLabel')}
          className="grid w-full max-w-full grid-cols-2 gap-1 group-data-horizontal/tabs:h-auto sm:flex sm:w-fit"
          variant="default"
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
