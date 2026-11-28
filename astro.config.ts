import { defineConfig } from 'astro/config';

// static-first。SSR・アダプタ・UIフレームワークは使わない（ADR-0001）。
export default defineConfig({
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  outDir: process.env['ASTRO_OUT_DIR'] ?? './dist',
  devToolbar: { enabled: false },
  // スクリプトをインライン化せず外部ファイルにする（CSP の script-src 'self' を守るため）
  vite: { build: { assetsInlineLimit: 0 } },
});
