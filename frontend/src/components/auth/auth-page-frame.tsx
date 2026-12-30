'use client';

import Image from 'next/image';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/layout/page-header';
import { SplitLayout } from '@/components/layout/split-layout';
import { SurfaceLight } from '@/components/layout/surface-light';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field';
import { InputGroup } from '@/components/ui/input-group';
import { Item, ItemContent } from '@/components/ui/item';
import { useT } from '@/lib/i18n/i18n-provider';

type AuthPageFrameProps = {
  children: ReactNode;
  description: string;
  title: string;
  titleId: string;
};

export function AuthPageFrame({
  children,
  description,
  title,
  titleId,
}: AuthPageFrameProps) {
  const t = useT();
  return (
    <div
      className="inner-page flex flex-1 flex-col justify-center"
      data-slot="auth-frame"
    >
      <SplitLayout>
        <div className="flex items-center justify-center">
          <div className="flex w-full max-w-sm flex-col gap-8">
            <PageHeader
              description={description}
              title={title}
              titleId={titleId}
            />
            <div>{children}</div>
          </div>
        </div>
        <div className="relative isolate hidden lg:grid">
          <SurfaceLight />
          <Item
            variant="outline"
            className="relative hidden flex-col justify-center lg:flex"
            data-slot="auth-intro-panel"
          >
            <ItemContent className="relative w-full max-w-md flex-none gap-6 py-6">
              <div className="flex flex-col gap-3">
                <p className="text-sm font-medium text-muted-foreground">
                  {t('auth.kicker')}
                </p>
                <p className="text-balance text-3xl font-medium tracking-tight">
                  {t('auth.headline')}
                </p>
                <p className="text-sm leading-6 text-muted-foreground">
                  {t('auth.summary')}
                </p>
              </div>
              <ul className="flex flex-col gap-5">
                {(
                  [
                    ['dusk', 'download'],
                    ['ridge', 'play'],
                    ['city', 'analysis'],
                  ] as const
                ).map(([image, topic]) => (
                  <li key={topic} className="flex items-center gap-4">
                    <Image
                      src={`/${image}.svg`}
                      width={112}
                      height={63}
                      unoptimized
                      alt=""
                      className="w-1/4 rounded-lg"
                    />
                    <div className="flex flex-col gap-1">
                      <span className="font-medium">
                        {t(`auth.${topic}Title`)}
                      </span>
                      <span className="text-sm leading-6 text-muted-foreground">
                        {t(`auth.${topic}Body`)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </ItemContent>
          </Item>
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
