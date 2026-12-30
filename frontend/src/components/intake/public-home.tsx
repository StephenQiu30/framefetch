'use client';

import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  CheckCircleIcon,
  CpuIcon,
  DownloadSimpleIcon,
  FileTextIcon,
  FilmSlateIcon,
  GithubLogoIcon,
  HardDrivesIcon,
  LinkSimpleIcon,
  ShieldCheckIcon,
  SparkleIcon,
} from '@phosphor-icons/react';
import Image from 'next/image';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import BlurText from '@/components/react-bits/BlurText';
import GlareHover from '@/components/react-bits/GlareHover';
import LightRays from '@/components/react-bits/LightRays';
import SpotlightCard from '@/components/react-bits/SpotlightCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { siteConfig } from '@/lib/site';
import { exampleUrl, GuestWorkspace } from './guest-workspace';

const workflowIndex = [
  {
    id: 'intake',
    code: '01',
    zh: '链接解析',
    en: 'Intake',
    descZh: '公开链接与分享文案自动归类并探测真实格式',
    descEn: 'Inspect public URLs and resolve real media streams',
    icon: LinkSimpleIcon,
  },
  {
    id: 'deliver',
    code: '02',
    zh: '完整交付',
    en: 'Deliver',
    descZh: '异步下载、音画封装与 SHA-256 文件校验',
    descEn: 'Async download, muxing, and SHA-256 verification',
    icon: DownloadSimpleIcon,
  },
  {
    id: 'script',
    code: '03',
    zh: '剧本与素材',
    en: 'Documents',
    descZh: '支持 Markdown、Fountain、PDF、DOCX 与本地视频',
    descEn: 'Import Markdown, Fountain, PDF, DOCX, and local video',
    icon: FileTextIcon,
  },
  {
    id: 'analyze',
    code: '04',
    zh: 'AI 拉片',
    en: 'Analyze',
    descZh: '内置 Skill 逐镜拆解并导出 Markdown / DOCX',
    descEn: 'Built-in AI Skills with Markdown & DOCX reports',
    icon: SparkleIcon,
  },
] as const;

