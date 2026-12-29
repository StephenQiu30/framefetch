import { createMDX } from 'fumadocs-mdx/next';

/** @type {import('next').NextConfig} */
const config = {
  output: 'standalone',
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

export default createMDX()(config);
