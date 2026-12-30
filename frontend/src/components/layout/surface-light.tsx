'use client';

import { type CSSProperties, useSyncExternalStore } from 'react';
import SpotlightCard from '@/components/react-bits/SpotlightCard';

const query =
  'screen and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (forced-colors: none)';

function subscribe(update: () => void) {
  const media = window.matchMedia?.(query);
  media?.addEventListener('change', update);
  return () => media?.removeEventListener('change', update);
}

export function SurfaceLight({
  wordmark = false,
  photo = false,
}: {
  wordmark?: boolean;
  photo?: boolean;
}) {
  const enabled = useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(query)?.matches ?? false,
    () => false,
  );
  if (!enabled) return null;
  return (
    <SpotlightCard
      className="pointer-events-none absolute! inset-0 rounded-[inherit]! bg-transparent! p-0! shadow-none!"
      style={{ '--spotlight-card-border': 'transparent' } as CSSProperties}
      spotlightColor={photo ? '#fff4dc' : 'var(--foreground)'}
      shape={wordmark || photo ? 'circle' : 'beam'}
      intensity={wordmark ? 0.48 : photo ? 0.15 : 0.065}
      spotlightSize={wordmark ? 215 : 340}
      smoothing={0.38}
      softness={0.92}
      borderGlow={0}
      proximity={48}
      flare={false}
    />
  );
}
