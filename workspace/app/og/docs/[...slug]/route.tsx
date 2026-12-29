import { documentTitle, source } from '@/lib/source';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { notFound } from 'next/navigation';
import { generateOGImage } from 'fumadocs-ui/og';
import { appName, getPageImageUrl } from '@/lib/shared';

export const revalidate = false;
export const dynamicParams = false;

// Bundle the same CJK glyphs for every preview, including offline builds.
const font = readFile(
  join(
    process.cwd(),
    'node_modules/@embedpdf/fonts-sc/fonts/NotoSansHans-Medium.otf',
  ),
);

export async function GET(
  _req: Request,
  { params }: RouteContext<'/og/docs/[...slug]'>,
) {
  const { slug } = await params;
  const page = source.getPage(slug.slice(0, -1));
  if (!page) notFound();

  return generateOGImage({
    title: documentTitle(page),
    description: page.data.description,
    site: appName,
    primaryColor: '#525252',
    primaryTextColor: '#f5f5f5',
    fonts: [{ name: 'Noto Sans SC', data: await font, weight: 500 }],
  });
}

export function generateStaticParams() {
  return source.getPages().map((page) => ({
    slug: getPageImageUrl(page).segments.map(decodeURI),
  }));
}
