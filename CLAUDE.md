# プロジェクトメモリ

## 概要

- **LibreDraw**（npm: `@sindicum/libre-draw`）は、MapLibre GL JS 向けのポイント・ライン・ポリゴンの描画・編集ライブラリ。
- 要件と設計の入口は `agent-docs/product-requirements.md`。
- 公開 API は `src/LibreDraw.ts` のファサード 1 クラスで、内部モジュールは `src/index.ts` から再エクスポートしない。

## 開発フロー

- 永続ドキュメントは `agent-docs/`。
  - プロジェクトの現在の状態を示す唯一の情報源で、実装と乖離させない
  - `product-requirements.md` から読み始め、作業する機能の `features/<ID>-<名前>.md` を読む
- PRD の全機能（P0〜P2）が実装対象。
  - `implement-plan.md` の実装順序の表は、これから実装する項目だけを持つ（実装を終えた項目は行を消す）
  - 表に行が残っている間は完了ではない
- 経緯は `git log --grep=<項目 ID>` と `git log -- agent-docs/features/<要件 ID>-*.md` で引く
- 要件の追加・変更・スコープアウトは、`agent-docs/` の要件と計画を直してから実装する
- typo・コメント・フォーマットは直接編集する
- 意図が一意に定まる数行の不具合修正は、不具合を再現する入力例をテストに加えてから直接直す
- PR の前に、検証コマンドをすべて通す
- コミットはユーザーがコミットを指示してから行う。
- 履歴の書き換えと `--force` は、影響範囲を示して二重に承認を得る

## 実装の規則

- 既存のコードの書き方と `agent-docs/` の規約に合わせる。
- 要求に無い層・基盤・依存を足さない
- 文書と実装が食い違うときは文書を正として実装を直す。
- 実装が文書を満たせないときは、理由を示して文書の側を直す（承認制）
- 診断用に作ったファイルはコミット前に消す

## 文書の扱い

- 技術的負債は `agent-docs/implement-plan.md`、受け入れ条件と機能ごとの判断は `agent-docs/features/`、技術選定の理由は `agent-docs/architecture.md` が持つ。
- 要件は、実装に合わせて書き換えない。
  - 意図して変えるときは、変更箇所と文面を示して承認を得る。
- スキルを使わずに `agent-docs/` を直すときは、1 ファイルずつ承認を得る（スキルによる同期は自動でよい）。
- 規約の本文は `agent-docs/` に置き、`.claude/rules/` には `agent-docs/` への参照と個人の好みの設定だけを置く。
  - 外部のレビューエンジンやサブエージェントには、`.claude/rules/` が確実に届かないため。
- `docs/` は VitePress の公開サイト（GitHub Pages）で、`agent-docs/` とは別のもの。
  - 英語だけで書く。
- 公開 API・イベント・オプションを変えたら、`docs/api/`・`docs/guide/`・`README.md` と、日本語版の README（`README.ja.md`・`examples/mcp/README.ja.md`）を同じ変更で直す。
  - README は英語版が正本。

## 承認が要る操作

- コミット・push・PR の作成・リポジトリの作成は、ユーザーの明示的な承認を得てから行う。
  - 直接編集してよい小さな変更にも適用する。
- 破壊操作の拒否は `settings.json` の `permissions.deny` に置く。

## 環境

- パッケージマネージャーは **npm** で、`package-lock.json` を正とする（pnpm / yarn へ切り替えない）。

## リリース

- バージョン更新だけのコミット（`npm version X.Y.Z --no-git-tag-version`）は、作業ブランチと PR を作らず `main` へ直接コミット・push する（承認は要る）。
- GitHub Release `vX.Y.Z` の公開はユーザーが手動で行い、エージェントは行わない。
  - 公開すると、`publish.yml` が npm へ公開し、その成功後に `deploy-docs.yml` が docs サイトを更新する。
- エージェントは、リリースノートを示して承認を得たら、`gh release create --draft` で下書きまで作る（対象は完全な SHA で固定する）。

## 言語

- ユーザー向けの説明と `agent-docs/` は日本語で書く。
- ソースコードのコメント・TSDoc・コミットメッセージの subject は英語で書く。

## 検証コマンド

行の形式は検証の道具が読むので保つ。
未定義のものは「未定義」のまま残し、導入したら書き換える。

- lint: `npm run lint`
- typecheck: `npm run typecheck`
- test: `npm test`
- build: `npm run build`
- e2e: `npm run test:e2e`
- sast: 未定義
- secrets: `betterleaks-v1 git --pre-commit --staged --redact --verbose --no-banner --no-color`

## 依存の脆弱性スキャン

PR の前に流す。
未定義なら「未定義」のまま残す。

- audit: 未定義

## 触ってはいけないもの・やらないこと

- `.env*`・`secrets/`
