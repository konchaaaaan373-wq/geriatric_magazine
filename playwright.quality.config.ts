import { defineConfig } from '@playwright/test';

// Tests start their own loopback server. No deploy, database or external collection.
const specimen = process.env['QUALITY_BUILD'] === 'specimen';
export default defineConfig({
  testDir: 'tests/quality', fullyParallel: true, workers: 2, reporter: [['list']],
  outputDir: `test-results/quality-${specimen ? 'specimen' : 'public'}`,
  use: { baseURL: 'http://127.0.0.1:4326', trace: 'off',
    ...(process.env['QUALITY_BROWSER_CHANNEL'] ? { channel: process.env['QUALITY_BROWSER_CHANNEL'] } : {}),
    launchOptions: { chromiumSandbox: true, ...(process.env['CHROMIUM_EXECUTABLE'] ? { executablePath: process.env['CHROMIUM_EXECUTABLE'] } : {}) },
  },
  webServer: { command: `python3 -m http.server 4326 --bind 127.0.0.1 --directory ${specimen ? 'dist-specimen' : 'dist'}`, url: 'http://127.0.0.1:4326/', reuseExistingServer: false },
});
