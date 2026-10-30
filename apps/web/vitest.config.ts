import path from "node:path";
import { defineConfig } from "vitest/config";

// Tests run against their own Postgres database and Redis db, which they truncate / flush.
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://aagaya:aagaya@localhost:5433/aagaya_test_web";
const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6380/2";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts", "src/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    // One shared database: files must not interleave.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "error",
      DATABASE_URL: TEST_DATABASE_URL,
      REDIS_URL: TEST_REDIS_URL,
      SESSION_SECRET: "test-session-secret-0123456789abcdef0123456789abcdef",
      APP_URL: "http://app.test",
      // app.test isn't localhost, so dev tools (OTP echo, outbox) are forced on; gating tests flip it.
      DEV_TOOLS: "1",
      CLIENT_IP_HEADER: "",
      DEMO_STORE_BASE_URL: "http://demo.test",
      ADMIN_PHONES: "+919999999999",
      FETCH_PROXY_URL: "",
      WHATSAPP_TOKEN: "",
      WHATSAPP_PHONE_NUMBER_ID: "",
      TELEGRAM_BOT_TOKEN: "",
      TELEGRAM_BOT_USERNAME: "",
      RESEND_API_KEY: "",
      EMAIL_FROM: "",
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
    },
  },
});
