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
import { Card } from '@/components/ui/card';
import { Field, FieldError, FieldGroup } from '@/components/ui/field';

export const CompactIntake = createContext(false);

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
        <Card className="overflow-visible bg-secondary p-2 outline-ring has-[textarea:focus-visible]:outline-2 sm:p-3">
          <Field orientation="vertical" data-editor="true" {...props}>
            <div className="min-w-0 [&>button]:h-46 [&>textarea]:h-46">
              {children}
            </div>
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
