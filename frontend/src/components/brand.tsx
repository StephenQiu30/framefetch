import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export function Brand({ preview = false }: { preview?: boolean }) {
  const mark = (
    <>
      <Image
        src="/logo.svg"
        width={28}
        height={28}
        alt=""
        loading="eager"
        unoptimized
      />
      <span>
        帧取 <span className="tracking-tight">Framefetch</span>
      </span>
    </>
  );
  const style = cn(
    'inline-flex shrink-0 items-center gap-2 font-semibold tracking-[-0.045em]',
    preview ? 'text-lg' : 'min-h-11 text-[21px] max-sm:text-[19px]',
  );
  return preview ? (
    <span className={style}>{mark}</span>
  ) : (
    <Link className={style} href="/" aria-label="帧取 Framefetch 首页">
      {mark}
    </Link>
  );
}
