# 技術仕様書

## 技術選定

実際のバージョンの正本は `package.json` と `package-lock.json`。

### 実行時の依存

- **MapLibre GL JS**: 描画の土台で、peerDependency として利用者が用意する。
  - 範囲は API の互換性だけで決め、直前のメジャーと現行のメジャーを対象にする。
  - 上限は、次のメジャーを検証してから広げる。
  - MapLibre の脆弱性を理由に下限を上げない（利用者が自分の `npm audit` で見るものであるため）。
  - v6 では、バンドラを使う利用側が `setWorkerUrl()` を呼ぶ必要があり、ライブラリは関与しない。
- **Turf**: 必要なサブモジュールだけを個別に依存に入れる（バンドルサイズを抑えるため）。
  - 統合（`@turf/union`）と切り抜き（`@turf/difference`）は、同じ演算エンジンをバンドルの中で共有する。
  - 統合を Turf に任せるのは、共有辺と接する頂点の退化した場合を扱え、自前の境界の走査を書かずに済むため。
  - 面積を `@turf/area` に任せるのは、球面の多角形の計算を自前で書かないため。

### 開発の道具

- **vite-plugin-dts**: 公開する型を `dist/index.d.ts` 1 ファイルにまとめる。
  - 相対 import が残ると、利用者の `moduleResolution` が `node16` / `nodenext` のとき型を解決できないため。
- **Playwright**: Chromium だけで流す。
  - タッチのエミュレーションと CDP を標準で持ち、happy-dom で再現できない入力層を確かめられるため。
- **mermaid**: 11 系に留める（docs で使う `vitepress-plugin-mermaid` の peer の範囲に合わせるため）。
- **examples/mcp の依存**: ルートの `package.json` に入れない（ライブラリの利用者に AI プロトコルの依存を持ち込まないため）。

### 更新の方針

- セキュリティパッチは、すぐに適用する。
- メジャーの更新は、影響を調べてから計画して適用する。
- MapLibre の対応範囲を変える前に、`examples/basic`・統合テスト・E2E で確かめる。
- MapLibre の対応範囲の変更は、破壊的変更として扱う。

## 層と依存の向き

| 層                              | 責務                                                                                     | 依存してよい先                                                                                      |
| ------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `src/LibreDraw.ts`              | 公開 API の唯一の入口で、内部モジュールの生成・配線・破棄と `ModeContext` の実装を持つ。 | すべての層                                                                                          |
| `src/core/`                     | モードの管理・Feature の保持・履歴・イベントの配信・共通の選択を持つ。                   | `types/`・`utils/featureSnapshot`・`utils/id`・`modes/Mode.ts`（型だけ）                            |
| `src/modes/`                    | モードごとの入力の解釈と状態の遷移を持つ。                                               | `core/ModeContext`（型だけ）・`operations/`・`utils/`・`validation/`・`types/`・`input/gestures.ts` |
| `src/operations/`               | 幾何計算・検証・ストアの更新・履歴・イベントを 1 つの関数で完結する編集操作を持つ。      | `utils/`・`validation/`・`types/`                                                                   |
| `src/input/`                    | マウス・タッチ・キーボードのイベントの正規化と、ジェスチャーの検出を持つ。               | `modes/Mode.ts`（型だけ）・`types/`・MapLibre                                                       |
| `src/rendering/`                | MapLibre の Source と Layer の管理と、渡された座標列の描画を持つ。                       | `types/`・MapLibre                                                                                  |
| `src/ui/`                       | ツールバーと中央十字の DOM の生成と、状態の表示を持つ。                                  | `types/`・MapLibre のコントロールコンテナ                                                           |
| `src/utils/`・`src/validation/` | 副作用の無い純粋な関数を持つ。                                                           | `types/`・Turf                                                                                      |
| `src/types/`                    | 共有する型と `Action` を持つ。                                                           | `utils/featureSnapshot`                                                                             |

- モードは、`ModeContext` を通してだけ外に触れる。
  - モードがレンダリングに依存すると、モードのテストに地図が要るため。
- 操作は、`OperationContext` を通してだけストア・履歴・イベントに触れ、描画しない。
- 入力層とレンダリング層は、ジオメトリの意味を判断しない。
- UI 層は、渡されたコールバックだけを知る。

## 機能をまたぐ構成

- 利用者の入力は、入力層が正規化して現在のモードに渡し、モードが `ModeContext` を通してストア・履歴・イベント・描画に反映する。
- Undo / Redo とツールバーの操作は、モードを通さず、ファサードから行う。
- モードは、必要な地図の操作（`dragPan`・`doubleClickZoom`・`boxZoom`）を `mapInteractions()` で宣言し、ファサードが遷移のときに適用する。
- ストアを変える公開メソッドと Undo / Redo は、ストアを読む前に、ファサードが現在のモードの `cancelInteraction()` を呼んで、進行中の操作を中断する。
  - 関わる Feature だけを判定して中断する案は、無関係な Feature の変更のあとに、ドラッグ中の図形がプレビューのまま履歴なしで残る経路を塞ぎきれないため採らなかった。

## データモデル

- `LibreDrawFeature` は、一意の `id` を持つ GeoJSON の Feature で、ジオメトリは Point・LineString・Polygon のどれか。
- `FeatureStore` は、`id` をキーに Feature を保持する。
- `HistoryManager` は、`Action` を Undo と Redo のスタックに保持する。
- `Action` は、変更の前後の Feature の写しを持ち、適用と取り消しを自分で行う。
- Feature と履歴はメモリにだけ持ち、永続化しない。

### 制約と守る場所

- Feature は不変として扱い、変更は新しいオブジェクトで行う（`src/utils/geometry.ts`）。
- `Action` は Feature を深いコピーで取り込む（`src/types/features.ts`）。
- ストアに入る Feature は、不変条件を満たす（`src/validation/geojson.ts`）。
- `Action` は `types/` に置いた最小のインターフェースにだけ依存し、`core/` を import しない（`src/types/features.ts`）。
- ジオメトリの種別による分岐は、モードと `utils/` の関数の選択で行い、ストアと履歴は種別を意識しない。
- 履歴は `historyLimit`（既定 100）を超えると、古いものから捨てる（`src/core/HistoryManager.ts`）。

## 判断

- モードの登録や継承は公開しない。
  - 採らなかった案: `registerMode` の公開。
  - 理由: `ModeContext` と内部の構造が公開の契約になる。
