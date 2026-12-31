import { defineConfig } from '@playwright/test';

const port = 32109;
const baseURL = 'http://127.0.0.1:' + port;
export default defineConfig({
  testDir: './tests/browser',
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    reducedMotion: 'reduce',
  },
  webServer: {
    command: `pnpm start --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: false,
  },
});
