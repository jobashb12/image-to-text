import { networkInterfaces } from 'node:os';
import type { NextConfig } from 'next';

// Kept in the environment so that every process of one build agrees on it.
process.env.NEXT_PUBLIC_VERSION ||= process.env.VERCEL_DEPLOYMENT_ID || String(Date.now());

const dev = process.env.NODE_ENV === 'development';
const csp = [
  "default-src 'self'",
  // Next.js puts small scripts in the page; wasm-unsafe-eval is for the text reader.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  `connect-src 'self' data:${dev ? ' ws:' : ''}`,
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

// Without these, the development version opened on a phone shows the page but no button works:
// this computer's address on the Wi-Fi, and VS Code port forwarding (devtunnels.ms).
const ownAddresses = Object.values(networkInterfaces())
  .flatMap((list) => list ?? [])
  .filter((n) => n.family === 'IPv4' && !n.internal)
  .map((n) => n.address);

const config: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: dev ? [...ownAddresses, '*.devtunnels.ms', '*.*.devtunnels.ms'] : undefined,
  env: { NEXT_PUBLIC_VERSION: process.env.NEXT_PUBLIC_VERSION },
  async headers() {
    return [
      { source: '/:path*', headers: [{ key: 'Content-Security-Policy', value: csp }, { key: 'X-Content-Type-Options', value: 'nosniff' }] },
      // About 40 MB of engine and language files that rarely change.
      { source: '/vendor/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=2592000' }] },
    ];
  },
};

export default config;
