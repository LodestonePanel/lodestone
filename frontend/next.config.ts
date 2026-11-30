import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Agent instructions live in the repo-root AGENTS.md for the whole monorepo.
  // Without this, `next dev` re-creates frontend/AGENTS.md on every start.
  agentRules: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/v0/:path*",
        destination: `${process.env.API_URL ?? "http://localhost:3001"}/v0/:path*`,
      },
    ];
  },
  experimental: {
    // The API rewrite proxy aborts requests after 30 s by default. Stopping a
    // server waits up to 60 s for the world to save, and large uploads take
    // longer still.
    proxyTimeout: 10 * 60 * 1000,
  },
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    // The editor package lives outside this app, so Turbopack's root must
    // include both the app and ../packages.
    root: path.resolve(__dirname, ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
