import { defineConfig } from '@playwright/test';

// Tests start their own loopback server. No deploy, database or external collection.
const build = process.env['QUALITY_BUILD'] ?? 'public';
// held：公開を保留している原稿の確認用ビルド（npm run build:held && npm run test:held）
const dist = build === 'specimen' ? 'dist-specimen' : build === 'held' ? 'dist-revision-preview' : 'dist';
export default defineConfig({
  testDir: 'tests/quality', fullyParallel: true, workers: 2, reporter: [['list']],
  outputDir: `test-results/quality-${build}`,
  use: { baseURL: 'http://127.0.0.1:4326', trace: 'off',
    ...(process.env['QUALITY_BROWSER_CHANNEL'] ? { channel: process.env['QUALITY_BROWSER_CHANNEL'] } : {}),
    launchOptions: { chromiumSandbox: true, ...(process.env['CHROMIUM_EXECUTABLE'] ? { executablePath: process.env['CHROMIUM_EXECUTABLE'] } : {}) },
  },
  webServer: { command: `python3 -m http.server 4326 --bind 127.0.0.1 --directory ${dist}`, url: 'http://127.0.0.1:4326/', reuseExistingServer: false },
});
