'use client';

import { FileText, UploadSimple, X } from '@phosphor-icons/react';
import { type FormEvent, useId, useRef } from 'react';
import {
  IntakeControlRow,
  IntakeFileLabel,
  IntakePickerButton,
  IntakeSubmitButton,
} from '@/components/intake/intake-control-row';
import { FeedbackNotice } from '@/components/layout/feedback-notice';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field';
import { Form } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ItemDescription } from '@/components/ui/item';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { documentAccept } from '@/lib/upload/document-import';
import type { ImportPhase } from '@/lib/upload/import-lifecycle';

const phaseLabels: Record<ImportPhase, string> = {
  idle: '准备上传',
  hashing: '正在检查文件',
  creating: '正在创建剧本文档',
  uploading: '正在上传文件',
  completing: '正在检查剧本格式',
  cancelling: '正在取消上传',
};

type ScreenplayUploadFormProps = {
  busy: boolean;
  canCancel: boolean;
  error: string | null;
  file: File | null;
  fileInvalid: boolean;
  layout?: 'dialog' | 'workspace';
  onCancel: () => void;
  onFileSelect: (file: File | null) => void;
  onStart: () => void;
  phase: ImportPhase;
  progress: number;
};

export function ScreenplayUploadForm({
  busy,
  canCancel,
  error,
  file,
  fileInvalid,
  layout = 'dialog',
  onCancel,
  onFileSelect,
  onStart,
  phase,
  progress,
}: ScreenplayUploadFormProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const descriptionId = useId();
  const workspace = layout === 'workspace';
  const canStart = !busy && !!file && !fileInvalid;
  const describedBy =
    error && fileInvalid
      ? `${descriptionId} screenplay-upload-error`
      : descriptionId;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canStart) onStart();
  };

  const formats = 'PDF · DOCX · TXT · Markdown · Fountain · SRT · WebVTT';
  const filePicker = (
    <IntakePickerButton
      title={workspace ? formats : undefined}
      onFileSelect={onFileSelect}
      aria-describedby={describedBy}
      aria-invalid={fileInvalid || undefined}
      className="w-full"
      disabled={busy}
      onClick={() => inputRef.current?.click()}
      size={workspace ? 'xl' : undefined}
    >
      <FileText
        aria-hidden
        className="group-data-[editor=true]/field:size-5"
        data-icon="inline-start"
      />
      <IntakeFileLabel file={file} busy={busy} expanded={workspace}>
        {workspace ? '选择文档' : '选择剧本文档'}
      </IntakeFileLabel>
    </IntakePickerButton>
  );
  const fileInput = (
    <Input
      accept={documentAccept}
      aria-describedby={describedBy}
      aria-invalid={fileInvalid || undefined}
      aria-label="选择剧本文档文件"
      className="hidden"
      disabled={busy}
      onChange={(event) => onFileSelect(event.target.files?.[0] ?? null)}
      onClick={(event) => {
        event.currentTarget.value = '';
      }}
      ref={inputRef}
      tabIndex={-1}
      type="file"
    />
  );
  const fileDescription = (
    <ItemDescription
      className={workspace ? 'sr-only' : 'mt-2'}
      id={descriptionId}
    >
      {workspace
        ? formats
        : '支持 PDF、DOCX、TXT、Markdown、Fountain、SRT 和 WebVTT。选择文件后，点击“上传剧本”开始导入。'}
    </ItemDescription>
  );
  const errorNotice =
    fileInvalid && error ? (
      <FieldError id="screenplay-upload-error">{error}</FieldError>
    ) : error ? (
      <FeedbackNotice
        presentation="toast"
        className="mt-3"
        descriptionId="screenplay-upload-error"
        title="无法上传剧本"
        description={error}
        tone="error"
      />
    ) : null;
  const progressNotice = busy ? (
    <div className="mt-4">
      <div className="mb-3 flex items-center justify-between gap-4">
        <ItemDescription
          aria-live="polite"
          className="line-clamp-none"
          role="status"
        >
          {phaseLabels[phase]}
        </ItemDescription>
        <div className="flex items-center gap-3">
          <span aria-hidden className="tabular-nums">
            {progress}%
          </span>
          {canCancel ? (
            <Button
              onClick={onCancel}
              size="default"
              type="button"
              variant="ghost"
            >
              <X aria-hidden data-icon="inline-start" />
              取消上传
            </Button>
          ) : null}
        </div>
      </div>
      <Progress aria-label={phaseLabels[phase]} value={progress} />
    </div>
  ) : null;

  if (workspace) {
    return (
      <Form className="flex flex-col gap-4" onSubmit={submit}>
        <IntakeControlRow
          data-invalid={fileInvalid || undefined}
          description={fileDescription}
          action={
            <IntakeSubmitButton disabled={!canStart}>
              {busy ? (
                <Spinner aria-hidden data-icon="inline-start" />
              ) : (
                <UploadSimple aria-hidden data-icon="inline-start" />
              )}
              {busy ? '处理中…' : '导入剧本'}
            </IntakeSubmitButton>
          }
        >
          {filePicker}
        </IntakeControlRow>
        {fileInput}
        {errorNotice}
        {progressNotice}
      </Form>
    );
  }

  return (
    <Form className="mt-2" onSubmit={submit}>
      {filePicker}
      {fileInput}
      {fileDescription}
      {errorNotice}
      {progressNotice}
      <Button className="mt-5 w-full" disabled={!canStart} type="submit">
        {busy ? (
          <Spinner aria-hidden data-icon="inline-start" />
        ) : (
          <UploadSimple aria-hidden data-icon="inline-start" />
        )}
        {busy ? '处理中…' : '上传剧本'}
      </Button>
    </Form>
  );
}
