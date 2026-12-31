/** 恒久URLの正本。確認用の別ドメインは索引を許可しない。 */
export const PUBLIC_SITE_ORIGIN = 'https://med.rounen.jp';
export const LEGACY_SITE_ORIGIN = 'https://geriatrics-magazine.netlify.app';

/** 旧ホストだけを同じパスに恒久転送する。確認用配信には生成しない。 */
export const PRODUCTION_DOMAIN_REDIRECT = `${LEGACY_SITE_ORIGIN}/* ${PUBLIC_SITE_ORIGIN}/:splat 301!`;

/** ドメイン直下（rounen.jp）。別の入口ページを置く可能性があるため、/ だけは暫定の 302、それより下は恒久の 301（2026-12-31 本人の指示）。 */
export const APEX_HOST = 'rounen.jp';

/**
 * 本番の _redirects の先頭に置く、ホスト指定の転送。Netlify は上から最初に合った規則を使う。
 * - / の 302 を /* の 301 より先に置く（逆にすると / も 301 になり、ブラウザに恒久的に残る）
 * - ! を付け、同じパスの実ファイル（index.html など）より転送を優先する
 * - 転送元はホストまで書く。転送先 med.rounen.jp に合う規則はないため、循環しない
 * - クエリは Netlify が 301・302 の転送先へ引き継ぐ（規則には書かない）
 */
export const PRODUCTION_REDIRECTS: readonly string[] = [
  PRODUCTION_DOMAIN_REDIRECT,
  ...['https', 'http'].flatMap((scheme) => [
    `${scheme}://${APEX_HOST}/ ${PUBLIC_SITE_ORIGIN}/ 302!`,
    `${scheme}://${APEX_HOST}/* ${PUBLIC_SITE_ORIGIN}/:splat 301!`,
  ]),
];
