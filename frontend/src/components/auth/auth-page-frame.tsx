'use client';

import {
  DownloadSimpleIcon,
  PlayCircleIcon,
  SparkleIcon,
} from '@phosphor-icons/react';
import { useTheme } from 'next-themes';
import { type ReactNode, useEffect, useState } from 'react';
import { PageHeader } from '@/components/layout/page-header';
import { SplitLayout } from '@/components/layout/split-layout';
import LightRays from '@/components/react-bits/LightRays';
import SpotlightCard from '@/components/react-bits/SpotlightCard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field';
import { InputGroup } from '@/components/ui/input-group';
import { useT } from '@/lib/i18n/i18n-provider';

type AuthPageFrameProps = {
  children: ReactNode;
  description: string;
  title: string;
  titleId: string;
};

const capabilities = [
  { topic: 'download', icon: DownloadSimpleIcon },
  { topic: 'play', icon: PlayCircleIcon },
  { topic: 'analysis', icon: SparkleIcon },
] as const;

export function AuthPageFrame({
  children,
  description,
  title,
  titleId,
}: AuthPageFrameProps) {
  const t = useT();
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';
  const [motionReady, setMotionReady] = useState(false);

  useEffect(() => {
    const reduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    setMotionReady(!reduced);
  }, []);

  return (
    <div
      className="inner-page flex flex-1 flex-col justify-center"
      data-slot="auth-frame"
    >
      <SplitLayout>
        <div className="flex items-center justify-center">
          <div className="flex w-full max-w-sm flex-col gap-6">
            <PageHeader
              description={description}
              title={title}
              titleId={titleId}
            />
            <Card className="p-5 sm:p-6">
              <CardContent className="p-0">{children}</CardContent>
            </Card>
          </div>
        </div>

        <div
          className="relative isolate hidden overflow-hidden rounded-2xl border border-border bg-surface lg:flex lg:flex-col lg:justify-center"
          data-slot="auth-intro-panel"
        >
          {motionReady ? (
            <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden linear-mask-b">
              <LightRays
                atmosphere={0.15}
                className="size-full"
                clickPulse={false}
                cursorShadow={false}
                fadeDistance={0.9}
                followMouse={false}
                glow={0.28}
                haze={0.2}
                intensity={isLight ? 0.18 : 0.52}
                lightMode={isLight}
                lightSpread={0.8}
                maxDevicePixelRatio={1}
                rayDensity={0.75}
                rayLength={1.1}
                raysColor={isLight ? '#5e6ad2' : '#9b9eff'}
                raysOrigin="top-right"
                raysSpeed={0.3}
              />
            </div>
          ) : null}

          <SpotlightCard
            borderGlow={0.45}
            className="flex h-full flex-col justify-center gap-8 rounded-2xl p-8 xl:p-10"
            intensity={0.12}
            spotlightColor={isLight ? '#5e6ad2' : '#7170ff'}
            spotlightSize={300}
            style={{ backgroundColor: 'transparent', boxShadow: 'none' }}
            theme={isLight ? 'light' : 'dark'}
          >
            <div className="flex flex-col gap-3">
              <Badge className="w-fit" variant="brand">
                {t('auth.kicker')}
              </Badge>
              <p className="type-section text-foreground">
                {t('auth.headline')}
              </p>
              <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                {t('auth.summary')}
              </p>
            </div>

            <ul className="flex flex-col gap-3">
              {capabilities.map(({ topic, icon: Icon }) => (
                <li
                  className="flex items-start gap-3.5 rounded-xl border border-border bg-card/75 p-4 backdrop-blur-sm"
                  key={topic}
                >
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-elevated text-brand">
                    <Icon className="size-4" />
                  </div>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-medium text-foreground">
                      {t(`auth.${topic}Title`)}
                    </span>
                    <span className="text-xs leading-relaxed text-muted-foreground">
                      {t(`auth.${topic}Body`)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </SpotlightCard>
        </div>
      </SplitLayout>
    </div>
  );
}

type AuthFieldProps = {
  children: ReactNode;
  description?: string;
  error?: string;
  idPrefix: string;
  label: string;
  name: string;
};

export function AuthField({
  children,
  description,
  error,
  idPrefix,
  label,
  name,
}: AuthFieldProps) {
  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={`${idPrefix}-${name}`}>{label}</FieldLabel>
      <InputGroup>{children}</InputGroup>
      {description ? (
        <FieldDescription id={`${name}-description`}>
          {description}
        </FieldDescription>
      ) : null}
      <FieldError id={`${name}-error`}>{error}</FieldError>
    </Field>
  );
}
