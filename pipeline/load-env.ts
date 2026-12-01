/**
 * 手元の .env（Git 管理外）を読む。すでに設定されている環境変数は上書きしない（Node の process.loadEnvFile）。
 * .env がない環境（CI・Netlify）や試験の実行中は何もしない。秘密は .env にだけ置き、リポジトリに入れない（AGENTS.md）。
 */
import { existsSync } from 'node:fs';

if (!process.env['VITEST'] && existsSync('.env')) process.loadEnvFile('.env');
