import { lucideIconsPlugin } from 'fumadocs-core/source/plugins/lucide-icons';
import { llms, loader } from 'fumadocs-core/source';
import { docsRoute } from './shared';
import { defineDocs } from 'fumadocs-mdx/macro';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';

const docs = defineDocs({
  dir: 'content/docs',
  docs: {
    schema: pageSchema,
    postprocess: { includeProcessedMarkdown: true },
  },
  meta: {
    schema: metaSchema,
  },
});

// See https://fumadocs.dev/docs/headless/source-api for more info
export const source = loader(docs.toFumadocsSource(), {
  baseUrl: docsRoute,
  plugins: [lucideIconsPlugin()],
});

export const docsLlms = llms(source, {
  async renderPage(page) {
    const text = await page.data.getText('processed');
    const body = text.replace(
      /\]\((\.{1,2}\/[^)]+)\)/g,
      (_, href) => `](${source.resolveHref(href, page)})`,
    );
    return `# ${page.data.title} (${page.url})\n\n${body}`;
  },
});
