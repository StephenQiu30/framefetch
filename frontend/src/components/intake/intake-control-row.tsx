'use client';
import { cn } from 'cn';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useState,
} from 'react';
import { SurfaceLight } from '@/components/layout/surface-light';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, FieldError, FieldGroup } from '@/components/ui/field';

import { formatFileSize } from '@/lib/format';

export const CompactIntake = createContext(false);

export function IntakeFileLabel({
  file,
  children,
  busy,
  expanded,
}: {
  file: File | null;
  children: ReactNode;
  busy: boolean;
  expanded: boolean;
}) {
  const compact = useContext(CompactIntake);
  return (
    <>
      <span className="min-w-0 truncate" title={file?.name}>
        {file ? `${file.name} · ${formatFileSize(file.size)}` : children}
      </span>
      {file && expanded && !compact && !busy && (
        <span className="text-sm font-normal text-muted-foreground underline underline-offset-4">
          重新选择
        </span>
      )}
    </>
  );
}

export function IntakePickerButton({
  className,
  onFileSelect,
  disabled,
  onClick,
  ...props
}: ComponentProps<typeof Button> & { onFileSelect: (file: File) => void }) {
  const compact = useContext(CompactIntake);
  const expanded = !compact && props.size === 'xl';
  const [dragging, setDragging] = useState(false);
  const [multiple, setMultiple] = useState(false);
  return (
    <>
      <Button
        className={cn(
          'min-w-0 [&>span]:max-w-full [&_svg]:text-ring',
          expanded
            ? 'flex-col justify-center gap-3 aria-invalid:border-transparent aria-invalid:ring-0 dark:aria-invalid:border-transparent'
            : 'justify-start',
          className,
        )}
        type="button"
        variant="secondary"
        disabled={disabled}
        onClick={(event) => {
          setMultiple(false);
          onClick?.(event);
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
          setDragging(!disabled);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (disabled) return;
          const files = event.dataTransfer.files;
          setMultiple(files.length > 1);
          if (files.length === 1) onFileSelect(files[0]);
        }}
        {...props}
        data-dragging={dragging || undefined}
      />
      {multiple && <FieldError>一次只能选择一个文件。</FieldError>}
    </>
  );
}

export function IntakeSubmitButton({
  className,
  ...props
}: ComponentProps<typeof Button>) {
  const compact = useContext(CompactIntake);
  return (
    <Button
      size={compact ? 'xl' : 'lg'}
      type="submit"
      {...props}
      className={cn(
        !compact &&
          'h-11 px-4 has-data-[icon=inline-start]:pl-4 has-data-[icon=inline-end]:pr-4',
        className,
      )}
    />
  );
}

export function IntakeControlRow({
  children,
  action,
  tools,
  description,
  ...props
}: ComponentProps<typeof Field> & {
  action: ReactNode;
  tools?: ReactNode;
  description?: ReactNode;
}) {
  const compact = useContext(CompactIntake);
  return (
    <FieldGroup>
      {compact ? (
        <>
          <Field orientation="responsive" {...props}>
            <div className="min-w-0 flex-1">{children}</div>
            {action}
          </Field>
          {description}
        </>
      ) : (
        <Card className="relative isolate overflow-visible bg-secondary p-2 sm:p-4">
          <SurfaceLight />
          <Field
            className="relative"
            orientation="vertical"
            data-editor="true"
            {...props}
          >
            <div className="min-w-0 [&>button]:h-46">{children}</div>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-foreground">
              {description && (
                <div className="min-w-0 basis-full px-2 md:flex-1">
                  {description}
                </div>
              )}
              {tools}
              <div className="ml-auto">{action}</div>
            </div>
          </Field>
        </Card>
      )}
    </FieldGroup>
  );
}
