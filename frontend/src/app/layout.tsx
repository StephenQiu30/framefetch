import type { Metadata } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { ThemeProvider } from 'next-themes';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import './globals.css';

export const metadata: Metadata = {
  title: { default: '帧取 · Framefetch', template: '%s · 帧取 Framefetch' },
  description: '保存你有权下载的公开单条视频，凭任务编号找回并领取 MP4 文件。',
  icons: { icon: '/logo.svg' },
  referrer: 'no-referrer',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="zh-CN"
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable} antialiased`}
    >
      <body>
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          disableTransitionOnChange
        >
          <Button
            asChild
            className="fixed top-3 left-4 z-50 h-11 -translate-y-20 transition-none focus:translate-y-0"
          >
            <a href="#content">跳到主要内容</a>
          </Button>
          <TooltipProvider delayDuration={400}>{children}</TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
