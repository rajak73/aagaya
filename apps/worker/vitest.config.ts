import { defineConfig } from "vitest/config";

// Tests are destructive (TRUNCATE, Redis keys): they only ever touch the dedicated test DB and Redis DB 1.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 60_000, // generous: the suite shares a busy dev machine with the other apps
    hookTimeout: 60_000,
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "warn",
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://aagaya:aagaya@localhost:5433/aagaya_test_worker",
      REDIS_URL: process.env.TEST_REDIS_URL ?? "redis://localhost:6380/1",
      SESSION_SECRET: "worker-tests-only-0123456789abcdef0123456789",
    },
  },
});
