import type { APIRoute } from 'astro';
import { siteIndex } from '../../lib/site-data';

// 横断検索の索引（研究以外：基本概念・基準／医療・介護職向け解説／一般向け読みもの／テーマ）。研究は /evidence/index.json を使う。
// スナップショット（=チャネルで選別済み）からのみ生成する。公開版の内容は scripts/verify-public-build.ts で検査。
export const GET: APIRoute = () =>
  new Response(JSON.stringify(siteIndex()), { headers: { 'content-type': 'application/json; charset=utf-8' } });
