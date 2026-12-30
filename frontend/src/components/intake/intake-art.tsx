import type { IntakeMode } from './content-intake-hero';

const layers = [0, 1, 2, 3, 4, 5, 6, 7, 8];

function Links() {
  // Paint the upper half of the first link last to give each crossing a different depth.
  function ring(x: number, upper = false) {
    const outline = (r: number) =>
      `M-70 -${r}H70a${r} ${r} 0 0 1 ${r} ${r}${upper ? '' : `a${r} ${r} 0 0 1 -${r} ${r}H-70a${r} ${r} 0 0 1 0 -${2 * r}Z`}`;
    return (
      <g transform={`translate(${x} 60)`} strokeLinecap="butt">
        <path d={outline(30)} className="stroke-background" strokeWidth="18" />
        {[24, 27, 30, 33, 36].map((r) => (
          <path
            key={r}
            d={outline(r)}
            className={r === 27 || r === 33 ? 'hidden sm:inline' : undefined}
          />
        ))}
      </g>
    );
  }
  return (
    <g transform="rotate(-8 160 60)">
      {ring(110)}
      {ring(210)}
      {ring(110, true)}
    </g>
  );
}

function Frames() {
  return (
    <>
      {layers.map((i) => (
        <g
          key={i}
          transform={`translate(${12 + i * 18} ${34 - i * 2}) skewY(${-10 + i * 2})`}
          opacity={0.22 + i * 0.095}
        >
          <rect width="150" height="82" rx="7" className="fill-background" />
          <path d="M0 11H150M0 71H150" />
          <path d="M7 6H144M7 76H144" strokeWidth="3" strokeDasharray="4 9" />
          {i === 8 && <path d="M65 26L91 41L65 56Z" strokeWidth="2" />}
        </g>
      ))}
    </>
  );
}

function Pages() {
  return (
    <g transform="translate(26 8) skewX(-23) scale(1 .92)">
      {layers.map((i) => (
        <g
          key={i}
          transform={`translate(${31 + i * 19} ${12 - i * 1.4})`}
          opacity={0.24 + i * 0.09}
        >
          <path className="fill-background" d="M0 0H87L106 19V100H0Z" />
          <path d="M87 0V19H106M10 16h5M10 23h5M10 30h5M10 81h5" />
          {i === 8 && (
            <path
              d="M26 21h39M26 36h61M26 43h50M26 50h58M41 63h32M31 70h46M36 77h36"
              strokeWidth="2"
            />
          )}
        </g>
      ))}
    </g>
  );
}

function Restore() {
  return (
    <g transform="translate(35 9) skewX(-12)">
      <rect x="12" width="260" height="102" rx="9" />
      <path d="M37 13H25V25M247 13H259V25M37 89H25V77M247 89H259V77" />
      {Array.from({ length: 23 }, (_, col) => {
        const size = 7 - col * 0.28;
        return (
          <path
            key={size}
            stroke="none"
            fill="currentColor"
            opacity={0.85 - col * 0.027}
            d={Array.from(
              { length: 7 },
              (_, row) =>
                `M${40 + col * 9} ${24 + row * 9 - size / 2}h${size}v${size}h-${size}Z`,
            ).join(' ')}
          />
        );
      })}
      <path
        d="M219 40Q219 53 232 53Q219 53 219 66Q219 53 206 53Q219 53 219 40Z"
        className="fill-background"
      />
    </g>
  );
}

const motifs = {
  link: Links,
  video: Frames,
  screenplay: Pages,
  watermark: Restore,
};
export function IntakeArt({ mode }: { mode: IntakeMode }) {
  const Motif = motifs[mode];
  return (
    <svg
      key={mode}
      data-intake-art={mode}
      aria-hidden="true"
      viewBox="0 0 320 120"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeLinecap="round"
      className="pointer-events-none absolute right-0 top-1 w-24 shrink-0 text-muted-foreground/75 stroke-[2.4] sm:static sm:w-[32%] sm:max-w-80 sm:stroke-[1.2]"
    >
      <Motif />
    </svg>
  );
}
