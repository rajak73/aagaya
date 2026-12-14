import type { NextConfig } from "next";
import path from "node:path";
import { config as loadEnv } from "dotenv";

// One .env at the monorepo root is shared by the web app, the worker and the db scripts.
const monorepoRoot = path.resolve(process.cwd(), "../..");
loadEnv({ path: path.join(monorepoRoot, ".env"), quiet: true });

// Security headers on every response. The CSP holds only directives that don't need script nonces
// (Next.js inlines its bootstrap scripts): no framing, no <base> or plugin injection, forms post to us only.
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // Browsers ignore HSTS over plain http, so this only takes effect once the site is served over https.
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  transpilePackages: ["@aagaya/db", "@aagaya/shared", "@aagaya/stores"],
  serverExternalPackages: ["bullmq", "ioredis", "postgres", "undici"],
  outputFileTracingRoot: monorepoRoot,
  env: {
    // VAPID_PUBLIC_KEY is the one to set; NEXT_PUBLIC_VAPID_PUBLIC_KEY is still honoured for older .env files.
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "",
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
