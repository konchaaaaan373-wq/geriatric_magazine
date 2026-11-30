import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

// preview ビルド（dist-preview）を静的配信して確認する。先に npm run build:preview を実行すること。
// 基本概念の検証用ビルド（npm run build:specimen）があれば、その preview / public も配信して確かめる（tests/e2e/concepts.spec.ts）。
const specimen = existsSync('dist-specimen-preview') && existsSync('dist-specimen-public');
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4323', trace: 'off' },
  webServer: [
    {
      command: 'python3 -m http.server 4323 --bind 127.0.0.1 --directory dist-preview',
      url: 'http://127.0.0.1:4323/',
      reuseExistingServer: false,
    },
    ...(specimen ? [
      { command: 'python3 -m http.server 4325 --bind 127.0.0.1 --directory dist-specimen-preview', url: 'http://127.0.0.1:4325/', reuseExistingServer: false },
      { command: 'python3 -m http.server 4326 --bind 127.0.0.1 --directory dist-specimen-public', url: 'http://127.0.0.1:4326/', reuseExistingServer: false },
    ] : []),
  ],
});
