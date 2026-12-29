'use client';

import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useLocale } from '@/lib/i18n/i18n-provider';
import type { Locale } from '@/lib/i18n/locale';

export function AnalysisLanguageField({
  id,
  language,
  onChange,
  rewrite = false,
  disabled = false,
}: {
  id: string;
  language: Locale;
  onChange: (next: Locale) => void;
  rewrite?: boolean;
  disabled?: boolean;
}) {
  const en = useLocale() === 'en-US';
  return (
    <Field>
      <FieldLabel htmlFor={id}>
        {en ? 'Output language' : '输出语言'}
      </FieldLabel>
      <Select
        disabled={disabled}
        onValueChange={(value) => {
          if (value === 'zh-CN' || value === 'en-US') onChange(value);
        }}
        value={language}
      >
        <SelectTrigger className="w-full" id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="zh-CN">简体中文</SelectItem>
            <SelectItem value="en-US">English</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <FieldDescription>
        {rewrite
          ? '与原文语言相同表示润色，不同表示跨语言改写。'
          : en
            ? 'Write the report in the selected language.'
            : '使用所选语言撰写结果。'}
      </FieldDescription>
    </Field>
  );
}
