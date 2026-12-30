'use client';

import { TranslateIcon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { useLocale, useT } from '@/lib/i18n/i18n-provider';
import { type Locale, localeCookieName } from '@/lib/i18n/locale';

export function LocaleToggle() {
  const locale = useLocale();
  const t = useT();
  const next: Locale = locale === 'zh-CN' ? 'en-US' : 'zh-CN';

  const label =
    next === 'en-US'
      ? t('locale.switchToEnglish')
      : t('locale.switchToChinese');
  return (
    <Button
      onClick={() => {
        // Cookie Store is unavailable in some browsers this app still runs in.
        // biome-ignore lint/suspicious/noDocumentCookie: fallback for browsers without cookieStore
        document.cookie = `${localeCookieName}=${next}; Path=/; Max-Age=31536000; SameSite=Lax`;
        window.location.reload();
      }}
      size="icon-lg"
      title={label}
      aria-label={label}
      type="button"
      variant="ghost"
    >
      <TranslateIcon aria-hidden className="size-5" />
    </Button>
  );
}
