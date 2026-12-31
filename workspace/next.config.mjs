import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const config = {
  reactStrictMode: true,
  async redirects() {
    return [{ source: '/', destination: '/docs', permanent: false }];
  },
  async rewrites() {
    return [
      {
        source: '/docs/:path*.md',
        destination: '/llms.mdx/docs/:path*.md',
      },
      {
        source: '/docs/:path*.txt',
        destination: '/llms.mdx/docs/:path*.txt',
      },
    ];
  },
};

export default (phase) =>
  withMDX({
    ...config,
    ...(phase === PHASE_PRODUCTION_BUILD ? { output: 'standalone' } : {}),
  });
