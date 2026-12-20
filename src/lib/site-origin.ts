/** 恒久URLの正本。確認用の別ドメインは索引を許可しない。 */
export const PUBLIC_SITE_ORIGIN = 'https://med.rounen.jp';
export const LEGACY_SITE_ORIGIN = 'https://geriatrics-magazine.netlify.app';

/** 旧ホストだけを同じパスに恒久転送する。確認用配信には生成しない。 */
export const PRODUCTION_DOMAIN_REDIRECT = `${LEGACY_SITE_ORIGIN}/* ${PUBLIC_SITE_ORIGIN}/:splat 301!`;
