import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { correctionsAccepting, loadOrganization, pendingKeys, profileRows, type OrganizationProfile } from '../../src/lib/organization.ts';

const write = (o: unknown) => {
  const dir = mkdtempSync(join(tmpdir(), 'gm-org-'));
  mkdirSync(join(dir, 'data/site'), { recursive: true });
  writeFileSync(join(dir, 'data/site/organization.json'), JSON.stringify(o));
  return dir;
};

describe('organization profile (operator, editorial, medical review, corrections)', () => {
  it('the committed profile parses; undecided fields stay null and show as pending', () => {
    const o = loadOrganization();
    expect(o.schema_version).toBe(1);
    // 2026-12-02 本人の決定：運営者は編集部名だけ、誤りのご指摘はサイト内のフォーム
    expect(o.operator.name).toBe('老年医学マガジン編集部');
    expect(o.corrections.form_url).toBe('/corrections/');
    // 実在の氏名・連絡先は本人の決定まで入れない（2026-12-01）。決まった項目は PR を経て入る
    expect(pendingKeys(o).length).toBeGreaterThan(0);
    // 2026-12-22 本人確認に基づく現時点の開示。将来変更する際は運営記録と表示を合わせて更新する。
    expect(o.conflicts_of_interest.policy).toContain('利益相反はありません');
    expect(o.conflicts_of_interest.funding).toContain('外部からの資金提供はありません');
    expect(o.conflicts_of_interest.advertising).toContain('広告掲載はありません');
  });

  it('shows decided values and links, and refuses non-https URLs', () => {
    const base = loadOrganization();
    const decided: OrganizationProfile = { ...base, operator: { name: '模式運営', kind: '個人事業', url: 'https://example.org/' }, corrections: { contact: null, form_url: 'https://example.org/form', response_target_days: 7, form_status: 'accepting' } };
    const rows = Object.fromEntries(profileRows(decided).map((r) => [r.key, r]));
    expect(rows['operator']).toMatchObject({ value: '模式運営（個人事業）', href: 'https://example.org/' });
    expect(rows['corrections']).toMatchObject({ value: '受付フォーム', href: 'https://example.org/form' });
    expect(rows['response']!.value).toMatch(/7日以内/);
    expect(pendingKeys(decided)).not.toContain('operator');
    expect(() => loadOrganization(write({ ...base, terms_url: 'http://example.org/terms' }))).toThrow(/https/);
    // 受付フォームはサイト内のページでもよい（2026-12-02 本人の決定：サイト内のフォーム）。外部の http や javascript: は拒否
    const internal = loadOrganization(write({ ...base, corrections: { contact: null, form_url: '/corrections/', response_target_days: null, form_status: 'accepting' } }));
    expect(Object.fromEntries(profileRows(internal).map((r) => [r.key, r]))['corrections']).toMatchObject({ value: '受付フォーム', href: '/corrections/' });
    expect(() => loadOrganization(write({ ...base, corrections: { contact: null, form_url: 'javascript:alert(1)', response_target_days: null } }))).toThrow(/受付フォーム/);
    expect(() => loadOrganization(write({ ...base, corrections: { contact: null, form_url: 'http://example.org/form', response_target_days: null } }))).toThrow(/受付フォーム/);
  });

  // 2026-12-08 再評価 REV-02：受付フォームの画面は、実際の受付状態（Netlify のフォーム検出と保存の確認）と一致させる
  it('the corrections form shows as accepting only when form_status says so; anything else stays "preparing"', () => {
    const base = loadOrganization();
    const preparing: OrganizationProfile = { ...base, corrections: { ...base.corrections, form_status: 'preparing' } };
    expect(correctionsAccepting(preparing)).toBe(false);
    const row = (o: OrganizationProfile) => Object.fromEntries(profileRows(o).map((r) => [r.key, r]))['corrections'];
    expect(row(preparing)).toMatchObject({ value: '受付フォーム（準備中）', href: '/corrections/' });
    const accepting: OrganizationProfile = { ...base, corrections: { ...base.corrections, form_status: 'accepting' } };
    expect(correctionsAccepting(accepting)).toBe(true);
    expect(row(accepting)).toMatchObject({ value: '受付フォーム', href: '/corrections/' });
    // 未記入は準備中として扱う（受け付けていると推定しない）
    const { form_status: _omit, ...noStatus } = base.corrections;
    expect(correctionsAccepting(loadOrganization(write({ ...base, corrections: noStatus })))).toBe(false);
    expect(() => loadOrganization(write({ ...base, corrections: { ...base.corrections, form_status: 'enabled' } }))).toThrow(/form_status/);
    // 連絡先があってフォームが準備中なら、連絡先は出すが準備中のフォームへはリンクしない
    const contact: OrganizationProfile = { ...base, corrections: { ...base.corrections, contact: '模式の窓口', form_status: 'preparing' } };
    expect(row(contact)).toMatchObject({ value: '模式の窓口', href: null });
    expect(row({ ...contact, corrections: { ...contact.corrections, form_status: 'accepting' } })).toMatchObject({ value: '模式の窓口', href: '/corrections/' });
  });
});
