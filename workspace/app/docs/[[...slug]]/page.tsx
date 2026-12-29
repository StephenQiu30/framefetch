import {
  documentTitle,
  pageSourceUrl,
  resolvePageLink,
  source,
} from '@/lib/source';
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  MarkdownCopyButton,
  ViewOptionsPopover,
} from 'fumadocs-ui/layouts/spacious/page';
import { notFound } from 'next/navigation';
import ArticleLink from 'fumadocs-core/link';
import { getMDXComponents } from '@/components/mdx';
import type { Metadata } from 'next';
import { getPageImageUrl } from '@/lib/shared';

export const dynamicParams = false;

export default async function Page(props: PageProps<'/docs/[[...slug]]'>) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const MDX = page.data.body;
  const markdownUrl = `${page.url}.md`;
  const githubUrl = pageSourceUrl(page);

  return (
    <DocsPage
      toc={page.data.toc.filter((item) => item.depth > 1)}
      full={page.data.full}
    >
      <DocsTitle>{documentTitle(page)}</DocsTitle>
      <DocsDescription className="mb-0">
        {page.data.description}
      </DocsDescription>
      <div className="docs-actions flex flex-row gap-2 items-center border-b pb-6">
        <MarkdownCopyButton markdownUrl={markdownUrl} />
        <ViewOptionsPopover
          markdownUrl={markdownUrl}
          githubUrl={githubUrl}
          pageUrl={githubUrl}
        />
      </div>
      <DocsBody>
        <MDX
          components={getMDXComponents({
            h1: ({ id }) => (id ? <span id={id} /> : null),
            a: ({ href, ...props }) => (
              <ArticleLink
                {...props}
                href={href && resolvePageLink(page, href)}
              />
            ),
          })}
        />
      </DocsBody>
    </DocsPage>
  );
}

export async function generateStaticParams() {
  return source
    .generateParams()
    .map(({ slug }) => ({ slug: slug.map(decodeURI) }));
}

export async function generateMetadata(
  props: PageProps<'/docs/[[...slug]]'>,
): Promise<Metadata> {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  return {
    title: documentTitle(page),
    description: page.data.description,
    openGraph: {
      images: getPageImageUrl(page).url,
    },
  };
}
