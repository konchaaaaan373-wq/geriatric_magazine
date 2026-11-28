import { defineConfig } from '@playwright/test';

// preview ビルド（dist-preview）を静的配信して確認する。先に npm run build:preview を実行すること。
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4323', trace: 'off' },
  webServer: {
    command: 'python3 -m http.server 4323 --bind 127.0.0.1 --directory dist-preview',
    url: 'http://127.0.0.1:4323/',
    reuseExistingServer: false,
  },
});
