import { fromMarkdown } from 'mdast-util-from-markdown';

export function resolveMarkdownLinks(
  markdown: string,
  resolve: (href: string) => string,
) {
  const parts: string[] = [];
  let offset = 0;
  // Keep the exact surrounding Markdown, including tables, link titles and code samples.
  fromMarkdown(markdown, {
    mdastExtensions: [
      {
        afterExit(token) {
          if (
            token.type !== 'resourceDestinationString' &&
            token.type !== 'definitionDestinationString'
          )
            return;
          const node = this.stack.at(-1);
          if (!node || !('url' in node)) return;
          const href = resolve(node.url);
          if (href === node.url) return;
          parts.push(markdown.slice(offset, token.start.offset), href);
          offset = token.end.offset;
        },
      },
    ],
  });
  parts.push(markdown.slice(offset));
  return parts.join('');
}
