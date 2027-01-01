import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { workspaceAccess } from '@/features/access/session';
import { historyConfigured } from '@/features/downloads/server';
import { Workbench } from '@/features/downloads/workbench';
import { importsConfigured } from '@/features/imports/server';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export const metadata: Metadata = {
  title: '工作台',
  robots: { index: false, follow: false },
};

async function ProtectedWorkspace() {
  const access = await workspaceAccess();
  if (access.mode === 'login') redirect('/login');
  if (access.mode === 'unavailable')
    return (
      <main
        id="content"
        tabIndex={-1}
        className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-5 px-6"
      >
        <ShieldAlert aria-hidden="true" />
        <h1 className="text-2xl font-semibold">暂时无法进入工作台</h1>
        <p className="text-muted-foreground">
          此工作台只允许从本机访问。请在部署设备上打开，或联系管理者配置访问口令。
        </p>
        <Button asChild>
          <Link href="/">返回首页</Link>
        </Button>
      </main>
    );
  return (
    <Workbench
      showHistory={historyConfigured()}
      expires={access.mode === 'owner' ? access.expires : null}
      allowImport={access.mode === 'owner' && importsConfigured()}
    />
  );
}

export default function WorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl px-5 py-32" role="status">
          <span className="sr-only">正在检查访问权限</span>
          <Skeleton className="h-9 w-32" />
          <Skeleton className="mt-6 h-12 w-full" />
        </div>
      }
    >
      <ProtectedWorkspace />
    </Suspense>
  );
}
