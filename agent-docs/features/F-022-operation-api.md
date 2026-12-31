# F-022 Operation API

## 責務

- 編集操作を公開メソッドとして提供し、ツールバー・ポインタ・アプリのコード・AI のどこからも同じ処理を呼べるようにする。
- モードは、ポインタの入力をこの操作の呼び出しに変換する薄い層とする。
- 結果の形は F-021、各操作の幾何の規則は F-011・F-012・F-015・F-018・F-025・F-026 が持つ。

## 振る舞い

- 公開メソッドは、`updateFeature(id, { geometry?, properties? })`・`rotate(id, angleDeg)`・`setback(id, edge, amount)`・`split(id, line)`・`union(ids)`。
- `setback` の第 3 引数は、数値なら距離（メートル）、`{ area }` なら面積（平方メートル）とする。
- `split` の第 2 引数は、`[start, end]`・`{ edge, distance }`・`{ edge, area }` のどれかとする。
- 辺と頂点の参照は `{ ring?: number; index: number }` とし、`ring` を省くと外輪を指す。
- 入出力は JSON にできる値とし、DOM と Pointer のイベントに依存しない。
- 参照実装として `examples/mcp` を同梱し、MCP に固有の処理はライブラリに入れない。

## 受け入れ条件

- どの操作も、1 回の呼び出しで、検証・履歴の 1 ステップ・イベントの発火まで完結する。
- `updateFeature()` に種別の違うジオメトリか自己交差するジオメトリを渡すと、失敗が返り、Feature は変わらない。
- `updateFeature()` が成功すると、`update` が発火する。
- 辺を指定した `split()` を LineString か Point に呼ぶと、`not-polygon` が返る。
- 距離が有限の正の数でないと `invalid-distance`、面積が有限の正の数でないと `invalid-area` が返る。
- `distance` と `area` の両方があるか、どちらも無いと、`invalid-amount` が返る。
- 引数の誤りでは、`*failed` イベントは発火しない。

## 所在

- `src/operations/`

## またがる約束

- 公開メソッドとモードの確定は、同じ操作の関数を呼ぶ。
- 操作は、判定をすべて済ませてからストアに書く。
  - 失敗したとき、ストア・履歴・イベントの購読者のどれも変わらないようにするため。
- 操作は描画せず、再描画と選択の同期は、呼び出した側（`src/LibreDraw.ts` とモード）が行う。
- 操作の結果は `src/validation/geojson.ts` の検証に通してから保存する。
- `examples/mcp` の依存は `examples/mcp/package.json` に閉じる。

## 判断

- `updateFeature()` の `properties` は置き換えにする。
  - 採らなかった案: マージする。
  - 理由: キーを消す操作を表せない。
- 引数の誤りは戻り値だけで返し、`*failed` イベントを発火しない。
  - 採らなかった案: イベントでも通知する。
  - 理由: 引数の誤りは API からしか起こらず、呼び出した側が戻り値で受け取れば足りる。
