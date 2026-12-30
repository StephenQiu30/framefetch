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
import { ToolHeader } from '@/components/layout/tool-header';
import {
  WorkspaceTab,
  WorkspaceTabList,
} from '@/components/layout/workspace-card';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';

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
  embedded,
}: {
  mode: IntakeMode;
  children: ReactNode;
  sampleDescription?: string;
  embedded?: boolean;
}) {
  const t = useT();
  const en = useLocale() === 'en-US';
  const [title, description] = headings[mode];
  if (sampleDescription !== undefined) {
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
      className="flex min-w-0 flex-col gap-4"
      aria-labelledby="intake-title"
    >
      <ToolHeader
        home
        titleAs={embedded ? 'h2' : 'h1'}
        titleId="intake-title"
        title={en ? 'New task' : '新建任务'}
        action={
          <Button asChild variant="ghost" className="text-muted-foreground">
            <Link href="/history/activity" prefetch={false}>
              <ClockCounterClockwise aria-hidden data-icon="inline-start" />
              {t('chrome.activity')}
            </Link>
          </Button>
        }
      />
      {children}
      <p className="sr-only" aria-live="polite">
        {t(description)}
      </p>
    </section>
  );
}
export function ContentIntakeHero({
  disabled,
  embedded,
  linkForm,
  mode,
  onModeChange,
  screenplayForm,
  videoForm,
  watermarkForm,
}: {
  disabled: boolean;
  embedded?: boolean;
  linkForm: ReactNode;
  mode: IntakeMode;
  onModeChange: (mode: IntakeMode) => void;
  screenplayForm: ReactNode;
  videoForm: ReactNode;
  watermarkForm: ReactNode;
}) {
  const t = useT();
  return (
    <IntakeSurface mode={mode} embedded={embedded}>
      <Tabs
        className="w-full min-w-0 gap-4"
        onValueChange={(value) => onModeChange(value as IntakeMode)}
        value={mode}
      >
        <WorkspaceTabList label={t('intake.sourceLabel')}>
          {' '}
          {sources.map(({ mode: value, icon: Icon, label }) => (
            <WorkspaceTab key={value} disabled={disabled} value={value}>
              <Icon aria-hidden className="text-muted-foreground" />
              {t(label)}
            </WorkspaceTab>
          ))}
        </WorkspaceTabList>
        <TabsContent value="link">{linkForm}</TabsContent>
        <TabsContent value="watermark">{watermarkForm}</TabsContent>
        <TabsContent value="video">{videoForm}</TabsContent>
        <TabsContent value="screenplay">{screenplayForm}</TabsContent>
      </Tabs>
    </IntakeSurface>
  );
}
