# lanapp-auth-pages

Lanpraqueの公開認証ページ。既存の登録確認・認証コールバックのURLは維持します。

## WordMemorizzのOAuth接続画面

- `/login/`: アプリと同じSupabaseアカウントでログイン。
- `/oauth/consent/`: 接続元、アカウント、要求スコープを確認して許可・拒否。
- `/confirmed/oauth/consent/`: 現在のSupabase Site URLを維持するための同じ許可画面。

公開先: `https://cestmag.github.io/lanapp-auth-pages/`

ブラウザ用のSupabase SDKは固定バージョンをバンドルし、`assets/auth.js`をGitHub Pagesに配信します。Node.jsは開発時だけ必要です。

```sh
npm ci
npm run build
npm test
```

テストはローカルのChromeを利用し、Supabase Authの通信をモックします。実ユーザーのログインやDB操作は行いません。

## 公開時の設定

1. `assets/auth-config.json`の`publishableKey`にブラウザ公開用の`sb_publishable_`キー、`allowedClientIds`に事前登録したChatGPT用OAuthクライアントのIDを設定します。`allowedCallbackUrls`にはその接続の正確なCallback URLを設定します。
2. `connectionReady`は共有バックエンドの権限制御を適用・検証するまでfalseにします。キー・Client IDを設定しても、このフラグがtrueになるまでログインや許可処理を開始しません。
2. Callback originは`https://chatgpt.com`のみ許可しています。ChatGPTの登録画面に別originが表示された場合、実際のURLを確認して設定とテストを更新してください。
3. Supabaseの現在のSite URL `https://cestmag.github.io/lanapp-auth-pages/confirmed/`は変更しません。
4. OAuth ServerのAuthorization Pathを`/oauth/consent/`に設定します。Supabase Authの実装はSite URL末尾の`/`を除去してこのパスを連結するため、`https://cestmag.github.io/lanapp-auth-pages/confirmed/oauth/consent/`へ遷移します。
5. Dynamic Client Registrationは、最初のChatGPT個別接続テストでは無効のままにします。
6. OAuthの連携権限をDBのRLSとMCP側の検証で制限してから、Client IDを有効化します。画面に説明を表示するだけでは権限制限になりません。

`publishableKey`はブラウザ公開用のキーです。新形式のキーを管理画面で作成して設定してください。既存のlegacy anonキーを無効化する必要はありません。service roleキー、client secret、ユーザーのパスワードはこのリポジトリに保存しません。

ブラウザのログインセッションは専用キーの`sessionStorage`に保存します。「別のアカウントでログイン」はそのWebセッションだけをサインアウトし、Androidアプリのセッションを一括失効させません。

最初のWeb画面公開だけではMCP連携は完了しません。OAuth Server、OAuthクライアント、認証付きEdge Function、DBの権限設定、その後の実アカウントによる通しテストが必要です。
