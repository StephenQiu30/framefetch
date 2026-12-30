'use client';

import { CopyIcon } from '@phosphor-icons/react';
import { useRef } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';

export function CommandField({
  id,
  code,
  title,
}: {
  id: string;
  code: string;
  title: string;
}) {
  const command = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('命令已复制');
    } catch {
      command.current?.focus();
      command.current?.select();
      toast.error('无法访问剪贴板，请手动复制已选中的命令。');
    }
  }
  return (
    <Field className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>{title}命令</FieldLabel>
        <Button aria-label={`复制${title}命令`} variant="ghost" onClick={copy}>
          <CopyIcon aria-hidden data-icon="inline-start" />
          复制
        </Button>
      </div>
      <Textarea
        className="font-mono text-xs leading-relaxed"
        id={id}
        readOnly
        ref={command}
        rows={code.split('\n').length + 1}
        value={code}
        wrap="off"
      />
    </Field>
  );
}
