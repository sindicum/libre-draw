# F-003 GeoJSON 入力

## 責務

- GeoJSON を読み込み、既存の Feature の置換か追加をする。
- 追加せずに検証だけをする `validateFeature()` と、結果の形は F-021 が持つ。

## 振る舞い

- Point・LineString・Polygon を受け付ける。
- `setFeatures()` は履歴をリセットする。

## 受け入れ条件

- `setFeatures(geojson)` を呼ぶと、既存の Feature が、渡した FeatureCollection の Feature に置き換わる。
- `addFeatures()` を呼ぶと、既存の Feature を残したまま追加される。
- `addFeatures()` で複数の Feature を追加したあと `undo()` を 1 回呼ぶと、その呼び出しで追加した Feature がまとめて消える。
- `addFeatures()` で追加した Feature ごとに `create` が発火し、ツールバーの Undo / Redo の状態が更新される。
- `setFeatures()` に不正な GeoJSON を渡すと、`{ ok: false, reason: 'invalid-geojson' }` が返り、既存の Feature は変わらない。

## 所在

- `src/LibreDraw.ts`

## またがる約束

- 入力の検証は `src/validation/geojson.ts` が行い、内部の処理は検証済みの形を前提にする。
- `setFeatures()` は全件を検証してから置き換え、置き換えられる Feature の `create` と `delete` は発火しない。

## 判断

- なし。
