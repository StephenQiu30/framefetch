import type { Metadata } from 'next';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { Brand } from '@/components/brand';
import { DisplayMenu } from '@/components/display-menu';
import { Separator } from '@/components/ui/separator';
import { SignInForm } from '@/features/access/sign-in-form';
import { workspaceAccess } from '@/features/access/session';
import { Viewfinder } from '@/features/landing/viewfinder';

export const metadata: Metadata = {
  title: '登录',
  robots: { index: false, follow: false },
};

async function SignIn() {
  const access = await workspaceAccess();
  if (access.mode !== 'login') redirect('/workspace');
  return <SignInForm />;
}

export default function LoginPage() {
  return (
    <>
      <header className="mx-auto flex h-[72px] max-w-[1328px] items-center justify-between px-10 max-sm:px-5">
        <Brand />
        <DisplayMenu />
      </header>
      <Separator />
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto grid min-h-[calc(100svh-74px)] max-w-[1328px] items-center gap-10 px-10 py-14 max-sm:px-5 md:grid-cols-[1.25fr_1fr]"
      >
        <div className="relative aspect-[1.9] max-md:hidden">
          <Viewfinder />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-col gap-8">
          <div className="flex flex-col gap-3">
            <h1 className="text-[32px] font-semibold tracking-tight">
              登录工作台
            </h1>
            <p className="text-[15px] text-muted-foreground">
              输入此 Framefetch 实例的访问口令。
            </p>
          </div>
          <Suspense fallback={<p role="status">正在检查登录状态…</p>}>
            <SignIn />
          </Suspense>
        </div>
      </main>
    </>
  );
}
