import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';
import { appName, repository } from './shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <>
          <img src="/logo.svg" width={20} height={20} alt="" />
          {appName}
        </>
      ),
    },
    githubUrl: repository,
  };
}
