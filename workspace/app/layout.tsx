import type { Metadata } from 'next';
import { RootProvider } from 'fumadocs-ui/provider/next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { appName } from '@/lib/shared';
import { translations } from '@/lib/translations';
import './global.css';

export const metadata: Metadata = {
  metadataBase: new URL('http://127.0.0.1:8130'),
  title: { default: appName, template: `%s · ${appName}` },
  robots: { index: false, follow: false },
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="zh-CN"
      className={`${GeistSans.variable} ${GeistMono.variable}`}
      suppressHydrationWarning
    >
      <body className="flex min-h-screen flex-col">
        <RootProvider i18n={{ translations }}>{children}</RootProvider>
      </body>
    </html>
  );
}
