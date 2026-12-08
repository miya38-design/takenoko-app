# タケノコ買取受付アプリ

タケノコ買取の受付・集計・履歴管理を行う Web アプリです（スマホ・タブレット・PC 対応）。
元の Excel マクロ「タケノコの受付表」と `タケノコ受付アプリ_指示書v2.docx` の仕様にもとづいています。

## 画面
| タブ | 内容 |
|---|---|
| 📝 受付入力 | 氏名（候補表示）、規格を選んで重量を1回ずつ追加（1規格20回まで）、支払額（10円切り上げ）の自動計算 |
| 📋 受付一覧 | 当日の受付の確認・編集・削除、件数・重量・合計・残金 |
| 📊 集計・確定 | 納品書、LINE報告テキスト、納品書の印刷/PDF保存、本日分の確定（残金を翌日に引き継ぎ） |
| 📈 履歴 | 日別/週別(ISO週)/月別/年別の集計、明細の確認と修正、CSV（集計・全明細）、印刷/PDF、LINE用テキスト |
| ⚙️ 設定 | 受付日・単価、前日残金、氏名マスタ、全データのバックアップ（JSON） |

## データの保存先
- `firebase-config.js` に設定があれば **Firebase Firestore**（複数端末で共有・リアルタイム反映・圏外でも入力可能で再接続時に送信）
- なければ **この端末のブラウザ（localStorage）だけ**に保存

Firestore の保存場所は旧版と同じです（`cfg/main`, `records/main`, `names/main`, `history/{日付}`）。
旧版で保存したデータはそのまま読み込めます（当日受付は初回読み込み時に新形式へ自動変換）。

## ローカルで動かす
```
cp firebase-config.example.js firebase-config.js   # Firestore を使う場合のみ。値を書き換える
npx serve .                                         # または index.html を直接ブラウザで開く
```

テスト（金額計算・集計）：
```
node tests/calc.test.js
```

## デプロイ
`main` に push すると GitHub Actions がテストを実行し、GitHub Pages に公開します。
Firebase の設定値はリポジトリの Secrets（`FIREBASE_API_KEY` ほか）から `firebase-config.js` を生成します。

## ファイル構成
```
index.html
css/style.css
js/calc.js     金額・重量・期間の計算（画面に依存しない）
js/store.js    データ保存（Firestore / localStorage）
js/report.js   LINEテキスト・CSV・印刷
js/app.js      画面
tests/calc.test.js
firestore.rules
```

## 注意
- `firestore.rules` は誰でも読み書きできる設定です。Web アプリの Firebase 設定値は公開ページから誰でも見られるため、
  URL を知っている人はデータを読み書きできます。Firebase Authentication を導入してルールを制限することを推奨します。

## ライセンス
Private use only.
