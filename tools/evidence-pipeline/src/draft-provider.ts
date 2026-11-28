/** Provider-neutral boundary. No vendor client or paid API is enabled by this package. */
export interface PermittedSourcePacket {
  evidence_id: string;
  content_kind: "metadata" | "abstract" | "full_text";
  text: string;
  permission: {
    ai_processing: "allowed" | "not_assessed" | "denied";
    basis_url: string | null;
    checked_on: string;
    valid_through: string;
  };
}
export interface DraftPort {
  generate(input: {
    source: PermittedSourcePacket;
    audience: "clinician" | "public";
    template_version: string;
  }): Promise<{
    text: string;
    model: string;
    input_tokens: number | null;
    output_tokens: number | null;
  }>;
}
export async function generateCandidate(
  provider: DraftPort,
  source: PermittedSourcePacket,
  audience: "clinician" | "public",
  today: string,
) {
  const p = source.permission;
  if (
    p.ai_processing !== "allowed" ||
    !p.basis_url ||
    today < p.checked_on ||
    today > p.valid_through
  )
    throw new Error("AI source-content permission absent, expired, or denied");
  const draft = await provider.generate({
    source,
    audience,
    template_version: "work-editorial/1",
  });
  return {
    ...draft,
    evidence_id: source.evidence_id,
    audience,
    state: "needs_human_review" as const,
    human_reviewer_id: null,
  };
}
