import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:32109';
process.env.FRAMEFETCH_TEST_KEY ??= randomBytes(24).toString('hex');

export default defineConfig({
  testDir: './tests/browser',
  outputDir: join(tmpdir(), 'framefetch-playwright-' + process.pid),
  workers: 2,
  use: {
    baseURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    reducedMotion: 'reduce',
  },
  webServer: [32109, 32110].map((port) => ({
    command: 'pnpm start --port ' + port,
    url: 'http://127.0.0.1:' + port,
    reuseExistingServer: false,
    env: {
      FRAMEFETCH_ACCESS_KEY:
        port === 32109 ? '' : process.env.FRAMEFETCH_TEST_KEY!,
      FRAMEFETCH_SINGLE_OWNER_HISTORY_KEY:
        port === 32110 ? randomBytes(32).toString('hex') : '',
      FRAMEFETCH_IMPORT_KEY:
        port === 32109 ? '' : randomBytes(32).toString('hex'),
      // Tests must never reach a developer's live download queue.
      FRAMEFETCH_API_ORIGIN: 'http://127.0.0.1:9',
    },
  })),
});
