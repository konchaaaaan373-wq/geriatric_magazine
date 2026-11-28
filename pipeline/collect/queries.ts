export const topicQueries = {
  cga: {
    pubmed:
      '("Geriatric Assessment"[Mesh] OR "comprehensive geriatric assessment"[tiab] OR "geriatric assessment"[tiab])',
    europepmc:
      '(TITLE_ABS:"comprehensive geriatric assessment" OR TITLE_ABS:"geriatric assessment")',
    ja: ["高齢者総合機能評価", "CGA"],
    zh: ["老年综合评估", "综合老年评估"],
  },
  frailty: {
    pubmed:
      '("Frailty"[Mesh] OR frail*[tiab] OR sarcopen*[tiab] OR "intrinsic capacity"[tiab]) AND ("Aged"[Mesh] OR older[tiab] OR geriatric*[tiab])',
    europepmc:
      '(TITLE_ABS:frail* OR TITLE_ABS:sarcopen* OR TITLE_ABS:"intrinsic capacity") AND (TITLE_ABS:older OR TITLE_ABS:geriatric*)',
    ja: ["フレイル", "虚弱", "サルコペニア", "生活機能"],
    zh: ["衰弱", "肌少症", "内在能力"],
  },
  polypharmacy: {
    pubmed:
      '("Polypharmacy"[Mesh] OR polypharmac*[tiab] OR deprescrib*[tiab] OR "inappropriate prescribing"[tiab]) AND ("Aged"[Mesh] OR older[tiab] OR geriatric*[tiab])',
    europepmc:
      '(TITLE_ABS:polypharmac* OR TITLE_ABS:deprescrib* OR TITLE_ABS:"inappropriate prescribing") AND (TITLE_ABS:older OR TITLE_ABS:geriatric*)',
    ja: ["ポリファーマシー", "多剤併用", "減薬", "不適切処方"],
    zh: ["多重用药", "多药共用", "潜在不适当用药", "减药"],
  },
} as const;
export type Topic = keyof typeof topicQueries;
export function getTopic(value: string): Topic {
  if (!(value in topicQueries)) throw new Error("Unknown topic: " + value);
  return value as Topic;
}
