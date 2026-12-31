import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The Dockerfile asks for a build that runs without node_modules
  output: process.env.BUILD_STANDALONE ? 'standalone' : undefined,
};

export default config;
