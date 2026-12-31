'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CircleAlert,
  ClipboardPaste,
  Hash,
  Link2,
  Search,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { JobResult } from './job-result';
import { useDownload } from './use-download';

interface PanelProps {
  active: boolean;
  lookup: boolean;
  onExit: () => void;
}

export function DownloadPanel({ lookup, active, onExit }: PanelProps) {
  const { input, change, job, feedback, busy, submit, refresh } = useDownload(
    lookup,
    active,
    onExit,
  );
  const field = useRef<HTMLInputElement>(null);
  const [pasteHint, setPasteHint] = useState(false);
  const label = lookup ? '任务编号' : '视频链接';
  const id = lookup ? 'task-id' : 'video-link';
  const invalid = feedback?.kind === 'invalid';
  const writing = busy === 'submit';
  useEffect(() => {
    if (
      feedback?.kind === 'invalid' &&
      field.current?.closest('[hidden]') === null
    )
      field.current.focus();
  }, [feedback]);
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
    <div className="flex flex-col gap-12 max-sm:gap-9">
      <div className="flex flex-col gap-6">
        {active && !job && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[min(42svh,32vw)] bg-[url(/horizon.webp)] bg-cover bg-top opacity-[0.38] max-md:h-[min(34svh,55vw)]"
          />
        )}
        <div className="flex min-h-24 flex-col justify-end gap-2.5 pb-1">
          <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.03em] max-sm:text-[27px]">
            {lookup ? '查询任务' : '新建下载'}
          </h1>
          <p
            className="text-[15px] leading-relaxed text-muted-foreground max-sm:text-sm"
            id={id + '-hint'}
          >
            {lookup
              ? '输入提交时获得的任务编号，查看进度或领取文件。'
              : '仅支持有权保存的单条公开视频链接。'}
          </p>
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
                <InputGroup className="h-13 pl-2 pr-1">
                  <InputGroupInput
                    className="h-full not-focus:text-ellipsis"
                    id={id}
                    name={lookup ? 'job_id' : 'url'}
                    type={lookup ? 'text' : 'url'}
                    ref={field}
                    placeholder={lookup ? '输入任务编号' : '粘贴视频链接'}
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
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <InputGroupButton
                          size="icon-sm"
                          className="size-11"
                          disabled={writing}
                          aria-label={'粘贴' + label}
                          onClick={paste}
                        >
                          <ClipboardPaste />
                        </InputGroupButton>
                      </TooltipTrigger>
                      <TooltipContent>从剪贴板粘贴</TooltipContent>
                    </Tooltip>
                  </InputGroupAddon>
                </InputGroup>
                <Button
                  size="action"
                  type="submit"
                  className="h-13 min-w-32 max-sm:w-full"
                  variant={
                    job?.status === 'completed' ? 'secondary' : 'default'
                  }
                  disabled={
                    !input.trim() || !!busy || feedback?.kind === 'unknown'
                  }
                >
                  {buttonText}
                  {lookup ? (
                    <Search data-icon="inline-end" />
                  ) : (
                    <ArrowRight data-icon="inline-end" />
                  )}
                </Button>
              </div>
              {invalid && (
                <FieldError id={id + '-error'}>{feedback.text}</FieldError>
              )}
              {pasteHint && (
                <FieldDescription role="status">
                  未能读取剪贴板，请在输入框内手动粘贴。
                </FieldDescription>
              )}
            </Field>
          </FieldGroup>
        </form>
        {feedback && !invalid && (
          <Alert>
            <CircleAlert />
            <AlertTitle>
              {feedback.kind === 'unknown' ? '受理结果待确认' : '查询中断'}
            </AlertTitle>
            <AlertDescription>{feedback.text}</AlertDescription>
          </Alert>
        )}
      </div>
      {job && (
        <JobResult
          key={job.id}
          job={job}
          stale={feedback?.kind === 'offline'}
          reading={!!busy}
          onRefresh={refresh}
          onExit={onExit}
        />
      )}
    </div>
  );
}
