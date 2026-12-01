/**
 * 実行時フラグ。外部接続・AI・定期実行は既定で無効。
 * true にするには環境変数で明示し、かつ本人の承認記録（docs/status.md）が必要。
 */
import './load-env.ts';

const flag = (name: string): boolean => (process.env[name] ?? 'false').toLowerCase() === 'true';

export const config = {
  externalFetchEnabled: flag('PIPELINE_EXTERNAL_FETCH_ENABLED'),
  aiEnabled: flag('PIPELINE_AI_ENABLED'),
  scheduledEnabled: flag('PIPELINE_SCHEDULED_ENABLED'),
  paidServicesEnabled: false as const, // コード上でも有効化できない。契約承認後に変更する。
  ncbiTool: process.env['NCBI_TOOL'] ?? 'geriatrics-magazine',
  databaseUrl: process.env['DATABASE_URL'] ?? '',
} as const;

export type Channel = 'public' | 'preview';

export function resolveChannel(value: string | undefined): Channel {
  // 既定は public（承認済みのみ）。preview は明示した場合だけ。
  return value === 'preview' ? 'preview' : 'public';
}
