'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Download,
  FileVideo,
  Hash,
  Link2,
  Search,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { pastedLink } from './contract';
import type { useDownload } from './use-download';

interface FormProps {
  lookup: boolean;
  minimal?: boolean;
  download: ReturnType<typeof useDownload>;
}

export function DownloadForm({ lookup, minimal = false, download }: FormProps) {
  const { input, change, job, fieldError, notice, busy, submit } = download;
  const field = useRef<HTMLInputElement>(null);
  const [pasteHint, setPasteHint] = useState('');
  const pasteId = useRef(0);
  const label = lookup ? '任务编号' : '视频链接';
  const id = lookup ? 'task-id' : 'video-link';
  const invalid = !!fieldError;
  const writing = busy === 'submit';
  useEffect(() => {
    if (fieldError && field.current?.closest('[hidden]') === null)
      field.current.focus();
  }, [fieldError]);
  const buttonText = writing
    ? '正在提交…'
    : lookup
      ? busy === 'lookup'
        ? '查询中…'
        : '查询'
      : '开始下载';

  function applyPaste(text: string) {
    pasteId.current++;
    const link = lookup ? text.trim() : pastedLink(text);
    change(link || '');
    setPasteHint(
      link
        ? ''
        : lookup
          ? '请粘贴完整的任务编号。'
          : '未识别到唯一的公开链接，请只粘贴一条不含凭据的视频地址。',
    );
  }

  async function paste() {
    const id = ++pasteId.current;
    const previous = field.current?.value;
    try {
      const text = await navigator.clipboard.readText();
      if (
        id === pasteId.current &&
        field.current &&
        !field.current.readOnly &&
        !field.current.closest('[hidden]') &&
        field.current.value === previous
      ) {
        applyPaste(text);
      }
    } catch {
      if (id === pasteId.current)
        setPasteHint('未能读取剪贴板，请在输入框内手动粘贴。');
    }
    if (field.current?.closest('[hidden]') === null) field.current.focus();
  }

  return (
    <div className={cn('flex flex-col', minimal ? 'gap-5' : 'gap-4')}>
      <div
        className={cn(
          'flex items-center gap-2.5',
          minimal && 'flex-col justify-center gap-2 text-center',
        )}
      >
        <div className="flex items-center gap-2.5">
          <h1
            className={cn(
              'font-semibold tracking-[-0.03em]',
              minimal
                ? 'text-[30px] leading-tight max-sm:text-2xl'
                : 'text-2xl max-sm:text-xl',
            )}
          >
            {lookup ? '按编号查询' : '视频下载'}
          </h1>
          {!lookup && (
            <Badge
              variant="outline"
              className="rounded-full px-2.5 font-mono text-[11px]"
            >
              <FileVideo data-icon="inline-start" />
              MP4
            </Badge>
          )}
        </div>
        {minimal && (
          <p className="text-sm text-muted-foreground">
            {lookup
              ? '输入完整任务编号，查看进度或重新领取文件。'
              : '粘贴单条公开视频链接，极速解析并保存本地 MP4。'}
          </p>
        )}
      </div>

      <form
        method="post"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          pasteId.current++;
          setPasteHint('');
          void submit();
        }}
        aria-label={lookup ? '查询任务' : '新建下载'}
        aria-busy={writing || busy === 'lookup'}
      >
        <FieldGroup>
          <Field data-invalid={invalid}>
            <FieldLabel className="sr-only" htmlFor={id}>
              {label}
            </FieldLabel>
            <div className="flex items-center gap-2.5 max-sm:flex-col">
              <InputGroup
                className={cn(
                  'min-w-0 bg-card pl-2 pr-1.5 transition-[border-color,box-shadow] duration-150',
                  minimal
                    ? 'h-[52px] rounded-2xl border-input/75 shadow-[0_2px_14px_-4px_rgba(0,0,0,0.08)] dark:shadow-[0_4px_22px_-6px_rgba(0,0,0,0.65)] max-sm:h-12'
                    : 'h-12 rounded-xl bg-background',
                )}
              >
                <InputGroupInput
                  className="h-full text-[15px] not-focus:text-ellipsis max-sm:text-base"
                  id={id}
                  name={lookup ? 'job_id' : 'url'}
                  type={lookup ? 'text' : 'url'}
                  ref={field}
                  placeholder={lookup ? '输入完整任务编号' : '粘贴视频链接'}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="off"
                  inputMode={lookup ? 'text' : 'url'}
                  maxLength={lookup ? 100 : 4096}
                  value={input}
                  readOnly={writing}
                  aria-describedby={invalid ? id + '-error' : id + '-hint'}
                  aria-invalid={invalid}
                  onPaste={(event) => {
                    if (lookup || writing) return;
                    event.preventDefault();
                    applyPaste(event.clipboardData.getData('text/plain'));
                  }}
                  onChange={(e) => {
                    pasteId.current++;
                    setPasteHint('');
                    change(e.target.value);
                  }}
                />
                <InputGroupAddon>
                  {lookup ? <Hash /> : <Link2 />}
                </InputGroupAddon>
                <InputGroupAddon align="inline-end">
                  {input && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <InputGroupButton
                          size="icon-sm"
                          className="max-sm:size-11"
                          aria-label={'清空' + label}
                          disabled={writing}
                          onClick={() => {
                            change('');
                            pasteId.current++;
                            setPasteHint('');
                            field.current?.focus();
                          }}
                        >
                          <X />
                        </InputGroupButton>
                      </TooltipTrigger>
                      <TooltipContent>清空</TooltipContent>
                    </Tooltip>
                  )}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <InputGroupButton
                        size="sm"
                        className="max-sm:size-11"
                        disabled={writing}
                        aria-label={'粘贴' + label}
                        onClick={paste}
                      >
                        <ClipboardPaste data-icon="inline-start" />
                        <span className="max-sm:hidden">粘贴</span>
                      </InputGroupButton>
                    </TooltipTrigger>
                    <TooltipContent>从剪贴板粘贴</TooltipContent>
                  </Tooltip>
                </InputGroupAddon>
              </InputGroup>
              <Button
                size="action"
                type="submit"
                className={cn(
                  'min-w-32 transition-transform duration-150 ease-[var(--ease-out-expo)] active:scale-[0.97] max-sm:w-full',
                  minimal ? 'h-[52px] rounded-2xl max-sm:h-12' : 'rounded-xl',
                )}
                variant={
                  lookup && job?.status === 'completed'
                    ? 'secondary'
                    : 'default'
                }
                disabled={!input.trim() || !!busy || notice === 'unknown'}
              >
                {lookup ? (
                  <Search data-icon="inline-start" />
                ) : (
                  <Download data-icon="inline-start" />
                )}
                {buttonText}
              </Button>
            </div>
            <FieldDescription
              id={id + '-hint'}
              className={cn(minimal && 'text-center text-xs')}
            >
              {lookup
                ? '输入提交时获得的编号，查看进度或领取文件。'
                : '仅限有权保存的公开视频。保持本页打开，文件就绪后会尝试自动下载。'}
            </FieldDescription>
            {invalid && (
              <FieldError
                id={id + '-error'}
                className={cn(minimal && 'justify-center')}
                errors={[fieldError]}
              />
            )}
            {pasteHint && (
              <FieldDescription
                role="status"
                className={cn(minimal && 'text-center')}
              >
                {pasteHint}
              </FieldDescription>
            )}
          </Field>
        </FieldGroup>
      </form>
    </div>
  );
}
