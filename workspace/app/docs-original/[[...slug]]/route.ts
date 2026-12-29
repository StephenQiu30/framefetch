import { source } from '@/lib/source';

export const dynamicParams = false;
export const dynamic = 'force-static';

export async function GET(
  _request: Request,
  { params }: RouteContext<'/docs-original/[[...slug]]'>,
) {
  const { slug } = await params;
  const page = source.getPage(slug);
  if (!page) return new Response(null, { status: 404 });

  // Fumadocs reads the source file during prerendering for standalone deploys.
  return new Response(await page.data.getText('raw'), {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
}

export function generateStaticParams() {
  // App Route prerender keys use decoded segments, as in the LLM routes.
  return source.generateParams().map(({ slug }) => ({
    slug: slug.map(decodeURI),
  }));
}
