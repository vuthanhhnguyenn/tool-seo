import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.SEO_WEB_DIST_DIR ?? (process.env.NODE_ENV === "development" ? ".next-local" : ".next"),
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
