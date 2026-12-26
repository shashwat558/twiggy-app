import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://twiggy:twiggy@localhost:5434/twiggy",
      JWT_SECRET: "test-secret-test-secret-test-secret",
      ENFORCE_HOURS: "false",
      SIM_SPEED: "10",
      WEATHER: "off",
    },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
