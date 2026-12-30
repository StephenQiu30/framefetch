'use client';
import {
  ClockCounterClockwise,
  Files,
  FilmSlate,
  Globe,
  Tray,
} from '@phosphor-icons/react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useT } from '@/lib/i18n/i18n-provider';
import styles from './workspace-frame.module.css';

export function WorkspaceFrame({
  children,
  guest = false,
}: {
  children: ReactNode;
  guest?: boolean;
}) {
  const t = useT();
  return (
    <div className={styles.frame}>
      <nav className={styles.rail} aria-label={t('chrome.workspace')}>
        <strong>
          <FilmSlate aria-hidden />
          {t('chrome.workspace')}
        </strong>
        {(
          [
            [guest ? '#preview' : '/', Tray, t('chrome.home')],
            ['/history', ClockCounterClockwise, t('chrome.history')],
            ['/documents', Files, t('chrome.documents')],
            ['/providers', Globe, t('chrome.providers')],
          ] as const
        ).map(([href, Icon, label], index) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            aria-current={index === 0 ? 'location' : undefined}
          >
            <Icon aria-hidden />
            {label}
          </Link>
        ))}
      </nav>
      <div className={styles.canvas}>{children}</div>
    </div>
  );
}
