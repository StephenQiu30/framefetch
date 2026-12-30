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
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from '@/components/ui/item';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { siteConfig, sourceRepositories } from '@/lib/site';

import styles from './public-home.module.css';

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
    <div className="flex flex-col gap-10">
      <section aria-labelledby="workflow-title" className={styles.chapter}>
        <div>
          <h2 className={styles.heading} id="workflow-title">
            {t('home.workflowTitle')}
          </h2>
          <p className="mt-4 max-w-prose text-base text-muted-foreground">
            {t('home.description')}
          </p>
        </div>
        <PublicHomeWorkflow items={workflow} label={t('home.workflowList')} />
      </section>
      <section
        aria-labelledby="capabilities-title"
        className={styles.chapter}
        id="capabilities"
        tabIndex={-1}
      >
        <h2
          className="text-xl font-semibold tracking-tight sm:text-2xl"
          id="capabilities-title"
        >
          {t('home.capabilitiesTitle')}
        </h2>
        <PublicHomeCapabilities items={capabilities} />
      </section>
      <SplitLayout
        columns="primary"
        className="scroll-mt-4"
        id="architecture"
        tabIndex={-1}
      >
        <section
          aria-labelledby="architecture-title"
          className="flex scroll-mt-4 flex-col gap-4"
        >
          <h2
            className="text-xl font-semibold tracking-tight sm:text-2xl"
            id="architecture-title"
          >
            {t('home.architectureTitle')}
          </h2>
          <Item variant="outline">
            <ItemContent>
              <ItemTitle>{t('home.architectureItemTitle')}</ItemTitle>
              <ItemDescription className="line-clamp-none">
                {t('home.architectureBody')}
              </ItemDescription>
            </ItemContent>
          </Item>
          <Button asChild className="self-start" variant="secondary">
            <a
              href={`${siteConfig.repositoryUrl}/blob/main/README.md#快速开始`}
            >
              {t('home.readDeploy')}
              <ArrowUpRightIcon aria-hidden data-icon="inline-end" />
            </a>
          </Button>
        </section>
        <section aria-label={t('home.safeguardsLabel')}>
          <PublicHomeSafeguards items={safeguards} />
        </section>
      </SplitLayout>
      <section
        aria-labelledby="repositories-title"
        className="flex flex-col gap-4"
        id="repositories"
      >
        <h2
          className="text-xl font-semibold tracking-tight sm:text-2xl"
          id="repositories-title"
        >
          {t('home.repositoriesTitle')}
        </h2>
        <div>
          <Button asChild variant="outline">
            <a href={siteConfig.repositoryUrl} rel="noreferrer" target="_blank">
              <GithubLogoIcon aria-hidden data-icon="inline-start" />
              {t('home.viewSource')}
              <ArrowUpRightIcon aria-hidden data-icon="inline-end" />
            </a>
          </Button>
        </div>
        <ItemGroup className="grid gap-4 md:grid-cols-3">
          {sourceRepositories.map(({ name, href, text, english }) => (
            <Item variant="outline" key={name} role="listitem">
              <ItemContent>
                <ItemTitle>
                  <Button asChild variant="link">
                    <a href={href}>{name}</a>
                  </Button>
                </ItemTitle>
                <ItemDescription className="line-clamp-none">
                  {locale === 'en-US' ? english : text}
                </ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
      </section>
      <PublicHomeFaq />
    </div>
  );
}
