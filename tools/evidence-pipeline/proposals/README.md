# Claude Code所有ファイルへの修正提案

対象: PR #1 a10c367577439bb5a7e33c4740570a4da8e77a28。所有ファイルへは適用していない。

`git apply --check tools/evidence-pipeline/proposals/claude-ci-display.patch` で確認してから、Claude Code側のブランチで適用・回帰試験する。97.5%を98%に丸めない表示と、95%固定見出しの一般化だけを含む。片側/無限区間を表現する共通schemaの設計、outcomesのverified_by/verified_at整合制約、LR更新日検索は別途必要。このパッチだけで医学的な公開要件を満たすとはしない。

推奨する回帰例: 0.95→95%、0.975→97.5%、value欠損→null。片側97.5%上限無限は共通schemaの合意までOutcomeViewへ変換せずdraft本文で保持する。
