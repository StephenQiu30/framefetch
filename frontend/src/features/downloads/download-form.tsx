'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Download, Hash, Link2, Search, X } from 'lucide-react';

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

import { pastedLink } from './contract';
import type { useDownload } from './use-download';

interface FormProps {
  lookup: boolean;

  download: ReturnType<typeof useDownload>;
}

export function DownloadForm({ lookup, download }: FormProps) {
  const { input, change, job, fieldError, notice, busy, submit } = download;
  const field = useRef<HTMLInputElement>(null);
  const attached = useRef(false);
  const attachField = useCallback(
    (node: HTMLInputElement | null) => {
      field.current = node;
      if (!node || attached.current) return;
      attached.current = true;
      // Keep edits made to the server-rendered field before React takes over.
      if (node.value && node.value !== node.defaultValue) change(node.value);
    },
    [change],
  );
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
    <div className="mx-auto flex w-full max-w-[800px] flex-col gap-6">
      <h1 className="text-center text-[34px] leading-tight font-semibold tracking-tight max-sm:text-2xl">
        {lookup ? '按编号查询' : '下载视频'}
      </h1>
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
            <div className="flex items-center gap-1 rounded-[24px] bg-muted p-2 focus-within:ring-2 focus-within:ring-ring/40 max-sm:rounded-2xl">
              <InputGroup className="h-12 min-w-0 rounded-2xl border-0 bg-transparent pr-1 pl-1 shadow-none focus-within:ring-0 has-[[data-slot=input-group-control]:focus-visible]:ring-0 dark:bg-transparent max-sm:h-11 max-sm:px-0">
                <InputGroupInput
                  className="h-full text-[15px] not-focus:text-ellipsis max-sm:text-base"
                  id={id}
                  name={lookup ? 'job_id' : 'url'}
                  type={lookup ? 'text' : 'url'}
                  ref={attachField}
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
                  {input ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <InputGroupButton
                          size="icon-sm"
                          className="max-sm:size-11 max-sm:min-h-11 max-sm:min-w-11"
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
                  ) : (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <InputGroupButton
                          size="sm"
                          className="max-sm:size-11 max-sm:min-h-11 max-sm:min-w-11"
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
                  )}
                </InputGroupAddon>
              </InputGroup>
              <Button
                size="action"
                type="submit"
                className="h-12 min-w-32 rounded-2xl transition-transform duration-150 active:scale-[0.97] max-sm:h-11 max-sm:min-w-0 max-sm:rounded-xl max-sm:px-3 max-sm:text-sm max-sm:[&_svg]:hidden"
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
            <FieldDescription id={id + '-hint'} className="text-center text-xs">
              {lookup
                ? '输入提交时获得的编号，查看进度或领取文件。'
                : '请仅下载有权保存的公开视频。'}
            </FieldDescription>
            {invalid && (
              <FieldError
                id={id + '-error'}
                className="justify-center"
                errors={[fieldError]}
              />
            )}
            {pasteHint && (
              <FieldDescription role="status" className="text-center">
                {pasteHint}
              </FieldDescription>
            )}
          </Field>
        </FieldGroup>
      </form>
    </div>
  );
}
