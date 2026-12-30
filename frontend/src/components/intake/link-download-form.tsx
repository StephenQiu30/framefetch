'use client';

import { ArrowRight, ClipboardText, X } from '@phosphor-icons/react';
import type { ClipboardEvent, FormEvent, KeyboardEvent } from 'react';
import { useContext, useRef } from 'react';
import { toast } from 'sonner';
import {
  CompactIntake,
  IntakeControlRow,
  IntakeSubmitButton,
} from '@/components/intake/intake-control-row';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useLocale } from '@/lib/i18n/i18n-provider';

export function LinkDownloadForm({
  validationError,
  busy,
  disabled,
  hasResult,
  invalid,
  onInspect,
  onUrlChange,
  readOnly = false,
  url,
}: {
  validationError?: string | null;
  busy: boolean;
  disabled: boolean;
  hasResult: boolean;
  invalid: boolean;
  onInspect: () => void;
  url: string;
} & (
  | { readOnly: true; onUrlChange?: never }
  | { readOnly?: false; onUrlChange: (value: string) => void }
)) {
  const input = useRef<HTMLTextAreaElement>(null);
  const compact = useContext(CompactIntake);
  const en = useLocale() === 'en-US';
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!disabled) onInspect();
  };

  const handleKeyDown = (
    event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => {
    if (
      event.key === 'Enter' &&
      !event.nativeEvent.isComposing &&
      (compact || event.ctrlKey || event.metaKey)
    ) {
      event.preventDefault();
      if (!disabled) onInspect();
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text');
    if (!/[\r\n]/.test(pasted)) return;
    event.preventDefault();
    const start = event.currentTarget.selectionStart ?? url.length;
    const end = event.currentTarget.selectionEnd ?? start;
    onUrlChange?.(
      `${url.slice(0, start)}${pasted.replace(/\s+/g, ' ')}${url.slice(end)}`.slice(
        0,
        4096,
      ),
    );
  };

  async function paste() {
    const field = input.current;
    if (!field || disabled || !onUrlChange) return;
    field.focus();
    try {
      const text = await navigator.clipboard.readText();
      if (
        input.current !== field ||
        field.disabled ||
        field.value !== url ||
        !text
      )
        return;
      const start = field.selectionStart;
      const end = field.selectionEnd;
      const insert = text.slice(0, field.maxLength - url.length + end - start);
      onUrlChange(url.slice(0, start) + insert + url.slice(end));
      requestAnimationFrame(() => {
        if (input.current === field && document.activeElement === field)
          field.setSelectionRange(start + insert.length, start + insert.length);
      });
    } catch {
      toast.error(
        en
          ? 'Paste directly in the text area.'
          : '无法读取剪贴板，请在输入区手动粘贴。',
      );
    }
  }
  const control = {
    'aria-describedby': invalid ? 'download-workspace-error' : undefined,
    'aria-invalid': invalid || undefined,
    'aria-label': en ? 'Public video URL' : '公开视频地址',
    id: 'public-media-input',
    maxLength: 4096,
    disabled,
    readOnly,
    placeholder: en ? 'Paste link or share text' : '粘贴公开视频链接或分享文案',
    value: url,
    onKeyDown: handleKeyDown,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => onUrlChange?.(event.target.value),
  };
  const label = en
    ? busy
      ? 'Inspecting…'
      : hasResult
        ? 'Inspect again'
        : 'Inspect link'
    : busy
      ? '解析中…'
      : hasResult
        ? '重新解析'
        : compact
          ? '解析媒体'
          : '解析视频';
  return (
    <Form className="flex flex-col gap-4" onSubmit={submit}>
      <IntakeControlRow
        data-invalid={invalid || undefined}
        tools={
          !readOnly && (
            <div className="flex items-center gap-1 text-muted-foreground">
              <Button
                type="button"
                variant="ghost"
                className="h-11"
                onClick={paste}
                disabled={disabled}
              >
                <ClipboardText aria-hidden data-icon="inline-start" />
                {en ? 'Paste' : '粘贴'}
              </Button>
              {url && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-10"
                  aria-label={en ? 'Clear input' : '清空输入'}
                  disabled={disabled}
                  onClick={() => {
                    onUrlChange?.('');
                    input.current?.focus();
                  }}
                >
                  <X aria-hidden />
                </Button>
              )}
            </div>
          )
        }
        action={
          <IntakeSubmitButton disabled={disabled}>
            {label}
            {busy ? (
              <Spinner aria-hidden data-icon="inline-end" />
            ) : (
              <ArrowRight aria-hidden data-icon="inline-end" />
            )}
          </IntakeSubmitButton>
        }
      >
        {compact ? (
          <Input
            {...control}
            autoComplete="url"
            controlSize="xl"
            onPaste={readOnly ? undefined : handlePaste}
          />
        ) : (
          <Textarea
            {...control}
            ref={input}
            aria-keyshortcuts="Meta+Enter Control+Enter"
            className="resize-none border-0 bg-transparent leading-relaxed text-foreground focus-visible:ring-0 aria-invalid:ring-0 md:text-lg"
          />
        )}
      </IntakeControlRow>
      {validationError && (
        <FieldError id="download-workspace-error">{validationError}</FieldError>
      )}
    </Form>
  );
}
