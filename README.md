# AtCoder ユーザースクリプト

AtCoder を少し便利にする [Tampermonkey](https://www.tampermonkey.net/) 用のスクリプト集です。

*Tampermonkey userscripts for AtCoder: solver counts on task lists (plus an alert on ABC task pages when a later problem has more solvers), and substring / subsequence highlighting in problem statements.*

| スクリプト | できること | インストール |
| --- | --- | --- |
| [AtCoder 正解者数表示](#atcoder-正解者数表示) | 問題一覧と各問題のページに正解者数 / 提出者数を出します。ABC の問題ページでは、後ろの問題の方が解かれていれば知らせます | [Greasy Fork](https://greasyfork.org/ja/scripts/607462) / [GitHub](https://github.com/hal-mat/atcoder-userscripts/raw/main/atcoder-solver-count.user.js) |
| [AtCoder 部分列・部分文字列ハイライト](#atcoder-部分列部分文字列ハイライト) | 問題文の「部分文字列」「部分列」などを色分けして、読み違いを防ぎます | [Greasy Fork](https://greasyfork.org/ja/scripts/607463) / [GitHub](https://github.com/hal-mat/atcoder-userscripts/raw/main/atcoder-sequence-highlight.user.js) |

## 導入

1. ブラウザーに [Tampermonkey](https://www.tampermonkey.net/) を入れます。
2. 上の表の「Greasy Fork」を開いて「スクリプトをインストール」を押すか、「GitHub」を開きます。Tampermonkey のインストール画面が出たら「インストール」を押します。
3. Chrome / Edge では、拡張機能の詳細画面で「ユーザースクリプトを許可」をオンにします。ブラウザーのバージョンによって設定の場所が違うので、[Tampermonkey の案内](https://www.tampermonkey.net/faq.php#Q209)を確認してください。

新しい版が出ると、Tampermonkey が自動で確認して更新します。Greasy Fork から入れた場合は Greasy Fork から、GitHub から入れた場合は GitHub から更新されます。どちらも同じスクリプトですが、Greasy Fork への反映は少し遅れることがあります。

## AtCoder 正解者数表示

![問題一覧に正解者数の列が出た画面](solver-count-preview.png)

### 問題一覧

- 問題名の右に「正解者数」の列を出します。`9708 / 9902` は「正解者数 / 提出者数」です。
- 数え方は、公式順位表の下にある「正解者数 / 提出者数」と同じです。コンテスト時間外の提出は含みません。
- セルの背景の緑の帯は、1回以上提出した参加者のうち、その問題に正解した人の割合です。マウスを重ねると詳しい数が出ます。
- 開催中は、公式順位表の自動更新と同じ 80〜100 秒ごとに取り直します。見出しの ↻ で手動でも取り直せます。
- 順位表を見るには AtCoder へのログインが必要です。ログインしていないと、見出しに「要ログイン」と出ます。
- 順位表のないコンテスト（常設コンテストなど）では列を出しません。
- 英語表示（`?lang=en`）にも対応しています。

### 問題ページ

![問題ページに正解者数が出た画面](task-count-preview.png)

- 「実行時間制限: 2 sec / メモリ制限: 1024 MiB」の行に続けて、その問題の正解者数 / 提出者数を出します。マウスを重ねると詳しい数が出ます。
- 数え方、開催中の自動更新、↻、ログインや順位表のないコンテストの扱いは、問題一覧と同じです。
- 問題一覧や別のタブで取得した集計を使い回すので、問題を行き来しても順位表を取り直しすぎません。

### 後ろの問題の方が解かれていれば知らせる（ABC の B 問題以降）

後ろの問題の方が正解者が多いと、`alert` で知らせます。

- 後ろの問題の正解者数が今の問題より多い → easier
- 今の問題の正解者数が、後ろの問題の正解者数の 9/8 倍未満 → about as difficult

```text
Problems D, Ex may be easier than this one!
Problem E may be about as difficult as this one.

This Problem (C) AC: 3000
D AC: 3626
E AC: 2700
Ex AC: 5000
```

- 4問・6問・7問・8問の回や、最後の問題が Ex の回にも対応しています。
- 開催中は約 8.7 分ごとに確かめ直します。終わったコンテストでは、ページを開いたときに1回だけ確かめます。
- A 問題は、B とほぼ同数になりやすく毎回知らせてしまうので、対象外にしています。

### 設定

スクリプト冒頭の定数で変えられます。

| 定数 | 既定値 | 内容 |
| --- | --- | --- |
| `AUTO_REFRESH` | `true` | 開催中に正解者数を自動で取り直す |
| `TASK_COUNT` | `true` | 問題ページに正解者数を出す |
| `NEXT_HINT` | `true` | 後ろの問題の方が解かれていれば知らせる |
| `NEXT_HINT_CONTESTS` | `/^abc/` | 知らせるコンテスト。ARC も含めるなら `/^(abc\|arc)/` |
| `NEXT_HINT_SKIP` | `['A']` | 知らせない問題 |
| `NEXT_HINT_INTERVAL` | `1 << 19` | 開催中に確かめ直す間隔（ミリ秒、約 8.7 分） |

書き換えても、Tampermonkey が新しい版に更新すると元に戻ります。書き換えたまま使うときは、Tampermonkey のスクリプト設定で自動更新を切ってください。

### 順位表への負荷

順位表の JSON は ABC で約 10MB あり、続けて取ると AtCoder から 429 が返ります。このスクリプトは集計結果だけをブラウザーに保存して、問題一覧・問題ページ・別のタブで使い回します。開催中でも、取り直すのは公式順位表の自動更新と同じ間隔までです。

### 由来

- 問題一覧の正解者数は、tatsumack さんの Chrome 拡張「[AtCoder ACer](https://github.com/tatsumack/atcoder-acer)」（2018 年公開、現在は更新されていません）の機能を参考に作り直したものです。
- 問題ページの通知は、作者の Chrome 拡張「[HalMatAtcoderExtension](https://github.com/hal-mat/hal-mat-atcoder-extension)」を移植したものです。

## AtCoder 部分列・部分文字列ハイライト

AtCoder の問題ページで、部分文字列・部分列と日英の関連表記を強調します。連続した区間を表す用語は、オレンジ基調の玉虫色で動く「ゲーミング文字列」になります。

![ゲーミング文字列のプレビュー](gaming-preview.gif)

インストール後に [ABC477 C](https://atcoder.jp/contests/abc477/tasks/abc477_c?lang=ja) を開き、本文の「部分文字列」にオレンジ基調の玉虫色が流れ、問題文の上に「ゲーミング文字列：連続した区間？ 途中を飛ばしてもよい？」という説明枠が出れば動作しています。英語表示に切り替えると `substring` も強調されます。

### 表示

| 表示 | 対象の例 | 通常の意味 |
| --- | --- | --- |
| オレンジ基調の玉虫色・発光・実線 | 部分文字列、部分配列、連続部分列、連続した部分列、連続する部分列、substring(s)、subarray(s)、contiguous subsequence(s) | 連続した区間。途中を飛ばさない |
| 青・破線 | 部分列、subsequence(s) | 順序を保って選ぶ。途中を飛ばしてもよい。連続していてもよい |
| 紫・点線 | 非連続部分列、連続でない部分列、non-contiguous subsequence(s)、not necessarily contiguous subsequence(s) | 否定や連続性の条件を確認 |

英語は大文字・小文字、単数・複数、`sub-sequence` などの表記差に対応します。マウスを重ねると補足を表示します。色以外にも下線の形を変えています。

連続した区間の背景はオレンジを中心に、金・ピンク・紫・シアンが約 2.4 秒周期で流れます。OS・ブラウザーの「動きを減らす」が有効でも、このハイライトは動きます。部分列の青い破線と、否定などの確認を促す紫の点線は動きません。

`abcde` から `bcd` を取り出すと部分文字列かつ部分列です。`ace` は部分列ですが部分文字列ではありません。

- [gaming-preview.gif](gaming-preview.gif)：960 × 540、40 フレーム、2.4 秒でループする配色・動きの見本です。AtCoder 実画面の録画ではありません。
- [gaming-preview.html](gaming-preview.html)：同じフォルダーのユーザースクリプトを読み込む表示デモです。ダウンロードしてブラウザーで開くと、実際の CSS アニメーションを試せます。

### 動きの速さを変える

スクリプト内の CSS にある `--ac-gaming-speed: 2.4s;` を編集します。たとえば `4s` にするとゆっくり、`1.5s` にすると速く流れます。書き換えたまま使うときは、Tampermonkey のスクリプト設定で自動更新を切ってください。

### 対象と仕組み

- `https://atcoder.jp/contests/*/tasks/*` の通常の問題ページが対象です。
- `#task-statement` / `.task-statement` 内の日英の問題文を走査します。
- テキストの該当箇所だけを `mark` 要素で囲みます。問題本文を `innerHTML` で置換しません。
- `連続<strong>部分列</strong>` のように装飾タグをまたぐ表記もまとめて判定します。段落・表のセル・数式の境界はまたぎません。
- 数式、`var`、コード、入出力例の `pre`、編集欄は対象外です。
- 問題文内の後からの変更は `MutationObserver` で再走査します。自分自身の装飾による無限ループを防いでいます。
- 外部ライブラリ、追加通信、データ保存、GM API は使用しません。

### 用語を増やす

スクリプト冒頭の `RULES` を編集します。`kind` は `contiguous`、`subsequence`、`check` のいずれか、`pattern` は `gi` フラグ付きの正規表現です。

否定を含む表記を先に置き、その後に連続部分列などの長い表記、最後に単独の用語を置いてください。追加条件が不明な関連語には `check` を使えます。

このスクリプトは語句の検出であり、文章全体の意味の判定はしません。たとえば「部分文字列ではない」に含まれる「部分文字列」もオレンジ基調の玉虫色になります。色だけで条件を決めず、問題での定義を確認してください。

任意の言い換え、画像内の文字、数式内の用語は検出できません。`prefix` / `suffix`（接頭辞 / 接尾辞）、`subset`（部分集合）、`segment`、`range` は異なる意味や広い用途を持つため、初期辞書には含めていません。

### 参照

- [ABC477 C — Range Search Query](https://atcoder.jp/contests/abc477/tasks/abc477_c?lang=ja)
- [AtCoder 競技プログラミング基本用語集](https://info.atcoder.jp/entry/algorithm_lectures/basic_terms)

## ライセンス

[Apache License 2.0](LICENSE)
