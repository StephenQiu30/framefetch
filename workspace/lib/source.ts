import { llms, loader } from 'fumadocs-core/source';
import { lucideIconsPlugin } from 'fumadocs-core/source/lucide-icons';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { defineDocs } from 'fumadocs-mdx/macro';
import { resolveMarkdownLinks } from './markdown-links';
import { domainTree, readDomains } from './domain-tree';
import { docsRoute, sourceRoot } from './shared';

const docs = defineDocs({
  dir: '.',
  docs: {
    files: [
      'ARCHITECTURE.md',
      'PROJECT.md',
      'content/**/*.md',
      'content/index.mdx',
    ],
    schema: ({ source, path }) =>
      pageSchema.extend({
        title: pageSchema.shape.title.default(
          source.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? path,
        ),
        domains: pageSchema.shape.title
          .optional()
          .transform(() =>
            path.endsWith('index.mdx') ? readDomains(source) : [],
          ),
        archived: pageSchema.shape.full.default(false),
      }),
    postprocess: { includeProcessedMarkdown: true },
  },
  meta: {
    files: ['meta.json', 'content/**/meta.json'],
    schema: metaSchema,
  },
});

export const source = loader({
  baseUrl: docsRoute,
  source: docs.toFumadocsSource(),
  slugs(file, next) {
    if (file.path === 'ARCHITECTURE.md') return ['architecture'];
    if (file.path === 'PROJECT.md') return ['project'];
    return next().slice(1);
  },
  plugins: [lucideIconsPlugin()],
});

type Page = ReturnType<typeof source.getPages>[number];

export function documentTitle(page: Page) {
  return page.data.title.replace(/^\d{2}-/, '');
}

export function pageSourceUrl(page: Page) {
  return `${sourceRoot}workspace/${encodeURI(page.path)}`;
}

export function resolvePageLink(page: Page, href: string) {
  if (!href || /^(?:[a-z][a-z\d+.-]*:|[/#?])/i.test(href)) return href;
  const relative = href.startsWith('.') ? href : './' + href;
  const resolved = source.resolveHref(relative, page);
  if (resolved !== relative) return resolved;
  return new URL(href, pageSourceUrl(page)).href;
}

export const searchableSource: typeof source = {
  ...source,
  getPageTree: () => domainTree(source, documentTitle),
  getPages(language?: string) {
    return source.getPages(language).filter((page) => !page.data.archived);
  },
};

export const docsLlms = llms(searchableSource, {
  filter: (page) => !page.data.archived,
  renderName: (node) => (typeof node.name === 'string' ? node.name : ''),
  renderPage: async (page) => {
    const body = await page.data.getText('processed');
    const content = resolveMarkdownLinks(
      body.replace(/^# [^\n]*\n+/, ''),
      (href) => resolvePageLink(page, href),
    );
    return `# ${documentTitle(page)} (${page.url})\n\n${content}`;
  },
});
