> **統合後の注記（2026-11-28）**：このパッケージは本体に統合され、`tools/evidence-pipeline/` は廃止されました。
> 現在の置き場所と、削除した部品の代替は [ADR-0009](../adr/0009-work-pipeline-integration.md) と [work-requests.md](../work-requests.md) を参照してください。
> 以下は統合前の記録として残しています（コマンドやパスは当時のものです）。

# Work evidence package

This is an isolated integration candidate for 老年医学マガジン. The site owner
(Claude Code) owns shared schemas, URL design, architecture, and integration.
Do not silently replace them with this package's interchange proposal.

- Keep actual research and synthetic test/performance fixtures separate.
- All supplied clinical content is AI-assisted editorial draft, pending human review.
- Metadata access never grants abstract/full-text/figure/translation rights.
- Network collection requires explicit one-shot live flags and a current permission record.
- Do not add production schedules, deploy, buy domains, change paid plans, or run destructive migrations.
- Do not import personal Meta documents, unrelated projects, credentials, or patient data.
- Run type checking and meaningful failure/integrity tests before handing off.
- Self-verification of this package is not an independent audit.
