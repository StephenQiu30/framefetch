import { SignalArt } from '@/components/signal-art';

// The scale and crop marks are decorative artwork, not a player or task data.
export function Viewfinder() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative h-full w-full select-none"
    >
      <SignalArt />
      <svg
        className="absolute inset-0 m-auto h-[77%] w-[78%] overflow-visible text-foreground"
        viewBox="0 0 480 270"
        fill="none"
      >
        <g stroke="currentColor" strokeWidth="1.4" opacity=".75">
          <path d="M0 20V0H20M460 0H480V20M0 250V270H20M460 270H480V250" />
          <path d="M231 135H249M240 126V144" />
        </g>
        <g stroke="currentColor" opacity=".28">
          <path d="M0 135h8M472 135h8M240 0v8M240 262v8" />
          {Array.from({ length: 73 }, (_, n) => (
            <path
              key={n}
              d={'M' + (n * 6 + 24) + ' 298v-' + (n % 6 === 0 ? 9 : 4)}
            />
          ))}
        </g>
        <path
          d="M312 286h8l-4 5zM316 290v11"
          stroke="currentColor"
          fill="currentColor"
        />
        <text
          x="18"
          y="250"
          fill="currentColor"
          fontSize="12"
          letterSpacing="1"
          opacity=".8"
          className="font-mono"
        >
          00:03:26:12
        </text>
      </svg>
    </div>
  );
}
