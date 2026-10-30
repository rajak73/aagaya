import type { NextConfig } from "next";
import path from "node:path";
import { config as loadEnv } from "dotenv";

// One .env at the monorepo root is shared by the web app, the worker and the db scripts.
const monorepoRoot = path.resolve(process.cwd(), "../..");
loadEnv({ path: path.join(monorepoRoot, ".env"), quiet: true });

const nextConfig: NextConfig = {
  transpilePackages: ["@aagaya/db", "@aagaya/shared", "@aagaya/stores"],
  serverExternalPackages: ["bullmq", "ioredis", "postgres", "undici"],
  outputFileTracingRoot: monorepoRoot,
  env: {
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY ?? "",
  },
  turbopack: {
    root: monorepoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
