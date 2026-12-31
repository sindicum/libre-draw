# F-020 キーボードショートカット

## 責務

- ツールバーを使わずに Undo / Redo を実行できるようにする。
- 取り消しとやり直しの処理は F-005 が持ち、ここは `undo()` / `redo()` 相当を呼ぶだけにする。

## 振る舞い

- 既定で有効とし、`toolbar: false` でも有効にする。
- 各モードの Escape の意味は変えず、ショートカットの一覧として docs に載せる。
- Cmd+Y は割り当てず、ブラウザに任せる。

## 受け入れ条件

- Ctrl+Z か Cmd+Z を押すと、Undo される。
- Ctrl+Shift+Z、Cmd+Shift+Z、Ctrl+Y のどれかを押すと、Redo される。
- `input`・`textarea`・`contenteditable` にフォーカスがある間は、反応しない。
- `keyboard: false` か `keyboard: { undoRedo: false }` を指定すると、反応しない。

## 所在

- `src/input/KeyboardInput.ts`

## またがる約束

- 取り消すものが無いときは `preventDefault` を呼ばず、ホストのページにキーを渡す。
- `keyboard: false` でも、モードへの Escape と Delete は届く。

## 判断

- キーは地図のコンテナで受け取る。
  - 採らなかった案: `document` で受け取る。
  - 理由: ページのほかの部品（ホストの Undo や別のエディタ）と競合する。
