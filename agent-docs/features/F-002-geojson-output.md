# F-002 GeoJSON 出力

## 責務

- 保存されている全 Feature を GeoJSON で返す。
- 保存先の管理は利用者のアプリが持つ。

## 振る舞い

- 出力は RFC 7946 に準拠した GeoJSON にする。

## 受け入れ条件

- `getFeatures()` を呼ぶと、全 Feature が FeatureCollection で返る。
- 返る Feature には Point・LineString・Polygon のすべてが含まれる。
- 返る各 Feature は、一意の `id` を持つ。

## 所在

- `src/LibreDraw.ts`

## またがる約束

- `id` の採番は、すべての経路が `src/utils/id.ts` の `createFeatureId()` を使う。

## 判断

- `id` は `crypto.randomUUID()` で採番し、無い環境では `crypto.getRandomValues()` で UUID v4 を組む。
  - 採らなかった案: `Math.random` へのフォールバック。
  - 理由: `id` の衝突はストアの同一性の判定と Undo / Redo を壊すので、品質の低い乱数へ静かに落ちるより、参照エラーで気づけるほうがよい。
  - 理由: `crypto.randomUUID()` は Secure Context に限られ、平文 HTTP のオリジンでも動く必要がある。
