import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The sign-in tests build into their own folder so they never disturb the demo build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
