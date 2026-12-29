import { searchableSource } from '@/lib/source';
import { DocsLayout } from 'fumadocs-ui/layouts/spacious';
import { baseOptions } from '@/lib/layout.shared';

export default function Layout({ children }: LayoutProps<'/docs'>) {
  return (
    <DocsLayout tree={searchableSource.getPageTree()} {...baseOptions()}>
      {children}
    </DocsLayout>
  );
}
