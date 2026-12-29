import { NextRequest, NextResponse } from 'next/server';
import { isMarkdownPreferred, rewritePath } from 'fumadocs-core/negotiation';
import { docsRoute } from '@/lib/shared';

const { rewrite: rewriteDocs } = rewritePath(
  `${docsRoute}{/*path}`,
  `/llms.mdx${docsRoute}{/*path}.md`,
);

export default function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // files like `/docs/page.md` are served by the rewrites of the Next.js config
  const result = !/\.(md|txt)$/.test(pathname) && rewriteDocs(pathname);
  if (!result) return NextResponse.next();

  const response = isMarkdownPreferred(request)
    ? NextResponse.rewrite(new URL(result, request.nextUrl))
    : NextResponse.next();
  // Next.js 16 sets its own Vary fields during rendering. Do not let a
  // shared cache reuse the HTML or Markdown for the other Accept value.
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
