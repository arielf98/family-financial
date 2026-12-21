import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://localhost:5173",
    channel:
      !process.env.MSF_CHROMIUM &&
      !process.env.CI &&
      existsSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
        ? "chrome"
        : undefined,
    launchOptions: { executablePath: process.env.MSF_CHROMIUM },
  },
  webServer: {
    command:
      "pnpm --filter @msf/web exec vite preview --outDir dist-test --mode test --host localhost --port 5173 --strictPort",
    url: "http://localhost:5173",
    reuseExistingServer: false,
  },
});
