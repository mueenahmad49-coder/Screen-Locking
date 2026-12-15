import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,

  skipTrailingSlashRedirect: true,

  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },

  async rewrites() {
    const backend = process.env.BACKEND_URL;

    if (!backend) {
      return [];
    }

    return [
      {
        source: "/api/v1/:path*",
        destination: `${backend}/api/v1/:path*/`,
      },
    ];
  },
};

export default nextConfig;