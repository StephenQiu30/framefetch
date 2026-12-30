'use client';

import { ArrowRight, ArrowUp, ClipboardText, X } from '@phosphor-icons/react';
import type { ClipboardEvent, FormEvent, KeyboardEvent } from 'react';
import { useContext, useRef, useState } from 'react';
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
  const [pasteTooLong, setPasteTooLong] = useState(false);
  const compact = useContext(CompactIntake);
  const en = useLocale() === 'en-US';
  const error = pasteTooLong
    ? en
      ? 'Paste up to 4096 characters. Try pasting just the link.'
      : '粘贴后将超过 4096 个字符，请缩短文案或只粘贴链接。'
    : validationError;
  const change = (value: string) => {
    setPasteTooLong(false);
    onUrlChange?.(value);
  };
  const inspect = () => {
    if (disabled) return;
    setPasteTooLong(false);
    if (!url.trim()) input.current?.focus();
    onInspect();
  };
  const toolLabel = url
    ? en
      ? 'Clear input'
      : '清空输入'
    : en
      ? 'Paste'
      : '粘贴';
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    inspect();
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
      inspect();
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

  function fits(field: HTMLTextAreaElement, text: string) {
    const length =
      field.value.length -
      field.selectionEnd +
      field.selectionStart +
      text.length;
    setPasteTooLong(length > field.maxLength);
    return length <= field.maxLength;
  }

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
      const insert = text.replace(/\r\n?/g, '\n');
      if (!fits(field, insert)) return;
      change(url.slice(0, start) + insert + url.slice(end));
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
    'aria-describedby':
      invalid || error ? 'download-workspace-error' : undefined,
    'aria-invalid': invalid || pasteTooLong || undefined,
    'aria-label': en ? 'Public video URL' : '公开视频地址',
    id: 'public-media-input',
    maxLength: 4096,
    disabled,
    readOnly,
    placeholder: en ? 'Paste link or share text' : '粘贴链接或分享文案',
    value: url,
    onKeyDown: handleKeyDown,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => change(event.target.value),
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
        data-invalid={invalid || pasteTooLong || undefined}
        tools={
          !readOnly && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 rounded-full text-muted-foreground sm:size-9"
              aria-label={toolLabel}
              title={toolLabel}
              disabled={disabled}
              onClick={
                url
                  ? () => {
                      change('');
                      input.current?.focus();
                    }
                  : paste
              }
            >
              {url ? (
                <X aria-hidden className="size-5" />
              ) : (
                <ClipboardText aria-hidden className="size-5" />
              )}
            </Button>
          )
        }
        action={
          compact ? (
            <IntakeSubmitButton disabled={disabled}>
              {label}
              {busy ? (
                <Spinner aria-hidden data-icon="inline-end" />
              ) : (
                <ArrowRight aria-hidden data-icon="inline-end" />
              )}
            </IntakeSubmitButton>
          ) : (
            <Button
              type="submit"
              size="icon"
              disabled={disabled}
              title={label}
              aria-label={label}
              aria-busy={busy}
              className="size-11 rounded-full sm:size-9"
            >
              {busy ? (
                <Spinner aria-hidden />
              ) : (
                <ArrowUp aria-hidden className="size-5" weight="bold" />
              )}
            </Button>
          )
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
            rows={1}
            {...control}
            ref={input}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onPaste={
              readOnly
                ? undefined
                : (event) => {
                    const text = event.clipboardData
                      .getData('text')
                      .replace(/\r\n?/g, '\n');
                    if (!fits(event.currentTarget, text))
                      event.preventDefault();
                  }
            }
            aria-keyshortcuts="Meta+Enter Control+Enter"
            className="max-h-72 min-h-11 resize-none overflow-y-auto border-0 bg-transparent px-0 py-2.5 leading-6 text-foreground caret-foreground focus-visible:ring-0 sm:max-h-80 aria-invalid:ring-0 forced-colors:focus-visible:outline-2 md:text-base"
          />
        )}
      </IntakeControlRow>
      {error && <FieldError id="download-workspace-error">{error}</FieldError>}
    </Form>
  );
}
