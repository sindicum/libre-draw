# F-004 イベント通知

## 責務

- Feature・選択・モード・履歴の変化と、操作の失敗を利用者に通知する。
- イベントの一覧と payload の正本は `src/types/events.ts` の `LibreDrawEventMap`。

## 振る舞い

- Feature の変化は `create`・`update`・`delete` で通知し、ジオメトリの種別を問わない。
- 操作の成功と失敗は、`split` / `splitfailed`、`setback` / `setbackfailed`、`union` / `unionfailed`、`cut` / `cutfailed`、`reshape` / `reshapefailed` で通知する。
- 回転の確定は `rotate`、選択の変更は `selectionchange`、モードの切替は `modechange` で通知する。
- 下書きの頂点数の変化は `draftchange`、履歴の変化は `historychange`、受け付けなかった編集は `editrejected` で通知する。

## 受け入れ条件

- `on(eventName, callback)` で登録すると、そのイベントで `callback` が呼ばれる。
- `off(eventName, callback)` で解除すると、そのイベントで `callback` が呼ばれなくなる。
- Undo / Redo で Feature が変わると、その変化に対応するイベントが発火する。
- `selectionchange` の payload は、選択されている Feature の `id` の配列を持つ。
- すべてのイベントの payload は、`origin`（`'api'` か `'user'`）を持つ。

## 所在

- `src/core/EventBus.ts`

## またがる約束

- Feature を含む payload は、発火する側（ファサード・モード・操作）が深いコピーを渡す。
- `origin` は変更の種類ではなく呼び出しの経路で決まる。
  - `src/LibreDraw.ts` が公開メソッドの実行中だけ `'api'` に切り替え、`EventBus` が発火時に付ける。
  - ツールバーとショートカットは、公開メソッドではなく内部の関数を呼ぶ（`'user'` にするため）。
- イベントを足すときは、`docs/api/events.md`・`docs/api/index.md`・`README.md`・`README.ja.md`・`examples/mcp/page/log-panel.ts` も同期する。

## 判断

- `origin` は `EventBus` が付ける。
  - 採らなかった案: 発火する箇所ごとに引数で渡す。
  - 理由: 多くの箇所に同じ判断が複製され、公開メソッドからモードを経由して発火する `create` などで値が合わなくなる。
- 受け付けなかった編集は、`editrejected` 1 つに `action` と `reason` を載せて通知する。
  - 採らなかった案: 操作ごとに別のイベントを置く。
  - 理由: 拒否の種類が増えるたびに、利用者の購読先が増える。
