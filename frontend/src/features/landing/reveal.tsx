'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import GradualBlur from '@/components/react-bits/GradualBlur';

const FadeContent = dynamic(() =>
  import('@/components/react-bits/FadeContent').catch(() => ({
    default: ({ children }: { children?: ReactNode }) => <>{children}</>,
  })),
);

export function PreviewDepth({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate">
      <div
        aria-hidden="true"
        className="absolute -top-5 right-[5%] left-[5%] h-20 rounded-2xl border bg-muted"
      >
        <div className="absolute inset-x-[-2.5%] top-2 h-16 rounded-2xl border bg-card" />
        <GradualBlur
          position="top"
          target="parent"
          height="24px"
          strength={0.55}
          layers={3}
        />
      </div>
      <FadeContent
        className="relative"
        effect="fade"
        duration={420}
        initialOpacity={0.9}
        once
      >
        {children}
      </FadeContent>
    </div>
  );
}
