import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { createMDX } from 'fumadocs-mdx/next';

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  // Limit concurrent CJK font parsing during static preview generation.
  experimental: { cpus: 3 },
  async redirects() {
    return [{ source: '/', destination: '/docs', permanent: false }];
  },
  async rewrites() {
    return [
      { source: '/docs.md', destination: '/docs-original' },
      { source: '/docs/:path+.md', destination: '/docs-original/:path+' },
    ];
  },
};

// Package the container server during builds. Local preview uses next start.
export default function nextConfig(phase) {
  return createMDX()({
    ...config,
    ...(phase === PHASE_PRODUCTION_BUILD ? { output: 'standalone' } : {}),
  });
}
