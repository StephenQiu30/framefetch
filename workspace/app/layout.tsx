import type { Metadata } from 'next';
import { RootProvider } from 'fumadocs-ui/provider/next';
import './global.css';
import { translations } from '@/lib/translations';
import { appName } from '@/lib/shared';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  title: { default: appName, template: `%s | ${appName}` },
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <RootProvider i18n={{ locale: 'zh-CN', translations }}>
          {children}
        </RootProvider>
      </body>
    </html>
  );
}
