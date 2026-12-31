'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import type ThreadsEffect from '@/components/react-bits/Threads';

const LightRays = dynamic(
  () =>
    import('@/components/react-bits/LightRays').catch(() => ({
      default: () => null,
    })),
  { ssr: false },
);

type Art = { Threads: typeof ThreadsEffect; edgeLight: boolean };

// The still is rendered first, including for devices without WebGL.
export function SignalArt() {
  const container = useRef<HTMLDivElement>(null);
  const [art, setArt] = useState<Art>();
  const [paused, setPaused] = useState(false);
  const playing = !!art && !paused;
  const { resolvedTheme } = useTheme();
  const light = resolvedTheme === 'light';

  // Let the signal settle instead of looping alongside the reading area.
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setPaused(true), 4500);
    return () => window.clearTimeout(timer);
  }, [playing]);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const element = container.current;
    if (!element) return;
    let supported: boolean | undefined;
    let active = true;
    function enabled() {
      return active && !motion.matches && !!element?.offsetWidth;
    }
    async function update() {
      if (!enabled()) {
        setArt(undefined);
        return;
      }
      try {
        if (supported === undefined) {
          const gl = document.createElement('canvas').getContext('webgl2');
          supported = !!gl;
          gl?.getExtension('WEBGL_lose_context')?.loseContext();
        }
        if (!supported) return;
        const { default: Threads } =
          await import('@/components/react-bits/Threads');
        if (enabled() && element) {
          // Only an illustration touching the viewport can carry edge lighting.
          const edgeLight =
            window.matchMedia('(min-width: 768px)').matches &&
            element.getBoundingClientRect().right >=
              document.documentElement.clientWidth;
          setArt((previous) =>
            previous?.edgeLight === edgeLight
              ? previous
              : { Threads, edgeLight },
          );
        }
      } catch {
        // Loading the artwork can fail independently of the page.
      }
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    observer.observe(document.documentElement);
    motion.addEventListener('change', update);
    return () => {
      active = false;
      observer.disconnect();
      motion.removeEventListener('change', update);
    };
  }, []);

  return (
    <div
      ref={container}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 select-none"
    >
      {art?.edgeLight && resolvedTheme === 'dark' && (
        <div className="absolute inset-0">
          <LightRays
            raysOrigin="top-right"
            raysColor="#85bdff"
            raysSpeed={0}
            opacity={0.28}
            maxDevicePixelRatio={1}
            followMouse={false}
            cursorShadow={false}
            pulsating={false}
            clickPulse={false}
            intro={false}
          />
        </div>
      )}
      <div className="absolute inset-0">
        {art ? (
          <art.Threads
            color="#005BE2"
            accentColor={light ? '#438ff4' : '#80CCFF'}
            amplitude={1.35}
            lineCount={72}
            thickness={0.85}
            angle={15}
            fade={0.7}
            brightness={1.45}
            speed={0.17}
            paused={paused}
          />
        ) : (
          <Image src="/signal.webp" alt="" unoptimized fill />
        )}
      </div>
    </div>
  );
}
