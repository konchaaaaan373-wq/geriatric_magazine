/**
 * このファイルが直接実行されたか（`tsx scripts/x.ts`）。import.meta.url はパーセント符号化されるため、
 * fileURLToPath で実際のパスに戻してから比べる（空白・日本語を含むフォルダ〔例 iCloud Drive の「Mobile Documents」〕でも動くように）。
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function isMainModule(metaUrl: string, argv1: string | undefined = process.argv[1]): boolean {
  return !!argv1 && resolve(argv1) === resolve(fileURLToPath(metaUrl));
}
