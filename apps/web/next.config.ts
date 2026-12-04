import type { NextConfig } from 'next';

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');
const apiInternalUrl = (process.env.API_INTERNAL_URL || '').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  basePath: basePath || undefined,
  output: 'standalone',
  transpilePackages: ['@opme/shared'],
  async rewrites() {
    if (!apiInternalUrl) return [];
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiInternalUrl}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
