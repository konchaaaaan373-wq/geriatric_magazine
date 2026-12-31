/** 計算ツールへの入口（トップ・/tools/・ツールのページの「ほかの計算ツール」）に必要な項目。公開中のものは src/lib/tool-pages.ts の toolPages() から受け取る。 */
export interface ToolEntry { id: string; name: string; summary: string; path: string }
