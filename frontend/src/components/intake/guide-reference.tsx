'use client';

import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight';
import { GithubLogoIcon } from '@phosphor-icons/react/dist/ssr/GithubLogo';

import {
  PublicHomeCapabilities,
  PublicHomeSafeguards,
  PublicHomeWorkflow,
} from '@/components/intake/public-home-details';
import { PublicHomeFaq } from '@/components/intake/public-home-faq';

import { SplitLayout } from '@/components/layout/split-layout';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { siteConfig, sourceRepositories } from '@/lib/site';

export function GuideReference() {
  const locale = useLocale();
  const t = useT();
  const capabilities = [
    [t('home.publicEyebrow'), t('home.publicTitle'), t('home.publicBody')],
    [t('home.localEyebrow'), t('home.localTitle'), t('home.localBody')],
    [
      t('home.analysisEyebrow'),
      t('home.analysisTitle'),
      t('home.analysisBody'),
    ],
  ] as const;
  const workflow = [
    [t('home.stepParse'), t('home.stepParseBody')],
    [t('home.stepChoose'), t('home.stepChooseBody')],
    [t('home.stepRun'), t('home.stepRunBody')],
    [t('home.stepDeliver'), t('home.stepDeliverBody')],
  ] as const;
  const safeguards = [
    t('home.safeguardPublic'),
    t('home.safeguardLocal'),
    t('home.safeguardStorage'),
    t('home.safeguardLicense'),
  ] as const;

  return (
    <div className="flex flex-col gap-12">
      <Separator />
      <section aria-labelledby="workflow-title" className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="type-section text-foreground" id="workflow-title">
            {t('home.workflowTitle')}
          </h2>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            {t('home.description')}
          </p>
        </div>
        <PublicHomeWorkflow items={workflow} label={t('home.workflowList')} />
      </section>

      <section
        aria-labelledby="capabilities-title"
        className="flex scroll-mt-24 flex-col gap-6"
        id="capabilities"
        tabIndex={-1}
      >
        <h2 className="type-page-title text-foreground" id="capabilities-title">
          {t('home.capabilitiesTitle')}
        </h2>
        <PublicHomeCapabilities items={capabilities} />
      </section>

      <SplitLayout
        className="scroll-mt-24"
        columns="primary"
        id="architecture"
        tabIndex={-1}
      >
        <section
          aria-labelledby="architecture-title"
          className="flex flex-col gap-4"
        >
          <h2
            className="type-page-title text-foreground"
            id="architecture-title"
          >
            {t('home.architectureTitle')}
          </h2>
          <Card>
            <CardHeader>
              <CardTitle>{t('home.architectureItemTitle')}</CardTitle>
              <CardDescription>{t('home.architectureBody')}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild size="sm" variant="secondary">
                <a
                  href={`${siteConfig.repositoryUrl}/blob/main/README.md#快速开始`}
                >
                  {t('home.readDeploy')}
                  <ArrowUpRightIcon aria-hidden data-icon="inline-end" />
                </a>
              </Button>
            </CardContent>
          </Card>
        </section>
        <section aria-label={t('home.safeguardsLabel')}>
          <PublicHomeSafeguards items={safeguards} />
        </section>
      </SplitLayout>

      <section
        aria-labelledby="repositories-title"
        className="flex flex-col gap-5"
        id="repositories"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            className="type-page-title text-foreground"
            id="repositories-title"
          >
            {t('home.repositoriesTitle')}
          </h2>
          <Button asChild size="sm" variant="outline">
            <a href={siteConfig.repositoryUrl} rel="noreferrer" target="_blank">
              <GithubLogoIcon aria-hidden data-icon="inline-start" />
              {t('home.viewSource')}
              <ArrowUpRightIcon aria-hidden data-icon="inline-end" />
            </a>
          </Button>
        </div>
        <ul className="grid gap-4 md:grid-cols-3">
          {sourceRepositories.map(({ name, href, text, english }) => (
            <li key={name}>
              <Card className="h-full" size="sm">
                <CardHeader>
                  <CardTitle>
                    <Button asChild className="h-auto p-0" variant="link">
                      <a href={href}>{name}</a>
                    </Button>
                  </CardTitle>
                  <CardDescription>
                    {locale === 'en-US' ? english : text}
                  </CardDescription>
                </CardHeader>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <PublicHomeFaq />
    </div>
  );
}
