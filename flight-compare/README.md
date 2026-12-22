# 航空券くらべ

海外航空券の運賃を総額で比べる、自分専用のスマホ用 Web アプリ。

## できること

- 便の検索（往復・片道）、帰りの便と予約先の比較
- 1か月分の日付別最安値カレンダー
- 航空会社ごとに登録した預け荷物代を足した総額での比較
- 予算と時期からの行き先探し
- 値下がりの見張り（毎朝7時ごろに確認、価格の記録、スマホへの通知）

## しくみ

| 場所 | 役割 |
| --- | --- |
| `src/index.js` | API の入口、入力の検査、合言葉 |
| `src/serpapi.js` | 運賃の取得元（SerpApi）。乗り換えるときはここだけ差し替える |
| `src/store.js` | 保存（Cloudflare D1）、検索回数の上限 |
| `src/watch.js` / `src/push.js` | 見張りと通知 |
| `public/` | 画面 |

- 検索回数は直近31日で数え、`SEARCH_LIMIT`（230回）で止める。SerpApi の無料枠は月250回。
- 見張りに使えるのは31日あたり150回まで。
- 荷物代はブラウザに、見張りと価格の記録は D1 に保存する。

## 公開のしかた（Cloudflare Workers）

1. Cloudflare の Workers で、このリポジトリを Git 連携で取り込む。ルートディレクトリは `flight-compare`、デプロイコマンドは `npx wrangler deploy`。
2. D1 データベースは初回デプロイ時に自動で作られる。表は最初のアクセスで作られる。
3. 作成した Worker の設定で、次の2つを「シークレット」として登録する。リポジトリには書かない。
   - `SERPAPI_KEY`: SerpApi のキー
   - `APP_PASSCODE`: アプリを開く合言葉（8文字以上）
4. iPhone で通知を使うには、Safari の共有ボタンから「ホーム画面に追加」し、そのアイコンから開いて「見張り」で通知を許可する。

## 手元で動かす

`.dev.vars` に `SERPAPI_KEY=...` と `APP_PASSCODE=...` を書き、`npm install` のあと `npm run dev`。テストは `npm test`（検索枠は使わない）。

## 見本（アーティファクト）

`node scripts/preview.mjs` で `preview/dist/` に見本を作る。画面のコードは `public/` と同じで、運賃だけ保存した応答（`preview/data.json`）を返す。見た目の調整は `public/` を直してから作り直す。
