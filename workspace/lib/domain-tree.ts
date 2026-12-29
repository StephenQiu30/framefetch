import type { Root, Item } from 'fumadocs-core/page-tree';
import type { source } from './source';
import { appName } from './shared';

const groups = [
  ['requirement', '需求分析'],
  ['design', '技术设计'],
  ['prd', '产品验收（PRD）'],
  ['plan', '实施计划'],
] as const;

export function readDomains(markdown: string) {
  return Array.from(
    markdown.matchAll(/^## (\d{2}) · (.+)$/gm),
    ([, id, name]) => ({ id, name }),
  );
}

export function domainTree(
  docs: typeof source,
  title: (page: ReturnType<typeof source.getPages>[number]) => string,
): Root {
  const pages = docs.getPages().filter((p) => !p.data.archived);
  const catalog = pages.find((p) => p.data.domains.length);
  if (!catalog) throw new Error('缺少领域索引');
  const remaining = new Map(pages.map((p) => [p.path, p]));
  function take(path: string): Item[] {
    const p = remaining.get(path);
    if (!p) return [];
    remaining.delete(path);
    return [{ type: 'page', $ref: path, name: title(p), url: p.url }];
  }
  const children: Root['children'] = [
    'content/index.mdx',
    'ARCHITECTURE.md',
    'PROJECT.md',
  ].flatMap(take);
  for (const { id, name } of catalog.data.domains) {
    const paths = [...remaining.keys()]
      .filter((p) => p.startsWith('content/' + id + '-'))
      .sort();
    const childrenByType: Root['children'] = [];
    for (const [dir, label] of groups) {
      const entries = paths
        .filter((path) => path.split('/')[2] === dir)
        .flatMap(take);
      if (entries.length)
        childrenByType.push({
          type: 'folder',
          $id: id + '-' + dir,
          name: label,
          children: entries,
        });
    }
    childrenByType.push(
      ...paths.filter((path) => path.split('/').length === 3).flatMap(take),
    );
    if (childrenByType.length)
      children.push({
        type: 'folder',
        $id: id,
        name,
        children: childrenByType,
      });
  }
  if (remaining.size)
    throw new Error('未归类的文档: ' + [...remaining.keys()].join(', '));
  return { name: appName, children };
}
