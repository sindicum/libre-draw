# 開発ガイドライン

## コーディング規約

### 命名

- 変数と関数は camelCase、クラス・インターフェース・型は PascalCase、モジュールの定数は UPPER_SNAKE_CASE にする。
- インターフェースに `I` を前置しない。
- 真偽値は `is`・`has`・`should`・`can` などで始める。
- しきい値の定数には、単位を後置する（例: `CLOSE_THRESHOLD_PX`）。
- 使わない引数は `_` で始める。
- クラスのファイルは PascalCase、関数のモジュールは camelCase、型定義とアイコンは小文字にする。
- 操作のファイル名は、公開メソッドの名前に合わせる。

### 書式

- 書式の正本は `.prettierrc` で、`npm run format` で適用する。

### コメント

- コメントと TSDoc は英語で書く。
- `LibreDraw` の公開メソッドには、説明・`@param`・`@returns`・`@throws`・`@example` を付ける。
- 内部のクラスと公開メソッドには、1〜3 行の TSDoc を付ける。
- 書くのは、その値・分岐・計算方法を選んだ理由と、コードから読み取れない不変条件だけにする。
- 経緯、誤った実装ならどう壊れるか、理解に要らない他所への参照、計画の含みは書かない。
  - 経緯を示す語彙は、ESLint の `comments/no-history-comments`（`eslint.config.js`）が拒否する。
- 実装を変えたら、その関数とクラスのコメントが今の動きと合うか確かめる。

### 型とデータ

- Feature は不変として扱い、変更は新しいオブジェクトを返す。
- 拡張できるオブジェクトの型はインターフェース、union とタプルは型エイリアスにする。
- 複雑な型推論より、明示した型注釈を優先する。

### エラー

- 例外と戻り値の境界は、`features/F-021-structured-result.md` の判断に従う。
- 見つからないとき・何もしないときは、`undefined` か `false` を返す。
- エラーを握りつぶさず、扱えないものは伝播させる。

### 幾何計算の数値精度

- 許容値は、比べる量を長さで正規化してから使う。
  - 座標は経緯度なので、図形の大きさと原点からの距離で桁が変わり、絶対値で比べると小さな図形の判定を誤る。
- 面積・向き・外積は、リングの始点を基準にした相対座標で計算する。
- 退化（面積ゼロ）は、始点を基準にした面積を bbox の長辺の 2 乗で割って判定する。
  - 分母を始点からの距離にすると、同じ図形でも頂点列の開始点で判定が変わる。
- 同じ点の一致を複数の箇所で判定するときは、同じ関数で比べる。

### 変更のときに揃えるもの

- 公開 API・イベント・オプションを変えたら、`docs/api/`・`docs/guide/`・`README.md`・日本語版の README を同じ変更で直す。
- 新しいモードは、`src/types/mode.ts` の `ModeName` に足し、`src/LibreDraw.ts` で登録する。
- 新しいジオメトリの種別は、型・検証・頂点の操作・レイヤー・各モードのヒットテストのすべてに足す。
- リスナー・rAF・タイマーは、`destroy` か `deactivate` で解放する。

### ファイルの大きさ

- 1 ファイル 300 行以下を目安にし、500 行を超えたら分割を強く勧める。
- `src/LibreDraw.ts` は、TSDoc を含むため例外とする。

## ブランチとコミット

- ベースは `main` で、npm に公開できる状態を保つ。
- 作業ブランチの名前は `<feature|fix|refactor>/<name>` にし、PR で `main` に入れる（バージョンの更新だけは除く）。
- コミットは Conventional Commits の `<type>(<scope>): <subject>` にし、`subject` は英語で書く。
  - `type` は `feat`・`fix`・`docs`・`style`・`refactor`・`perf`・`test`・`build`・`ci`・`chore`。
  - `scope` は任意で、`core`・`modes`・`input`・`ui`・`rendering`・`utils`・`validation`・`types`・`docs`。
- PR の本文に、`agent-docs/` の ID（技術的負債・項目・要件）を書かず、内容を書く。
  - ID だけでは、読み手が文書を引かないと内容が分からないため。
- GitHub Issue の番号は、公開の識別子なので書いてよい。

## リリース

- バージョンは `npm version X.Y.Z --no-git-tag-version` で上げる（`package.json` と `package-lock.json` を同時に更新するため）。
- バージョンの更新は、それだけのコミットにして `main` に直接積む。
- GitHub Release の公開で、`publish.yml` が npm に公開する。
- docs サイトは、npm の公開が成功したあとに `deploy-docs.yml` が更新する（npm と docs の版を揃えるため）。
  - `release` イベントを直接使わないのは、タグの ref が `github-pages` 環境のデプロイの許可（`main` だけ）で拒否されるため。

## テスト方針

### 層

- **単体**（`tests/unit/`、Vitest）: 純粋関数と、単独で状態を持つ部品を確かめる。
  - 置き場所は `src/` の構成に合わせる。
- **統合**（`tests/integration/`、Vitest）: 公開 API とポインタの入力から、ストア・履歴・イベントの結果を確かめる。
- **E2E**（`tests/e2e/`、Playwright）: 実ブラウザのタッチ入力・ドラッグ・レイアウトなど、happy-dom で再現できないものを確かめる。
  - `examples/basic` を `?e2e` で開き、デスクトップの Chromium と Pixel 7 のエミュレーションで流す。
  - 実機での確認の代わりにはしない。

### 書き方

- 判断の基準は「このテストが落ちる、誤った実装が存在するか」とする。
- MapLibre の `Map` は、統合では `tests/integration/helpers/fakeMap.ts` の `FakeMap`、単体では必要なメソッドだけの偽物に置き換える。
- モードの単体テストは、`ModeContext` を偽物に置き換える。
- 純粋関数は置き換えない。
- 幾何計算は、同じ形を、原点の付近・実際の座標・1 m 以下の小さな図形で試し、原点から遠い地点も 1 か所含める。
- フォールバックのテストは、フォールバックしなかった場合と結果が違う入力で書く。
- テストの文言の言語は、1 つのファイルの中で揃える。

### 実行の注意

- Chromium が無い環境では、先に `npx playwright install chromium` を流す。
- E2E はポート 4173 の開発サーバーを共用するので、別のターミナルの `--ui` / `--headed` と同時に流さない。

### カバレッジ

- 計測だけを行い、数値の目標とゲートは置かない。

## CI

- PR と `main` への push で、`ci.yml` が lint・書式・typecheck・test・build・E2E を流し、失敗した変更はマージしない。
- 型定義が 1 ファイルで、相対 import を含まないことを確かめる。
- MapLibre の対応範囲の下限（5.0.0）でも、typecheck・test・build・E2E を流す。
- `npm audit` は、本番の依存だけを high 以上で失敗させる。

## コミット前のフック

- 未定義。
