import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonVariants } from '@/components/ui/button';
import {
  NavigationMenuItem,
  NavigationMenuLink,
} from '@/components/ui/navigation-menu';
import { SheetClose } from '@/components/ui/sheet';

export function MobileNavigationLink({
  active = false,
  children,
  href,
}: {
  active?: boolean;
  children: ReactNode;
  href: string;
}) {
  const external = href.startsWith('https://');

  return (
    <NavigationMenuItem className="w-full">
      <SheetClose asChild>
        <NavigationMenuLink
          active={active}
          asChild
          className={buttonVariants({
            variant: active ? 'secondary' : 'ghost',
            size: 'lg',
            className: 'w-full justify-start',
          })}
        >
          <Link
            aria-current={active ? 'page' : undefined}
            href={href}
            rel={external ? 'noreferrer' : undefined}
            target={external ? '_blank' : undefined}
          >
            {children}
          </Link>
        </NavigationMenuLink>
      </SheetClose>
    </NavigationMenuItem>
  );
}
