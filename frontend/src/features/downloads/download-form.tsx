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
import type { useDownload } from './use-download';

interface FormProps {
  lookup: boolean;
  download: ReturnType<typeof useDownload>;
}

export function DownloadForm({ lookup, download }: FormProps) {
  const { input, change, job, fieldError, notice, busy, submit } = download;
  const field = useRef<HTMLInputElement>(null);
  const [pasteHint, setPasteHint] = useState(false);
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

  async function paste() {
    const previous = field.current?.value;
    try {
      const text = await navigator.clipboard.readText();
      if (
        field.current &&
        !field.current.readOnly &&
        !field.current.closest('[hidden]') &&
        field.current.value === previous
      ) {
        setPasteHint(!text.trim());
        if (text.trim()) change(text.trim());
      }
    } catch {
      setPasteHint(true);
    }
    if (field.current?.closest('[hidden]') === null) field.current.focus();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight max-sm:text-xl">
          {lookup ? '按编号查询' : '视频下载'}
        </h1>
        {!lookup && (
          <Badge variant="outline">
            <FileVideo data-icon="inline-start" />
            MP4
          </Badge>
        )}
      </div>
      <form
        method="post"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setPasteHint(false);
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
            <div className="flex items-center gap-3 max-sm:flex-col">
              <InputGroup className="h-12 min-w-0 bg-background pl-1.5 pr-1">
                <InputGroupInput
                  className="h-full not-focus:text-ellipsis"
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
                  onChange={(e) => {
                    setPasteHint(false);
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
                            setPasteHint(false);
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
                className="min-w-32 max-sm:w-full"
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
            <FieldDescription id={id + '-hint'}>
              {lookup
                ? '输入提交时获得的编号，查看进度或领取文件。'
                : '仅支持你有权保存的单条公开视频。'}
            </FieldDescription>
            {invalid && <FieldError id={id + '-error'} errors={[fieldError]} />}
            {pasteHint && (
              <FieldDescription role="status">
                未能读取剪贴板，请在输入框内手动粘贴。
              </FieldDescription>
            )}
          </Field>
        </FieldGroup>
      </form>
    </div>
  );
}