export function PublicHome() {
  const en = useLocale() === 'en-US';
  const t = useT();
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === 'light';
  const [motionReady, setMotionReady] = useState(false);

  useEffect(() => {
    const reduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    setMotionReady(!reduced);
  }, []);

  const spotlightColor = isLight ? '#5e6ad2' : '#7170ff';
  const spotlightTheme = isLight ? 'light' : 'dark';

  return (
    <div
      className="flex min-w-0 flex-col overflow-x-clip"
      data-home-view-root="public"
    >
      {/* 1. Full-bleed Linear Obsidian Hero with React Bits LightRays */}
      <section className="relative isolate overflow-hidden border-b border-border bg-background">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 overflow-hidden linear-mask-b"
        >
          {motionReady ? (
            <LightRays
              atmosphere={0.18}
              className="size-full"
              clickPulse={false}
              cursorShadow={false}
              fadeDistance={0.95}
              followMouse={false}
              glow={0.32}
              haze={0.22}
              intensity={isLight ? 0.22 : 0.65}
              lightMode={isLight}
              lightSpread={0.85}
              maxDevicePixelRatio={1}
              rayDensity={0.85}
              rayLength={1.25}
              raysColor={isLight ? '#5e6ad2' : '#b7b9ff'}
              raysOrigin="top-center"
              raysSpeed={0.35}
            />
          ) : null}
        </div>

        <div className="content-shell flex flex-col gap-12 pt-16 pb-20 sm:pt-24 sm:pb-28">
          <div className="flex max-w-4xl flex-col items-start gap-6">
            <Link
              className="focus-ring inline-flex items-center gap-2 rounded-full border border-border bg-surface-elevated/80 px-3 py-1 text-xs text-muted-foreground backdrop-blur-sm transition-colors hover:border-input hover:text-foreground"
              href="/self-hosting"
            >
              <Badge className="h-4 px-1.5 text-[10px]" variant="brand">
                MIT
              </Badge>
              <span>
                {en
                  ? 'Self-hosted video parsing & AI storyboard studio'
                  : '开源自托管 · 视频解析、剧本文档与 AI 拉片工作台'}
              </span>
              <ArrowRightIcon aria-hidden className="size-3" />
            </Link>

            <h1 className="type-hero text-foreground">
              {en
                ? 'Bring video and scripts together.'
                : '把视频和剧本放在一起，'}
              <span className="mt-1 block text-muted-foreground">
                {en
                  ? 'See how each shot tells the story.'
                  : '逐镜看清故事如何展开。'}
              </span>
            </h1>

            <BlurText
              animateBy="words"
              blur={4}
              className="max-w-xl text-base leading-relaxed text-muted-foreground"
              delay={20}
              direction="bottom"
              distance={12}
              stepDuration={0.28}
              text={
                en
                  ? 'Inspect authorized public links, verify full downloads, organize screenplays, and run evidence-backed AI analysis on your own server.'
                  : '解析已获授权的公开链接，校验完整文件下载，统一整理本地视频与剧本文档，在自己的服务器上生成可复核的 AI 分析报告。'
              }
              trigger="load"
            />

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button asChild size="pill">
                <Link href="/user/register">
                  {en ? 'Get started' : '开始使用'}
                  <ArrowRightIcon aria-hidden data-icon="inline-end" />
                </Link>
              </Button>
              <Button asChild size="pill" variant="secondary">
                <a href="#preview">{en ? 'Inspect a link' : '解析链接'}</a>
              </Button>
            </div>
          </div>

          {/* Floating Linear-inspired Workspace Chrome Preview */}
          <GlareHover
            background="transparent"
            borderColor="var(--border)"
            borderRadius="20px"
            className="w-full"
            glareColor={isLight ? '#5e6ad2' : '#ffffff'}
            glareOpacity={isLight ? 0.08 : 0.1}
            height="auto"
            mode="hover"
            rimGlint
            variant="sheen"
            width="100%"
          >
            <Card className="w-full gap-0 overflow-hidden rounded-3xl border-border bg-card/90 py-0 shadow-lg backdrop-blur-md">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-surface px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <FilmSlateIcon
                    aria-hidden
                    className="size-4 shrink-0 text-foreground"
                  />
                  <span className="truncate font-medium text-foreground">
                    Framefetch
                  </span>
                  <span aria-hidden className="opacity-40">
                    /
                  </span>
                  <span className="shrink-0 font-mono whitespace-nowrap">
                    INS-7674
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant="brand">Runner Ready</Badge>
                  <Badge className="hidden sm:inline-flex" variant="outline">
                    v.douyin.com
                  </Badge>
                </div>
              </div>

              <div className="grid min-w-0 gap-0 md:grid-cols-[220px_minmax(0,1fr)]">
                <div className="hidden flex-col gap-1 border-r border-border bg-sidebar/70 p-3 text-xs text-muted-foreground md:flex">
                  <span className="type-eyebrow px-2 py-1.5 text-muted-foreground/70">
                    {en ? 'Workspace' : '工作区'}
                  </span>
                  <div className="flex items-center gap-2 rounded-md bg-sidebar-accent px-2.5 py-1.5 font-medium text-sidebar-foreground">
                    <LinkSimpleIcon aria-hidden className="size-3.5" />
                    <span>{en ? 'Link Inspection' : '链接解析'}</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-md px-2.5 py-1.5">
                    <DownloadSimpleIcon aria-hidden className="size-3.5" />
                    <span>{en ? 'Downloads' : '下载记录'}</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-md px-2.5 py-1.5">
                    <FileTextIcon aria-hidden className="size-3.5" />
                    <span>{en ? 'Screenplays' : '剧本文档'}</span>
                  </div>
                  <div className="flex items-center gap-2 rounded-md px-2.5 py-1.5">
                    <SparkleIcon aria-hidden className="size-3.5" />
                    <span>{en ? 'AI Analysis' : 'AI 分析报告'}</span>
                  </div>
                </div>

                <div className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
                  <a
                    className="focus-ring group flex flex-col gap-4 rounded-xl border border-border bg-surface/70 p-4 transition-colors hover:border-input hover:bg-accent/40 sm:flex-row sm:items-center"
                    href={exampleUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <Image
                      alt=""
                      className="h-28 w-20 shrink-0 rounded-lg border border-border object-cover shadow-xs"
                      height={144}
                      src="/douyin-7674500434279406214.jpg"
                      unoptimized
                      width={108}
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="success">
                          <CheckCircleIcon aria-hidden />
                          {en ? 'Verified public sample' : '公开样本已核验'}
                        </Badge>
                        <Badge variant="secondary">0:19</Badge>
                        <Badge variant="outline">H.264 / MP4</Badge>
                      </div>
                      <p className="truncate text-base font-medium tracking-[-0.015em] text-foreground">
                        好像只能礼貌地问候😚
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>辣椒酱</span>
                        <span aria-hidden>·</span>
                        <span className="inline-flex items-center gap-1 font-mono group-hover:text-foreground">
                          v.douyin.com
                          <ArrowUpRightIcon aria-hidden className="size-3" />
                        </span>
                      </div>
                    </div>
                  </a>

                  <div className="grid gap-3 linear-mask-b sm:grid-cols-3">
                    {[
                      {
                        label: en ? 'Scope' : '内容范围',
                        value: 'public · clear HTTP(S)',
                      },
                      {
                        label: en ? 'Integrity' : '交付校验',
                        value: 'SHA-256 + ffprobe',
                      },
                      {
                        label: en ? 'Export' : '分析导出',
                        value: 'Markdown / DOCX',
                      },
                    ].map((metric) => (
                      <div
                        className="flex flex-col gap-1 rounded-lg border border-border/80 bg-surface-elevated/60 px-3.5 py-2.5"
                        key={metric.label}
                      >
                        <span className="text-xs text-muted-foreground">
                          {metric.label}
                        </span>
                        <span className="font-mono text-xs font-medium text-foreground">
                          {metric.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          </GlareHover>

          {/* Linear 4-cell Capability Index Bar */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {workflowIndex.map((item) => {
              const Icon = item.icon;
              return (
                <Card
                  className="gap-2 bg-surface/60 py-4 transition-colors hover:border-input hover:bg-surface-elevated/70"
                  key={item.id}
                  size="sm"
                >
                  <CardContent className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Icon aria-hidden className="size-3.5 text-brand" />
                        {en ? item.en : item.zh}
                      </span>
                      <span className="font-mono opacity-60">{item.code}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {en ? item.descEn : item.descZh}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Interactive Public Inspection Workbench */}
      <div className="content-shell py-20 sm:py-28">
        <GuestWorkspace />
      </div>

      <Separator />

      {/* 3. Asymmetric Linear Bento Grid with React Bits SpotlightCard */}
      <section className="content-shell flex flex-col gap-12 py-20 sm:py-28">
        <div className="flex max-w-3xl flex-col gap-2">
          <span className="type-eyebrow text-brand">
            {en ? 'CORE WORKFLOW' : '核心工作流'}
          </span>
          <h2 className="type-section">
            <span className="text-foreground">
              {en
                ? 'Built for precision media work.'
                : '为精密媒体工作流而建。'}
            </span>{' '}
            <span className="text-muted-foreground">
              {en
                ? 'From public links and scripts to verifiable analysis.'
                : '从公开链接与剧本文档，到可复核的镜头与结构报告。'}
            </span>
          </h2>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          {/* Asymmetric 65% Card */}
          <SpotlightCard
            borderGlow={0.55}
            className="flex flex-col justify-between gap-6 rounded-2xl p-6 sm:p-8 lg:col-span-7"
            intensity={0.14}
            spotlightColor={spotlightColor}
            spotlightSize={320}
            style={{ backgroundColor: 'var(--card)', boxShadow: 'none' }}
            theme={spotlightTheme}
          >
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Badge variant="brand">
                  {en ? 'Inspection & Delivery' : '解析与完整交付'}
                </Badge>
                <Badge variant="outline">Outbox + Kafka</Badge>
              </div>
              <p className="text-base leading-relaxed">
                <span className="font-medium text-foreground">
                  {en
                    ? 'Verified full-file delivery.'
                    : '端到端校验的完整文件交付。'}
                </span>{' '}
                <span className="text-muted-foreground">
                  {en
                    ? 'Inspect formats upfront, run downloads asynchronously in isolated workers, and verify duration, streams, and SHA-256 before writing to storage.'
                    : '先探测真实可用画质，再交由隔离 Worker 异步拉取与封装，写入存储前严格核对音画轨道、时长与 SHA-256。'}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                '1080p · H.264 / AAC',
                'ffprobe verified',
                'SHA-256 digest',
              ].map((item) => (
                <div
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface-elevated/70 px-3 py-2 font-mono text-xs text-muted-foreground"
                  key={item}
                >
                  <CheckCircleIcon
                    aria-hidden
                    className="size-3.5 shrink-0 text-success"
                  />
                  <span>{item}</span>
                </div>
              ))}
            </div>
          </SpotlightCard>

          {/* Asymmetric 35% Card */}
          <SpotlightCard
            borderGlow={0.55}
            className="flex flex-col justify-between gap-6 rounded-2xl p-6 sm:p-8 lg:col-span-5"
            intensity={0.14}
            spotlightColor={spotlightColor}
            spotlightSize={280}
            style={{ backgroundColor: 'var(--card)', boxShadow: 'none' }}
            theme={spotlightTheme}
          >
            <div className="flex flex-col gap-3">
              <Badge variant="secondary">
                {en ? 'Screenplays & Local Media' : '剧本与本地导入'}
              </Badge>
              <p className="text-base leading-relaxed">
                <span className="font-medium text-foreground">
                  {en ? 'Unified document reader.' : '统一剧本文档解析与阅读。'}
                </span>{' '}
                <span className="text-muted-foreground">
                  {en
                    ? 'Upload Markdown, Fountain, TXT, PDF, or DOCX scripts alongside local videos with resumable chunked transfer.'
                    : '支持 Markdown、Fountain、TXT、PDF、DOCX 与本地视频分片导入，保留章节目录与完整原文。'}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {['Markdown', 'Fountain', 'PDF', 'DOCX', 'MP4 / MOV'].map(
                (ext) => (
                  <Badge key={ext} variant="outline">
                    {ext}
                  </Badge>
                ),
              )}
            </div>
          </SpotlightCard>

          {/* Symmetric 50% Card */}
          <SpotlightCard
            borderGlow={0.55}
            className="flex flex-col justify-between gap-6 rounded-2xl p-6 sm:p-8 lg:col-span-6"
            intensity={0.14}
            spotlightColor={spotlightColor}
            spotlightSize={300}
            style={{ backgroundColor: 'var(--card)', boxShadow: 'none' }}
            theme={spotlightTheme}
          >
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Badge variant="brand">AI Skills</Badge>
                <Badge variant="outline">Pi Model Gateway</Badge>
              </div>
              <p className="text-base leading-relaxed">
                <span className="font-medium text-foreground">
                  {en
                    ? 'Evidence-backed storyboard & review.'
                    : '有时间码依据的 AI 拉片与审稿。'}
                </span>{' '}
                <span className="text-muted-foreground">
                  {en
                    ? 'Run built-in video and screenplay Skills through your configured official model channels and jump directly to cited timestamps.'
                    : '通过你配置的官方模型渠道执行内置影视与剧本 Skill，点击时间码直达视频位置，支持导出 Markdown 与 DOCX。'}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Badge variant="success">
                <CheckCircleIcon aria-hidden />
                {en ? 'Storyboard ready' : '分镜拆解完成'}
              </Badge>
              <Separator className="h-3.5" orientation="vertical" />
              <span className="font-mono text-xs text-muted-foreground">
                Volcengine Ark · DeepSeek · OpenAI
              </span>
            </div>
          </SpotlightCard>

          {/* Symmetric 50% Card */}
          <SpotlightCard
            borderGlow={0.55}
            className="flex flex-col justify-between gap-6 rounded-2xl p-6 sm:p-8 lg:col-span-6"
            intensity={0.14}
            spotlightColor={spotlightColor}
            spotlightSize={300}
            style={{ backgroundColor: 'var(--card)', boxShadow: 'none' }}
            theme={spotlightTheme}
          >
            <div className="flex flex-col gap-3">
              <Badge variant="secondary">
                {en ? 'Trust Boundaries' : '明确的安全与内容边界'}
              </Badge>
              <p className="text-base leading-relaxed">
                <span className="font-medium text-foreground">
                  {en
                    ? 'Strict network & content isolation.'
                    : '受控出口代理与清晰授权边界。'}
                </span>{' '}
                <span className="text-muted-foreground">
                  {en
                    ? 'No DRM decryption, no private-network SSRF, and encrypted credential storage isolated from public workers.'
                    : '不解密受保护流、阻断私网出口访问、凭据仅在私有网关本次请求中使用，数据始终保留在你自己的基础设施内。'}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
              <ShieldCheckIcon aria-hidden className="size-4 text-brand" />
              <span>PostgreSQL · Kafka · Redis · MinIO</span>
            </div>
          </SpotlightCard>
        </div>
      </section>

      <Separator />

      {/* 4. Linear 3-Column Hairline Self-Hosting & Ecosystem Strip */}
      <section className="content-shell flex flex-col gap-12 py-20 sm:py-28">
        <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
          <div className="flex max-w-2xl flex-col gap-2">
            <span className="type-eyebrow text-muted-foreground">
              {en ? 'SELF-HOSTING & OPEN SOURCE' : '自托管与开源生态'}
            </span>
            <h2 className="type-section">
              <span className="text-foreground">
                {en
                  ? 'Run Framefetch on your own server.'
                  : '在自己的服务器上运行帧取。'}
              </span>{' '}
              <span className="text-muted-foreground">
                {en
                  ? 'Own your storage, models, and clients.'
                  : '自己决定素材存放位置与分析模型。'}
              </span>
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild size="pill">
              <Link href="/self-hosting">{t('chrome.selfHosting')}</Link>
            </Button>
            <Button asChild size="pill" variant="outline">
              <a
                href={siteConfig.repositoryUrl}
                rel="noreferrer"
                target="_blank"
              >
                <GithubLogoIcon aria-hidden data-icon="inline-start" />
                {t('home.viewSource')}
                <ArrowRightIcon aria-hidden data-icon="inline-end" />
              </a>
            </Button>
          </div>
        </div>

        <div className="grid divide-y divide-border border-y border-border md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="flex flex-col gap-3 py-6 md:py-8 md:pr-8">
            <HardDrivesIcon aria-hidden className="size-5 text-foreground" />
            <h3 className="text-sm font-medium text-foreground">
              {en ? 'Docker Compose Ready' : 'Docker Compose 一键编排'}
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {en
                ? 'Connect directly to your existing PostgreSQL, Kafka, Redis, and MinIO infrastructure without vendor lock-in.'
                : '直接复用你已有的 PostgreSQL、Kafka、Redis 与 MinIO 基础设施，提供 Web、API 与独立 Worker 镜像。'}
            </p>
            <Button
              asChild
              className="mt-auto w-fit px-0"
              size="sm"
              variant="link"
            >
              <Link href="/self-hosting">
                {en ? 'Deployment guide' : '查看部署步骤'}
                <ArrowRightIcon aria-hidden data-icon="inline-end" />
              </Link>
            </Button>
          </div>

          <div className="flex flex-col gap-3 py-6 md:px-8 md:py-8">
            <CpuIcon aria-hidden className="size-5 text-foreground" />
            <h3 className="text-sm font-medium text-foreground">
              {en ? 'Web, Desktop & Mobile' : '多端协同，共享同一工作站'}
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {en
                ? 'Pair the Next.js Web workspace with the open-source Electron desktop app and Flutter iOS/Android client.'
                : '除 Next.js Web 工作区外，开源提供 Electron 桌面端与 Flutter 移动端，所有客户端共用同一服务端。'}
            </p>
            <Button
              asChild
              className="mt-auto w-fit px-0"
              size="sm"
              variant="link"
            >
              <Link href="/guide">
                {en ? 'Read the guide' : '阅读使用指南'}
                <ArrowRightIcon aria-hidden data-icon="inline-end" />
              </Link>
            </Button>
          </div>

          <div className="flex flex-col gap-3 py-6 md:py-8 md:pl-8">
            <ShieldCheckIcon aria-hidden className="size-5 text-foreground" />
            <h3 className="text-sm font-medium text-foreground">
              {en ? 'MIT Licensed & Transparent' : 'MIT 开源与清晰边界'}
            </h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {en
                ? 'No telemetry, no hosted SaaS lock-in. Export any generated analysis report as clean Markdown or DOCX.'
                : '无内置第三方追踪，不绑定云端托管。每份生成的分析报告都可随时导出为标准 Markdown 或 DOCX。'}
            </p>
            <Button
              asChild
              className="mt-auto w-fit px-0"
              size="sm"
              variant="link"
            >
              <Link href="/about">
                {en ? 'About Framefetch' : '了解项目原则'}
                <ArrowRightIcon aria-hidden data-icon="inline-end" />
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
