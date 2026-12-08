/**
 * 運営・編集・医学監修・訂正窓口の公開情報（data/site/organization.json）。将来の事業化に合わせて項目を増やせる形にし、
 * 本人が決めるまでは null のまま「未定」と表示する（実在の氏名・連絡先を推測で埋めない。2026-12-01 本人の決定）。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface OrganizationProfile {
  schema_version: 1;
  operator: { name: string | null; kind: string | null; url: string | null };
  editor_in_chief: { display_name: string | null; credentials: string | null };
  medical_review: { structure: string | null; public_reviewers_note: string };
  conflicts_of_interest: { policy: string | null; funding: string | null; advertising: string | null };
  /** form_status：受付フォームが実際に受け付けているか。'accepting' は Netlify のフォーム検出を有効にし、合成の1件の保存を確かめてから（docs/operations/organization-profile.md）。未記入は準備中として扱う */
  corrections: { contact: string | null; form_url: string | null; response_target_days: number | null; form_status?: CorrectionsFormStatus };
  privacy_policy_url: string | null;
  terms_url: string | null;
  decided_at: string | null;
}

export type CorrectionsFormStatus = 'preparing' | 'accepting';

export const ORGANIZATION_FILE = 'data/site/organization.json';

export function loadOrganization(cwd = process.cwd()): OrganizationProfile {
  const o = JSON.parse(readFileSync(resolve(cwd, ORGANIZATION_FILE), 'utf8')) as OrganizationProfile;
  if (o.schema_version !== 1) throw new Error(`${ORGANIZATION_FILE}: schema_version 1 だけを読めます`);
  for (const u of [o.operator.url, o.privacy_policy_url, o.terms_url]) {
    if (u != null && !/^https:\/\//.test(u)) throw new Error(`${ORGANIZATION_FILE}: URL は https:// で始めてください（${u}）`);
  }
  // 受付フォームはサイト内のページ（例：/corrections/）でもよい
  const f = o.corrections.form_url;
  if (f != null && !/^https:\/\//.test(f) && !/^\/[a-z0-9/_-]*$/.test(f)) throw new Error(`${ORGANIZATION_FILE}: 受付フォームは https:// かサイト内のパス（/…）にしてください（${f}）`);
  const st = o.corrections.form_status;
  if (st != null && st !== 'preparing' && st !== 'accepting') throw new Error(`${ORGANIZATION_FILE}: corrections.form_status は preparing か accepting にしてください（${String(st)}）`);
  return o;
}

/** 受付フォームが実際に受け付けているか（画面の「送信できる外観」はこれが true のときだけ。2026-12-08 再評価 REV-02） */
export const correctionsAccepting = (o: OrganizationProfile): boolean => o.corrections.form_url != null && o.corrections.form_status === 'accepting';

/** 表示用の行。値がない項目は pending（「未定」と表示） */
export interface ProfileRow { key: string; label: string; value: string | null; href?: string | null }

export function profileRows(o: OrganizationProfile): ProfileRow[] {
  const days = o.corrections.response_target_days;
  return [
    { key: 'operator', label: '運営者', value: o.operator.name ? `${o.operator.name}${o.operator.kind ? `（${o.operator.kind}）` : ''}` : null, href: o.operator.url },
    { key: 'editor', label: '編集責任者', value: o.editor_in_chief.display_name ? `${o.editor_in_chief.display_name}${o.editor_in_chief.credentials ? `（${o.editor_in_chief.credentials}）` : ''}` : null },
    { key: 'medical_review', label: '医学監修の体制', value: o.medical_review.structure },
    { key: 'coi', label: '利益相反の方針', value: o.conflicts_of_interest.policy },
    { key: 'funding', label: '資金', value: o.conflicts_of_interest.funding },
    { key: 'advertising', label: '広告', value: o.conflicts_of_interest.advertising },
    // 連絡先があってフォームが準備中なら、連絡先を準備中のフォームへリンクしない
    { key: 'corrections', label: '誤りのご指摘の窓口', value: o.corrections.contact ?? (o.corrections.form_url ? (correctionsAccepting(o) ? '受付フォーム' : '受付フォーム（準備中）') : null), href: o.corrections.contact && !correctionsAccepting(o) ? null : o.corrections.form_url },
    { key: 'response', label: 'ご指摘への対応の目安', value: days != null ? `受付から${days}日以内に確認します` : null },
    { key: 'privacy', label: 'プライバシーポリシー', value: o.privacy_policy_url ? 'プライバシーポリシー' : null, href: o.privacy_policy_url },
    { key: 'terms', label: '利用規約', value: o.terms_url ? '利用規約' : null, href: o.terms_url },
  ];
}

export const pendingKeys = (o: OrganizationProfile) => profileRows(o).filter((r) => r.value == null).map((r) => r.key);
