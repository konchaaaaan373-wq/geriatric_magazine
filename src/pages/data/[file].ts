/**
 * 公開データ（/data/index.json・evidence.json・evidence.csv・topics.json）。中身と範囲は src/lib/data-export.ts。
 * 利用条件（data/site/data-policy.json の license）が決まるまで、公開版ではファイルを作らない（試作版だけ）。
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import policyJson from '../../../data/site/data-policy.json';
import { absoluteUrl, isPreview, snapshot } from '../../lib/data';
import { DATA_FILES, buildExport, dataExportEnabled, type DataFile, type DataPolicy } from '../../lib/data-export';

const policy = policyJson as unknown as DataPolicy;

export const getStaticPaths: GetStaticPaths = () =>
  dataExportEnabled(isPreview, policy) ? DATA_FILES.map((file) => ({ params: { file } })) : [];

// 4つのファイルを一度に作り、ファイルごとに作り直さない（1万件で書き出し全体を4回くり返さないため）
let built: ReturnType<typeof buildExport> | undefined;

export const GET: APIRoute = ({ params }) => {
  built ??= buildExport(snapshot(), policy, absoluteUrl);
  const out = built[params.file as DataFile];
  return new Response(out.body, { headers: { 'Content-Type': out.type } });
};
