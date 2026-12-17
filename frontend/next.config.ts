import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  skipTrailingSlashRedirect: true,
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
    // 1. Proxy API, docs, and health requests to the standalone FastAPI backend
    const backendUrl = (
      process.env.BACKEND_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      ""
    ).replace(/\/$/, "");

    if (backendUrl) {
      return [
        {
          source: "/api/v1/:path*",
          destination: `${backendUrl}/api/v1/:path*`,
        },
        {
          source: "/docs",
          destination: `${backendUrl}/docs`,
        },
        {
          source: "/health",
          destination: `${backendUrl}/health`,
        },
      ];
    }

    // 2. Fallback for local development or Docker container environment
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
