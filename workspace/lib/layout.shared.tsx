import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import Image from 'next/image';
import { appName, repository } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      url: '/docs',
      title: (
        <span className="inline-flex items-center gap-2 font-semibold">
          <Image src="/logo.svg" width={26} height={26} alt="" unoptimized />
          {appName}
        </span>
      ),
    },
    githubUrl: repository,
  };
}
