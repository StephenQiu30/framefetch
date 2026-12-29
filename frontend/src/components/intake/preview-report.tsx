'use client';
import { useRef, useState } from 'react';
import AnalysisSceneList from '@/components/analysis/analysis-scene-list';
import { SplitLayout } from '@/components/layout/split-layout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useLocale } from '@/lib/i18n/i18n-provider';
import type { examples, formats } from './preview-data';
import styles from './public-home.module.css';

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
          role="img"
          ref={frame}
          tabIndex={-1}
          aria-label={title}
          className={`${styles.frame} rounded-lg`}
          style={{ ...shot.style, backgroundImage }}
        />
        <ToggleGroup
          type="single"
          spacing={2}
          aria-label={en ? 'Choose shot' : '选择镜头'}
          className="w-full"
          value={String(index)}
          onValueChange={(value) => {
            if (value) setIndex(Number(value));
          }}
        >
          {shots.map((item, i) => (
            <ToggleGroupItem
              key={item.start}
              value={String(i)}
              className="flex-1"
            >
              <span
                aria-hidden
                className={`${styles.frame} hidden w-9 rounded-sm sm:block`}
                style={{ ...item.style, backgroundImage }}
              />
              {item.start}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <Tabs defaultValue="shots" className="gap-4">
        <TabsList variant="line" aria-label={en ? 'Project views' : '项目视图'}>
          <TabsTrigger value="shots">
            {en ? 'Storyboard' : '分镜分析'}
          </TabsTrigger>
          <TabsTrigger value="script">{en ? 'Script' : '剧本'}</TabsTrigger>
          <TabsTrigger value="media">{en ? 'Media' : '素材信息'}</TabsTrigger>
        </TabsList>
        <div aria-live="polite" className="flex flex-col gap-2">
          <span className="font-mono text-xs text-muted-foreground">
            0{index + 1} / 03　 {shot.start} – {shot.end}
          </span>
        </div>
        <TabsContent value="shots">
          <AnalysisSceneList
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
            onSelectTime={() => frame.current?.focus()}
          />
        </TabsContent>
        <TabsContent value="script">
          <h3 className="font-mono text-sm">{slug}</h3>
          <p className="mt-3 text-sm leading-7 text-muted-foreground">
            {script}
          </p>
        </TabsContent>
        <TabsContent value="media">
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
              <div key={key} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </TabsContent>
      </Tabs>
    </SplitLayout>
  );
}
