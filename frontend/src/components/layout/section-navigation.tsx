'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from '@/components/ui/navigation-menu';

export function useActiveSection(ids: readonly string[], enabled: boolean) {
  const [section, setSection] = useState('');
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === 'undefined') return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        setSection(ids.find((id) => visible.has(id)) ?? '');
      },
      { rootMargin: '-64px 0px -55% 0px' },
    );
    for (const id of ids) {
      const target = document.getElementById(id);
      if (target) observer.observe(target);
    }
    return () => observer.disconnect();
  }, [enabled, ids]);
  return enabled ? section : '';
}

export function SectionNavigation({
  label,
  items,
  vertical = false,
}: {
  label: string;
  items: readonly { id: string; title: string }[];
  vertical?: boolean;
}) {
  const ids = useMemo(() => items.map(({ id }) => id), [items]);
  const current = useActiveSection(ids, vertical);
  return (
    <NavigationMenu
      aria-label={label}
      className={
        vertical
          ? 'w-full max-w-none self-start justify-start lg:sticky lg:top-20'
          : 'max-w-none justify-start'
      }
      orientation={vertical ? 'vertical' : 'horizontal'}
      viewport={false}
    >
      <NavigationMenuList
        className={
          vertical
            ? 'flex-col items-stretch gap-1'
            : 'flex-wrap justify-start gap-1'
        }
      >
        {items.map(({ id, title }) => (
          <NavigationMenuItem key={id}>
            <NavigationMenuLink asChild active={current === id}>
              <a
                href={`#${id}`}
                aria-current={current === id ? 'location' : undefined}
              >
                {title}
              </a>
            </NavigationMenuLink>
          </NavigationMenuItem>
        ))}
      </NavigationMenuList>
    </NavigationMenu>
  );
}
