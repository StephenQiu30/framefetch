'use client';

import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/ssr/ArrowCounterClockwise';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/ssr/DownloadSimple';
import { FilmSlateIcon } from '@phosphor-icons/react/dist/ssr/FilmSlate';
import { LinkSimpleIcon } from '@phosphor-icons/react/dist/ssr/LinkSimple';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/ssr/SlidersHorizontal';
import { SparkleIcon } from '@phosphor-icons/react/dist/ssr/Sparkle';
import { useEffect, useRef, useState } from 'react';
import { AnalysisLanguageField } from '@/components/analysis/analysis-language-field';
import DownloadState from '@/components/downloads/download-state';
import { SplitLayout } from '@/components/layout/split-layout';
import MediaCover from '@/components/media/media-cover';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLocale } from '@/lib/i18n/i18n-provider';
import { IntakeSurface } from './content-intake-hero';
import InspectionWorkspace from './inspection-workspace';
import { LinkDownloadForm } from './link-download-form';
import {
  downloadSteps,
  exampleInspection,
  exampleJob,
  examples,
  formats,
} from './preview-data';
import { PreviewReport } from './preview-report';

const steps = [
  { id: 'link', zh: '解析链接', en: 'Link', icon: LinkSimpleIcon },
  { id: 'format', zh: '选择画质', en: 'Quality', icon: SlidersHorizontalIcon },
  { id: 'download', zh: '下载', en: 'Download', icon: DownloadSimpleIcon },
  { id: 'report', zh: 'AI 分析', en: 'AI analysis', icon: SparkleIcon },
] as const;
type Stage = (typeof steps)[number]['id'];
type Phase = Stage | 'parsing' | 'analyzing';

