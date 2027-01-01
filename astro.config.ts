import type { AstroIntegration } from 'astro';
import { defineConfig } from 'astro/config';

// 公開の指示が出ていないページ。確認用のビルド（npm run build:held）のときだけ加え、公開版の配信物には何も残さない（src/held/）
const held = process.env['EDITORIAL_REVISION_PREVIEW'] === 'true' && process.env['SNAPSHOT_CHANNEL'] === 'public';
const heldPages: AstroIntegration = {
  name: 'held-pages',
  hooks: {
    'astro:config:setup': ({ injectRoute }) => {
      if (held) for (const id of ['weight-change', 'gait-speed', 'egfr-cr', 'ccr-cockcroft-gault', 'gnri-lorentz']) injectRoute({ pattern: `/tools/${id}`, entrypoint: './src/held/measure-tool.astro' });
    },
  },
};

// static-first。SSR・アダプタ・UIフレームワークは使わない（ADR-0001）。
export default defineConfig({
  output: 'static',
  trailingSlash: 'always',
  build: { format: 'directory' },
  outDir: process.env['ASTRO_OUT_DIR'] ?? './dist',
  devToolbar: { enabled: false },
  // スクリプトをインライン化せず外部ファイルにする（CSP の script-src 'self' を守るため）
  integrations: [heldPages],
  vite: { build: { assetsInlineLimit: 0 } },
});
