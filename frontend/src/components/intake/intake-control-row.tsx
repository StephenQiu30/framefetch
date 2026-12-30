'use client';

import { cn } from 'cn';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useContext,
  useState,
} from 'react';

import { Button } from '@/components/ui/button';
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
      {file && expanded && !compact && !busy ? (
        <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">
          重新选择
        </span>
      ) : null}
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
  const inline = !useContext(CompactIntake) && props.size === 'xl';
  const [dragging, setDragging] = useState(false);
  const [multiple, setMultiple] = useState(false);
  return (
    <>
      <Button
        className={cn(
          'min-w-0 justify-start [&>span]:min-w-0 [&_svg]:text-muted-foreground',
          inline &&
            'h-11 w-full gap-3 rounded-lg px-2 text-sm font-normal text-foreground hover:bg-accent/60 data-[dragging=true]:bg-accent',
          className,
        )}
        data-dragging={dragging || undefined}
        disabled={disabled}
        onClick={(event) => {
          setMultiple(false);
          onClick?.(event);
        }}
        onDragLeave={() => setDragging(false)}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
          setDragging(!disabled);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (disabled) return;
          const files = event.dataTransfer.files;
          setMultiple(files.length > 1);
          if (files.length === 1) onFileSelect(files[0]);
        }}
        type="button"
        variant={inline ? 'ghost' : 'secondary'}
        {...props}
      />
      {multiple ? <FieldError>一次只能选择一个文件。</FieldError> : null}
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
      className={cn(
        !compact &&
          'h-11 px-4 has-data-[icon=inline-start]:pl-4 has-data-[icon=inline-end]:pr-4',
        className,
      )}
      size={compact ? 'xl' : 'lg'}
      type="submit"
      {...props}
    />
  );
}

export function IntakeControlRow({
  children,
  action,
  tools,
  description,
  className,
  ...props
}: ComponentProps<typeof Field> & {
  action: ReactNode;
  tools?: ReactNode;
  description?: ReactNode;
}) {
  const compact = useContext(CompactIntake);
  return (
    <FieldGroup className="gap-2">
      <Field
        className={cn(
          !compact &&
            'items-center gap-2 rounded-xl border border-input bg-surface-elevated p-2 shadow-xs transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25 data-[invalid=true]:border-destructive data-[invalid=true]:ring-destructive/20',
          className,
        )}
        data-editor={compact ? undefined : 'true'}
        orientation={compact ? 'responsive' : 'horizontal'}
        {...props}
      >
        {!compact ? tools : null}
        <div className="min-w-0 flex-1">{children}</div>
        {action}
      </Field>
      {description}
    </FieldGroup>
  );
}
