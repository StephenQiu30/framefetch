'use client';

import { useRef, useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';

export function CopyValue({ label, value }: { label: string; value: string }) {
  const { isCopied, copyToClipboard } = useCopyToClipboard();
  const content = useRef<HTMLSpanElement>(null);
  const [manual, setManual] = useState(false);
  async function copy() {
    const ok = await copyToClipboard(value);
    setManual(!ok);
    if (!ok && content.current) {
      const range = document.createRange();
      range.selectNodeContents(content.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
  }
  const tip = '复制' + label;
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center justify-between gap-2">
        <span
          ref={content}
          className="min-w-0 font-mono text-sm break-all text-balance select-all max-sm:text-xs"
        >
          {value}
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon-lg"
              variant="ghost"
              className="max-sm:size-11"
              aria-label={tip}
              onClick={copy}
            >
              {isCopied ? <Check /> : <Copy />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{isCopied ? '已复制' : tip}</TooltipContent>
        </Tooltip>
      </div>
      <span
        role="status"
        className={manual ? 'text-sm text-muted-foreground' : 'sr-only'}
      >
        {manual
          ? '无法访问剪贴板，请手动复制。'
          : isCopied
            ? label + '已复制'
            : ''}
      </span>
    </div>
  );
}