export function ProductPreview() {
  const uiLocale = useLocale();
  const locale = uiLocale === 'en-US' ? 'en' : 'zh';
  const [language, setLanguage] = useState(uiLocale);
  const en = locale === 'en';
  const [example, selectExample] = useState(examples[0]);
  const [format, setFormat] = useState(formats[0]);
  const [phase, setPhase] = useState<Phase>('link');
  const [step, setStep] = useState(0);
  const stage =
    phase === 'parsing' ? 'link' : phase === 'analyzing' ? 'download' : phase;
  const panel = useRef<HTMLDivElement>(null);
  const title = example[locale];
  const job = exampleJob(title, format, step);
  const complete = job.file_available;

  useEffect(() => {
    if (phase === 'parsing' || phase === 'analyzing') {
      const timer = setTimeout(
        () => setPhase(phase === 'parsing' ? 'format' : 'report'),
        phase === 'parsing' ? 450 : 850,
      );
      return () => clearTimeout(timer);
    }
    if (phase === 'download' && !complete) {
      const timer = setInterval(
        () =>
          setStep((current) => Math.min(current + 1, downloadSteps.length - 1)),
        380,
      );
      return () => clearInterval(timer);
    }
  }, [phase, complete]);

  const previous = useRef(stage);
  useEffect(() => {
    if (previous.current === stage) return;
    previous.current = stage;
    // A removed or disabled submit button leaves focus on the document.
    // Don't take it back if the visitor has moved elsewhere during the wait.
    const nextFrame = requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      panel.current
        ?.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
        ?.focus({ preventScroll: true });
      panel.current?.closest('section')?.scrollIntoView?.({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(nextFrame);
  }, [stage]);

  function restart() {
    setPhase('link');
    setStep(0);
    selectExample(examples[0]);
    setFormat(formats[0]);
    setLanguage(uiLocale);
  }
  return (
    <section
      aria-label={en ? 'Workspace preview' : '工作台预览'}
      id="preview"
      tabIndex={-1}
      className="scroll-mt-4 overflow-hidden rounded-xl bg-card shadow-xl shadow-foreground/5 ring-1 ring-foreground/10"
    >
      <Tabs
        ref={panel}
        value={stage}
        onValueChange={(next) => {
          if (next === 'download') setStep(0);
          setPhase(next as Stage);
        }}
        className="gap-0"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b bg-muted/50 px-3 pt-3 sm:px-6 sm:py-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <FilmSlateIcon aria-hidden className="size-5" />
            {en ? 'Workspace' : '工作台'}
            <Badge variant="outline">{en ? 'Demo' : '模拟数据'}</Badge>
          </div>
          <TabsList
            variant="line"
            aria-label={en ? 'Workflow' : '体验流程'}
            className="order-last w-full sm:order-none sm:w-auto"
          >
            {steps.map(({ id, icon: Icon, ...labels }) => (
              <TabsTrigger key={id} value={id}>
                <Icon className="hidden md:block" aria-hidden />
                {labels[locale]}
              </TabsTrigger>
            ))}
          </TabsList>
          <Button variant="ghost" size="sm" onClick={restart}>
            <ArrowCounterClockwiseIcon data-icon="inline-start" aria-hidden />
            {en ? 'Restart' : '重新体验'}
          </Button>
        </div>
        <TabsContent value="link">
          <div className="flex flex-col gap-6 p-4 sm:p-8">
            <IntakeSurface
              mode="link"
              sampleDescription={
                en
                  ? 'Pick a sample, then inspect its link. This local demo uses no AI credits.'
                  : '选择样片后点击「解析媒体」。演示仅使用本地数据，不下载文件，也不消耗 AI 额度。'
              }
            >
              <LinkDownloadForm
                readOnly
                busy={phase === 'parsing'}
                disabled={phase === 'parsing'}
                invalid={false}
                hasResult={false}
                url={`https://example.com/videos/${example.id}`}
                onInspect={() => setPhase('parsing')}
              />
            </IntakeSurface>
            <RadioGroup
              aria-label={en ? 'Sample videos' : '选择样片'}
              disabled={phase === 'parsing'}
              value={example.id}
              onValueChange={(id) =>
                selectExample(
                  examples.find((item) => item.id === id) ?? examples[0],
                )
              }
              className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-5"
            >
              {examples.map((item) => (
                <Field
                  key={item.id}
                  orientation="horizontal"
                  className="relative"
                >
                  <div className="flex w-full flex-row items-center gap-3 sm:flex-col sm:items-stretch">
                    <div className="w-1/3 overflow-hidden rounded-lg sm:w-full">
                      <MediaCover
                        priority
                        compact
                        alt=""
                        src={`/${item.id}.svg`}
                      />
                    </div>
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <RadioGroupItem
                        className="relative z-10"
                        id={`demo-${item.id}`}
                        value={item.id}
                      />
                      <FieldLabel
                        className="cursor-pointer after:absolute after:inset-0"
                        htmlFor={`demo-${item.id}`}
                      >
                        {item[locale]}
                      </FieldLabel>
                      <span className="ml-auto font-mono text-xs text-muted-foreground">
                        00:12
                      </span>
                    </div>
                  </div>
                </Field>
              ))}
            </RadioGroup>
          </div>
        </TabsContent>
        <TabsContent value="format" className="p-4 sm:p-8">
          <InspectionWorkspace
            embedded
            busy={false}
            inspection={exampleInspection(example.id, title)}
            selectedId={format.id}
            onChange={(id) =>
              setFormat(formats.find((item) => item.id === id) ?? formats[0])
            }
            onCreate={() => {
              setStep(0);
              setPhase('download');
            }}
            onUseUpload={restart}
          />
        </TabsContent>
        <TabsContent value="download" className="p-4 sm:p-8">
          <SplitLayout columns="primary">
            <div className="flex flex-col gap-3">
              <MediaCover alt={title} src={`/${example.id}.svg`} />
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-lg font-medium">{title}</h2>
                <Badge variant="secondary">MP4</Badge>
                <Badge variant="outline">{format.display_name}</Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  00:12
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-5 rounded-xl bg-muted/50 p-4 sm:p-6">
              <DownloadState job={job} simulated />
              {complete && (
                <AnalysisLanguageField
                  id="sample-language"
                  language={language}
                  onChange={setLanguage}
                  disabled={phase === 'analyzing'}
                />
              )}
              {complete && (
                <Button
                  className="mt-auto"
                  disabled={phase === 'analyzing'}
                  onClick={() => setPhase('analyzing')}
                >
                  {phase === 'analyzing' ? (
                    <Spinner aria-hidden data-icon="inline-start" />
                  ) : (
                    <SparkleIcon aria-hidden data-icon="inline-start" />
                  )}
                  {phase === 'analyzing'
                    ? en
                      ? 'Analyzing scenes…'
                      : '正在分析场景…'
                    : en
                      ? 'Start AI analysis'
                      : '开始 AI 分析'}
                </Button>
              )}
            </div>
          </SplitLayout>
        </TabsContent>
        <TabsContent value="report" className="p-4 sm:p-8">
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold">{title}</h2>
            <Badge variant="secondary">
              {en ? 'Analysis complete' : '分析完成'}
            </Badge>
          </div>
          <PreviewReport
            example={example}
            format={format}
            language={language}
          />
        </TabsContent>
      </Tabs>
    </section>
  );
}
