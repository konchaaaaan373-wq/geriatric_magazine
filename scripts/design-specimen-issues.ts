/**
 * 月号（ADR-0017）の表示試験専用の模式の号。収録先は scripts/design-specimen.ts の模式データだけ。
 * 試作版のビルド（npm run build:specimen、ISSUES_DIR）でだけ読む。data/issues・公開用スナップショットには入れない。
 */
import type { Issue } from '../pipeline/issues.ts';

const reason = '表示確認用の選定理由（模式）。実在の研究・号ではありません。';
export function designSpecimenIssues(): Issue[] {
  return [
    {
      schema: 'issue/1', issue_id: '2026-11', title: '表示確認用：2026年11月号（模式）', issue_date: '2026-11-01', status: 'published', published_at: '2026-11-02',
      lead: '表示確認用の模式の号です。実在の号・研究・記事ではありません。',
      corners: {
        concepts: [
          { ref: { kind: 'concept', id: 'concept-specimen' }, version_no: 1, added_at: '2026-11-02', reason },
          { ref: { kind: 'concept', id: 'concept-specimen-criteria-2' }, version_no: 1, added_at: '2026-11-16', reason },
        ],
        recent: [
          { ref: { kind: 'evidence', id: 'SPECIMEN-002' }, version_no: 1, added_at: '2026-11-02', reason },
          { ref: { kind: 'article', id: 'SPECIMEN-ARTICLE' }, version_no: 1, added_at: '2026-11-09', reason },
        ],
        latest: [
          { ref: { kind: 'evidence', id: 'SPECIMEN-001' }, version_no: 1, added_at: '2026-11-02', reason },
          { ref: { kind: 'evidence', id: 'SPECIMEN-099' }, version_no: 1, added_at: '2026-11-09', reason, withdrawn: { date: '2026-11-20', note: '表示確認用：公開を取り下げた収録の表示（模式）' } },
        ],
      },
      history: [
        { date: '2026-11-02', change: '号を公開（模式）' },
        { date: '2026-11-09', change: '最新エビデンスと記事を随時追加（模式）' },
        { date: '2026-11-16', change: '基本概念・基準に1件を追加（模式）' },
        { date: '2026-11-20', change: '取り下げた収録を記録（模式）' },
      ],
    },
    {
      schema: 'issue/1', issue_id: '2026-12', title: '表示確認用：2026年12月号（模式）', issue_date: '2026-12-01', status: 'in_preparation', published_at: null,
      corners: { concepts: [{ ref: { kind: 'concept', id: 'concept-specimen' }, version_no: 1, added_at: '2026-12-07', reason }], recent: [], latest: [] },
      history: [{ date: '2026-12-07', change: '準備中として作成（模式）' }],
    },
  ];
}
