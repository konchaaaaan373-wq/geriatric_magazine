import type { APIRoute } from 'astro';
import { evidenceList } from '../../lib/data';
import { toIndexItem } from '../../lib/evidence-index';

// 一覧の絞り込み・並び替え用の軽量索引。スナップショット（=チャネルで選別済み）からのみ生成する。
export const GET: APIRoute = () =>
  new Response(JSON.stringify(evidenceList().map(toIndexItem)), { headers: { 'content-type': 'application/json; charset=utf-8' } });
