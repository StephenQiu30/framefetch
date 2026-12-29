import { createGetUrl } from 'fumadocs-core/source';

export const appName = '帧取知识库';
export const docsRoute = '/docs';
export const docsImageRoute = '/og/docs';

export const gitConfig = {
  user: 'StephenQiu30',
  repo: 'framefetch',
  branch: 'main',
};

export const repository = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;
export const sourceRoot = `${repository}/blob/${gitConfig.branch}/`;

const getImageUrl = createGetUrl(docsImageRoute);

export function getPageImageUrl(page: { slugs: string[]; locale?: string }) {
  const segments = [...page.slugs, 'image.png'];

  return { segments, url: getImageUrl(segments, page.locale) };
}
