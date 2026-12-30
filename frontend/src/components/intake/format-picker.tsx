'use client';

import { FileVideo } from '@phosphor-icons/react';
import { cn } from 'cn';
import { PageEmptyNotice } from '@/components/layout/page-empty-notice';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from '@/components/ui/field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useLocale } from '@/lib/i18n/i18n-provider';
import { audioCodecLabel } from '@/lib/media-format';

const zhFpsLabels = {
  fps_30: '最高 30 FPS',
  fps_60: '最高 60 FPS',
  above_60: '高帧率',
};

export default function FormatPicker({
  formats,
  mediaKind = 'image_gallery',
  onChange,
  selectedId,
  singleColumn = false,
}: {
  formats: API.FormatResponse[];
  mediaKind?: API.MediaKind;
  onChange: (id: string) => void;
  selectedId: string;
  singleColumn?: boolean;
}) {
  const en = useLocale() === 'en-US';
  const fpsLabels = en
    ? {
        fps_30: 'Up to 30 fps',
        fps_60: 'Up to 60 fps',
        above_60: 'High frame rate',
      }
    : zhFpsLabels;

  if (!formats.length) {
    return (
      <PageEmptyNotice
        compact
        description="当前媒体没有可用的下载版本。"
        icon={<FileVideo aria-hidden />}
        title="没有可用格式"
      />
    );
  }

  return (
    <RadioGroup
      aria-label={en ? 'Choose download quality' : '选择下载版本'}
      className={cn('min-h-0 gap-2', !singleColumn && 'sm:grid-cols-2')}
      onValueChange={onChange}
      value={selectedId}
    >
      {formats.map((format) => {
        const plan = format.plan;
        return (
          <FieldLabel
            className="w-full cursor-pointer rounded-lg border border-border bg-surface/60 px-3 py-2.5 transition-colors hover:border-input hover:bg-accent/40 has-[[data-state=checked]]:border-brand/60 has-[[data-state=checked]]:bg-accent/70"
            htmlFor={format.id}
            key={format.id}
          >
            <Field orientation="horizontal">
              <RadioGroupItem
                aria-describedby={`${format.id}-description`}
                aria-labelledby={`${format.id}-label`}
                id={format.id}
                value={format.id}
              />
              <FieldContent>
                <FieldTitle id={`${format.id}-label`}>
                  {format.display_name}
                </FieldTitle>
                <FieldDescription
                  className="font-mono text-xs"
                  id={`${format.id}-description`}
                >
                  {plan
                    ? `${plan.width}×${plan.height} · ${plan.video_codec_family.toUpperCase()} · ${audioCodecLabel(plan.audio_codec_family)} · ${fpsLabels[plan.fps_bucket]}`
                    : mediaKind === 'video_collection'
                      ? '视频合集 · 视频 ZIP'
                      : '官方图文 · 原图 ZIP'}
                </FieldDescription>
              </FieldContent>
            </Field>
          </FieldLabel>
        );
      })}
    </RadioGroup>
  );
}
