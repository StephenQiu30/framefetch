'use client';
import { cn } from 'cn';
import { type ComponentProps, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup } from '@/components/ui/field';

export function IntakePickerButton({
  className,
  onFileSelect,
  disabled,
  onClick,
  ...props
}: ComponentProps<typeof Button> & { onFileSelect: (file: File) => void }) {
  const [dragging, setDragging] = useState(false);
  const [multiple, setMultiple] = useState(false);
  return (
    <>
      <Button
        className={cn('min-w-0 justify-start', className)}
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
  return <Button className={className} size="xl" type="submit" {...props} />;
}

export function IntakeControlRow(props: ComponentProps<typeof Field>) {
  return (
    <FieldGroup>
      <Field orientation="responsive" {...props} />
    </FieldGroup>
  );
}
