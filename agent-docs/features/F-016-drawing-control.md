# F-016 描画の外部制御 API

## 責務

- 描画中の下書きを、ジェスチャーに頼らず API から確定・破棄できるようにする。

## 振る舞い

- 対象は、ポリゴン・ライン・矩形・角度付き矩形の描画と、切り抜き（F-025）・境界の置き換え（F-026）の作図。
- ポイント描画は下書きを持たないので、対象にしない。

## 受け入れ条件

- `finishDrawing()` を呼ぶと、下書きが確定する。
- 頂点が足りないか、閉じると自己交差するとき、`finishDrawing()` は `false` を返し、何も変わらない。
- `cancelDrawing()` を呼ぶと、下書きが破棄され、モードは変わらない。
- `getDraftVertexCount()` を呼ぶと、下書きの頂点数が返る。
- 下書きの頂点数が変わるたびに、`draftchange` が発火する。

## 所在

- `src/LibreDraw.ts`

## またがる約束

- 下書きを持つモードだけが `DraftCapableMode`（`src/modes/Mode.ts`）を実装し、`src/LibreDraw.ts` は `isDraftCapableMode` で判別して委ねる。
- 1 点戻す規則は各モードの `undoLastVertex()` だけが持ち、ロングプレス・API・中央十字の操作バー（F-028）がこれを呼ぶ。

## 判断

- なし。
