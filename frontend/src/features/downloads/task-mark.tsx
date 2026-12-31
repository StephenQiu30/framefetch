'use client';

import dynamic from 'next/dynamic';
import type { StatusMarkStatus } from '@/components/react-bits/StatusMark';

const StatusMark = dynamic(
  () =>
    import('@/components/react-bits/StatusMark').catch(() => ({
      default: () => null,
    })),
  { ssr: false },
);

export function TaskMark({ status }: { status: StatusMarkStatus }) {
  return (
    <span className="flex size-5 shrink-0 items-center" aria-hidden="true">
      <StatusMark
        status={status}
        label={null}
        strike={false}
        size={20}
        color={
          status === 'pending' ? 'var(--muted-foreground)' : 'var(--signal)'
        }
        doneColor="var(--success)"
        errorColor="var(--destructive)"
      />
    </span>
  );
}
