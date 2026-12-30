import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import AboutPage from '@/app/about/page';
import GuidePage from '@/app/guide/page';
import SelfHostingPage from '@/app/self-hosting/page';
import { PublicHome } from '@/components/intake/public-home';

describe('public page list semantics', () => {
  it.each([
    ['homepage', PublicHome],
    ['about', AboutPage],
    ['guide', GuidePage],
    ['self-hosting', SelfHostingPage],
  ])('gives every declared list on %s actual list items', (_name, Page) => {
    const document = new DOMParser().parseFromString(
      renderToStaticMarkup(<Page />),
      'text/html',
    );

    for (const list of document.querySelectorAll('[role="list"]')) {
      expect(list.children.length).toBeGreaterThan(0);
      for (const child of list.children) {
        expect(child.getAttribute('role')).toBe('listitem');
      }
    }
  });

  it('keeps guide FAQ metadata aligned with the displayed answers', () => {
    const document = new DOMParser().parseFromString(
      renderToStaticMarkup(<GuidePage />),
      'text/html',
    );
    const faq = JSON.parse(
      document.querySelector('#questions script[type="application/ld+json"]')
        ?.textContent ?? '',
    );
    expect(faq.mainEntity).toHaveLength(7);
    for (const item of faq.mainEntity) {
      const url = new URL(item['@id']);
      expect(url.pathname).toBe('/guide/');
      const visible = document.getElementById(url.hash.slice(1));
      expect(visible?.textContent).toContain(item.name);
      expect(visible?.textContent).toContain(item.acceptedAnswer.text);
    }
  });
  it('composes the guide directory with shadcn navigation and named regions', () => {
    const document = new DOMParser().parseFromString(
      renderToStaticMarkup(<GuidePage />),
      'text/html',
    );
    const navigation = document.querySelector('nav[aria-label="指南目录"]');
    expect(navigation).toHaveAttribute('data-slot', 'navigation-menu');
    expect(navigation).toHaveAttribute('data-orientation', 'vertical');
    const links =
      navigation?.querySelectorAll(
        '[data-slot="navigation-menu-list"] > [data-slot="navigation-menu-item"] > a[data-slot="navigation-menu-link"]',
      ) ?? [];
    expect(links).toHaveLength(5);
    for (const link of links) {
      const target = document.getElementById(
        link.getAttribute('href')?.slice(1) ?? '',
      );
      expect(target?.tagName).toBe('SECTION');
      expect(target?.hasAttribute('role')).toBe(false);
      expect(
        document.getElementById(target?.getAttribute('aria-labelledby') ?? ''),
      ).not.toBeNull();
    }
  });

  it.each([GuidePage, SelfHostingPage])(
    'uses shadcn navigation for further reading with real link destinations',
    (Page) => {
      const document = new DOMParser().parseFromString(
        renderToStaticMarkup(<Page />),
        'text/html',
      );
      const navigation = document.querySelector('nav[aria-label="延伸阅读"]');
      expect(navigation).toHaveAttribute('data-slot', 'navigation-menu');
      const links =
        navigation?.querySelectorAll('[data-slot="navigation-menu-link"]') ??
        [];
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(link.tagName).toBe('A');
        expect(link.getAttribute('href')).toBeTruthy();
      }
    },
  );

  it.each([
    ['部署目录', SelfHostingPage],
    ['关于帧取目录', AboutPage],
  ])('provides keyboard destinations for %s', (name, Page) => {
    render(<Page />);
    const links = screen
      .getByRole('navigation', { name })
      .querySelectorAll('a');
    expect(links).toHaveLength(4);
    for (const link of links) {
      const target = document.getElementById(link.hash.slice(1));
      expect(target?.tagName).toBe('SECTION');
      expect(target).toHaveAttribute('tabindex', '-1');
    }
  });

  it('copies exactly the displayed command and selects it if clipboard access fails', async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('denied'));
    vi.stubGlobal(
      'navigator',
      Object.create(navigator, { clipboard: { value: { writeText } } }),
    );
    try {
      render(<SelfHostingPage />);
      const command = screen.getByRole('textbox', {
        name: '检查服务健康状态命令',
      }) as HTMLTextAreaElement;
      const copy = screen.getByRole('button', {
        name: '复制检查服务健康状态命令',
      });
      fireEvent.click(copy);
      expect(writeText).toHaveBeenCalledWith(command.value);
      fireEvent.click(copy);
      await waitFor(() => expect(command).toHaveFocus());
      expect(command.selectionStart).toBe(0);
      expect(command.selectionEnd).toBe(command.value.length);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
