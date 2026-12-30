'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ScreenplayUploadForm } from '@/components/screenplay/screenplay-upload-form';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { ContentIntakeHero, type IntakeMode } from './content-intake-hero';
import { GuestPreview } from './guest-preview';
import { LinkDownloadForm } from './link-download-form';
import { MediaUploadForm } from './media-upload-form';

export function GuestWorkspace() {
  const t = useT();
  const en = useLocale() === 'en-US';
  const [mode, setMode] = useState<IntakeMode>('link');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [prompt, setPrompt] = useState(false);
  function requestLogin() {
    setPrompt(true);
  }
  function reset() {
    setFile(null);
    setPrompt(false);
  }
  const upload = {
    busy: false,
    canCancel: false,
    file,
    fileInvalid: false,
    onCancel: reset,
    onFileSelect: (value: File | null) => {
      setFile(value);
      setPrompt(false);
    },
    onStart: requestLogin,
    phase: 'idle' as const,
    progress: 0,
  };
  return (
    <section id="preview" tabIndex={-1} aria-label={t('chrome.preview')}>
      <GuestPreview>
        <ContentIntakeHero
          guest
          mode={mode}
          disabled={false}
          onModeChange={(value) => {
            reset();
            setMode(value);
          }}
          linkForm={
            <LinkDownloadForm
              busy={false}
              disabled={false}
              invalid={false}
              hasResult={false}
              url={url}
              onUrlChange={(value) => {
                setUrl(value);
                setPrompt(false);
              }}
              onInspect={requestLogin}
            />
          }
          videoForm={<MediaUploadForm {...upload} declaredOrigin="user_file" />}
          watermarkForm={
            <MediaUploadForm
              {...upload}
              declaredOrigin="user_file"
              removeWatermark
            />
          }
          screenplayForm={
            <ScreenplayUploadForm {...upload} layout="workspace" error={null} />
          }
        />
        {prompt && (
          <Alert role="status">
            <AlertDescription>
              <p>
                {en
                  ? 'Sign in first, then enter your source again.'
                  : '请先登录，再重新输入链接或选择文件。'}{' '}
                <Button asChild variant="link" size="sm">
                  <Link href="/user/login">{t('home.signIn')}</Link>
                </Button>
              </p>
            </AlertDescription>
          </Alert>
        )}
      </GuestPreview>
    </section>
  );
}
