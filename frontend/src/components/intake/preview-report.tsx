'use client';

import { useRef, useState } from 'react';
import AnalysisSceneList from '@/components/analysis/analysis-scene-list';
import { SplitLayout } from '@/components/layout/split-layout';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useLocale } from '@/lib/i18n/i18n-provider';
import type { examples, formats } from './preview-data';

export function PreviewReport({
  example,
  format,
  language,
}: {
  language: 'zh-CN' | 'en-US';
  example: (typeof examples)[number];
  format: (typeof formats)[number];
}) {
  const frame = useRef<HTMLDivElement>(null);
  const shots = example.shots;
  const backgroundImage = `url(/${example.id}.svg)`;
  const en = useLocale() === 'en-US';
  const [index, setIndex] = useState(0);
  const shot = shots[index];
  const [title, scale, movement, description, slug, script] =
    language === 'en-US' ? shot.en : shot.zh;

  return (
    <SplitLayout columns="primary">
      <div className="flex flex-col gap-3">
        <div
          aria-label={title}
          className="aspect-video w-full overflow-hidden rounded-xl border border-border bg-surface-elevated bg-cover bg-center shadow-xs transition-all"
          ref={frame}
          role="img"
          style={{ ...shot.style, backgroundImage }}
          tabIndex={-1}
        />
        <ToggleGroup
          aria-label={en ? 'Choose shot' : '选择镜头'}
          className="w-full"
          onValueChange={(value) => {
            if (value) setIndex(Number(value));
          }}
          spacing={2}
          type="single"
          value={String(index)}
        >
          {shots.map((item, i) => (
            <ToggleGroupItem
              className="flex-1 gap-2"
              key={item.start}
              value={String(i)}
            >
              <span
                aria-hidden
                className="hidden aspect-video w-9 shrink-0 rounded-sm border border-border bg-cover bg-center sm:block"
                style={{ ...item.style, backgroundImage }}
              />
              <span className="font-mono text-xs">{item.start}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <Tabs className="gap-4" defaultValue="shots">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList aria-label={en ? 'Project views' : '项目视图'}>
            <TabsTrigger value="shots">
              {en ? 'Storyboard' : '分镜分析'}
            </TabsTrigger>
            <TabsTrigger value="script">{en ? 'Script' : '剧本'}</TabsTrigger>
            <TabsTrigger value="media">{en ? 'Media' : '素材信息'}</TabsTrigger>
          </TabsList>
          <Badge aria-live="polite" className="font-mono" variant="outline">
            0{index + 1} / 03 · {shot.start} – {shot.end}
          </Badge>
        </div>

        <TabsContent value="shots">
          <AnalysisSceneList
            onSelectTime={() => frame.current?.focus()}
            scenes={[
              {
                id: shot.start,
                index: index + 1,
                title,
                start_ms: Number(shot.start.slice(3)) * 1000,
                end_ms: Number(shot.end.slice(3)) * 1000,
                location:
                  language === 'en-US' ? '' : (slug.split(' · ')[1] ?? ''),
                description,
                narrative_function: script,
                visual_rules: [scale, movement],
                continuity_risks: [],
                evidence_shot_ids: [],
              },
            ]}
          />
        </TabsContent>

        <TabsContent value="script">
          <Card size="sm">
            <CardContent className="flex flex-col gap-3">
              <h3 className="font-mono text-xs font-medium text-foreground">
                {slug}
              </h3>
              <p className="text-sm leading-7 text-muted-foreground">
                {script}
              </p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="media">
          <Card size="sm">
            <CardContent>
              <dl className="flex flex-col gap-3 text-sm">
                {[
                  [en ? 'Source' : '源文件', `${example.id}.mp4`],
                  [
                    en ? 'Resolution' : '分辨率',
                    [format.plan.width, format.plan.height].join(' × '),
                  ],
                  [en ? 'Frame rate' : '帧率', '24 fps'],
                  [
                    en ? 'Shot length' : '镜头时长',
                    `${String(
                      Number(shot.end.slice(3)) - Number(shot.start.slice(3)),
                    )} s`,
                  ],
                ].map(([key, value]) => (
                  <div
                    className="flex items-center justify-between gap-2 border-b border-border/60 pb-2 last:border-b-0 last:pb-0"
                    key={key}
                  >
                    <dt className="text-muted-foreground">{key}</dt>
                    <dd className="font-mono text-xs text-foreground">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </SplitLayout>
  );
}
