import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/openapi.json",
        destination: "/api/v1/openapi.json",
        permanent: false,
      },
    ];
  },

  async rewrites() {
    // 1. If explicit NEXT_PUBLIC_API_URL is set, proxy to external backend origin
    if (process.env.NEXT_PUBLIC_API_URL) {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, "");
      return [
        {
          source: "/api/v1/:path*",
          destination: `${apiUrl}/api/v1/:path*`,
        },
        {
          source: "/docs",
          destination: `${apiUrl}/docs`,
        },
        {
          source: "/health",
          destination: `${apiUrl}/health`,
        },
      ];
    }

    // 2. On Vercel: rewrite backend routes to the root Python function /api/index
    if (process.env.VERCEL || process.env.VERCEL_ENV) {
      return [
        {
          source: "/api/v1/:path*",
          destination: "/api/index",
        },
        {
          source: "/docs",
          destination: "/api/index",
        },
        {
          source: "/health",
          destination: "/api/index",
        },
      ];
    }

    // 3. Fallback for local development or Docker container environment
    const targetBackend = process.env.DOCKER_ENV === "true"
      ? "http://backend:8000"
      : "http://localhost:8000";

    return [
      {
        source: "/api/v1/:path*",
        destination: `${targetBackend}/api/v1/:path*`,
      },
      {
        source: "/docs",
        destination: `${targetBackend}/docs`,
      },
      {
        source: "/health",
        destination: `${targetBackend}/health`,
      },
    ];
  },
};

export default nextConfig;
