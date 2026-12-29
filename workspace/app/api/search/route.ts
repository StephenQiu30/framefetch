import { documentTitle, searchableSource } from '@/lib/source';
import { createFromSource } from 'fumadocs-core/search/server';

export const { GET } = createFromSource(searchableSource, {
  buildIndex(page) {
    const { description, structuredData } = page.data;
    const firstHeading = structuredData.headings[0];
    const sourceHeading =
      firstHeading?.content === page.data.title ? firstHeading : undefined;

    return {
      id: page.url,
      url: page.url,
      title: documentTitle(page),
      description,
      structuredData: sourceHeading
        ? {
            headings: structuredData.headings.slice(1),
            contents: structuredData.contents.map((entry) =>
              entry.heading === sourceHeading.id
                ? { ...entry, heading: undefined }
                : entry,
            ),
          }
        : structuredData,
    };
  },
});
