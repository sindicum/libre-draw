# F-021 構造化された操作結果

## 責務

- 操作の成否と影響を受けた Feature を、機械で判定できる構造で返す。
- 操作そのものは F-022、GeoJSON の読み込みは F-003 が持つ。

## 振る舞い

- 操作 API の戻り値は、`{ ok: true, created, updated, deleted }` と `{ ok: false, reason }` の判別可能な union にする。
- `addFeatures()` は、全件を止めるための原子性のオプションを持たない。
- `origin` は、ポインタ・ツールバー・キーボードからの操作を `'user'`、公開メソッドからの操作を `'api'` とし、Undo / Redo は呼び出しの経路に従う。

## 受け入れ条件

- 操作に失敗しても、例外はスローされず、`{ ok: false, reason }` が返る。
- 操作に失敗すると、`*failed` イベントも発火する。
- `addFeatures(features)` を呼ぶと、Feature ごとに `{ id, valid, reason? }` の結果が配列で返る。
- `addFeatures(features)` に不正な Feature が混ざると、有効な Feature だけが、1 つの履歴のステップで追加される。
- `addFeatures(features)` にどんな入力を渡しても、例外はスローされない。
- `validateFeature(feature)` を呼ぶと、追加せずに検証の結果だけが返る。

## 所在

- `src/types/operations.ts`

## またがる約束

- 失敗の `reason` は常にコードで、文言は `message` に置き、`message` の文言は API の契約に含めない。
- 検証に由来するコードは `src/validation/geojson.ts` が付け、呼び出す側は文字列を作らずに渡す。
- 例外と戻り値の境界の利用者向けの表は `docs/guide/programmatic-api.md` にあり、境界を変えたら同期する。

## 判断

- `LibreDrawError` をスローするのはインスタンスの誤用だけにし、渡したデータに関することは戻り値で返す。
  - 採らなかった案: メソッドごとの慣習で決める。
  - 理由: 同じ「`id` が無い」が例外・失敗コード・`undefined` に分かれ、AI / MCP などの呼び出し側が差を吸収することになる。
- `addFeatures()` は、Feature ごとの結果だけを返す。
  - 採らなかった案: 例外で全件を止める案は、例外と戻り値の境界が崩れる。
  - 採らなかった案: 全件を止めたことを戻り値で表す案は、`valid: true` なのに追加されていない結果ができる。
- 失敗の理由の型は、既知の値に `(string & {})` を加えた開いた型にする。
  - 採らなかった案: 閉じた union は、値の増減で利用者の網羅的な `switch` がコンパイルできなくなる。
  - 採らなかった案: `string` との合併は、既知の値が補完に出なくなる。
