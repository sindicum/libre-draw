# F-026 Reshape

## 責務

- Polygon の外輪の一部を、新しく描いたラインで置き換える。
- LineString は対象にしない。

## 振る舞い

- 元の `id` を保ち、1 つの図形を 1 つに置き換える。
- モード名は `'reshape'`、ツールバーのボタンは `controls.reshape`。

## 受け入れ条件

- `reshape` モードで対象を選び、ラインを描くと、外輪の一部がラインに置き換わる。
- `reshape(id, line)` を呼ぶと、外輪の一部がラインに置き換わる。
- ラインが外輪とちょうど 2 点で交わり、その間が対象の内側を通ると、領域が削られる。
- ラインが外輪とちょうど 2 点で交わり、その間が対象の外側を通ると、領域が足される。
- 対象の穴は保たれる。
- 交点が 2 つでないとき、`reshapefailed` が発火し、対象は変わらない。
- 結果で穴が外輪の外に出るとき、`reshapefailed` が発火し、対象は変わらない。
- 成功すると、`reshape` が発火し、Undo 1 回で元に戻る。

## 所在

- `src/operations/reshape.ts`
- `src/modes/ReshapeMode.ts`

## またがる約束

- ラインの作図は、`ReshapeMode` が内部に持つ `DrawLineMode`（F-001c）に委ねる。
- Undo / Redo では、`reshape` ではなく `update` を発火する。

## 判断

- なし。
