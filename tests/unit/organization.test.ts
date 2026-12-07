import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadOrganization, pendingKeys, profileRows, type OrganizationProfile } from '../../src/lib/organization.ts';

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
  });

  it('shows decided values and links, and refuses non-https URLs', () => {
    const base = loadOrganization();
    const decided: OrganizationProfile = { ...base, operator: { name: '模式運営', kind: '個人事業', url: 'https://example.org/' }, corrections: { contact: null, form_url: 'https://example.org/form', response_target_days: 7 } };
    const rows = Object.fromEntries(profileRows(decided).map((r) => [r.key, r]));
    expect(rows['operator']).toMatchObject({ value: '模式運営（個人事業）', href: 'https://example.org/' });
    expect(rows['corrections']).toMatchObject({ value: '受付フォーム', href: 'https://example.org/form' });
    expect(rows['response']!.value).toMatch(/7日以内/);
    expect(pendingKeys(decided)).not.toContain('operator');
    expect(() => loadOrganization(write({ ...base, terms_url: 'http://example.org/terms' }))).toThrow(/https/);
    // 受付フォームはサイト内のページでもよい（2026-12-02 本人の決定：サイト内のフォーム）。外部の http や javascript: は拒否
    const internal = loadOrganization(write({ ...base, corrections: { contact: null, form_url: '/corrections/', response_target_days: null } }));
    expect(Object.fromEntries(profileRows(internal).map((r) => [r.key, r]))['corrections']).toMatchObject({ value: '受付フォーム', href: '/corrections/' });
    expect(() => loadOrganization(write({ ...base, corrections: { contact: null, form_url: 'javascript:alert(1)', response_target_days: null } }))).toThrow(/受付フォーム/);
    expect(() => loadOrganization(write({ ...base, corrections: { contact: null, form_url: 'http://example.org/form', response_target_days: null } }))).toThrow(/受付フォーム/);
  });
});
