'use client';

import { useEffect, useRef, useState } from 'react';

export type UseCopyToClipboardOptions = {
  copiedDuration?: number;
};

export const useCopyToClipboard = ({
  copiedDuration = 3000,
}: UseCopyToClipboardOptions = {}) => {
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const scopeGenerationRef = useRef(0);

  useEffect(
    () => () => {
      scopeGenerationRef.current += 1;
      if (copiedTimerRef.current === undefined) return;

      clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = undefined;
      setIsCopied(false);
    },
    [],
  );

  const copyToClipboard = async (value: string) => {
    if (!value || typeof navigator === 'undefined' || !navigator.clipboard) {
      return false;
    }

    const scopeGeneration = scopeGenerationRef.current;
    try {
      await navigator.clipboard.writeText(value);
      if (scopeGeneration !== scopeGenerationRef.current) return false;

      if (copiedTimerRef.current !== undefined) {
        clearTimeout(copiedTimerRef.current);
      }
      setIsCopied(true);
      copiedTimerRef.current = setTimeout(() => {
        copiedTimerRef.current = undefined;
        setIsCopied(false);
      }, copiedDuration);
      return true;
    } catch {
      return false;
    }
  };

  return { isCopied, copyToClipboard };
};
