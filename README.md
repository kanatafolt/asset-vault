# Asset Vault

ブラウザ向けの公開画像ライブラリです。[管理画面と配信 API](https://kanatafolt-asset-vault.kanatafolt-data-gazer.workers.dev/) は同じ Worker で動きます。[GitHub Pages](https://kanatafolt.github.io/asset-vault/) にも同じ管理画面を公開できます。

## 画像を登録する

1. 「管理者ログイン」で Asset Vault 専用トークンを入力します。トークンはページのメモリ内だけに保持します。Cloudflare の API トークンは入力しないでください。
2. 「フォルダ作成」で保存先を用意し、左の一覧から開きます。「すべての画像」から登録するとホームに入ります。
3. 「画像を登録」またはドロップで選択します。プレビューと容量を確認し、必要に応じて名前を編集して「公開して登録」を押します。複数枚は順番に確認します。
4. カードを押すと画像の URL コピー、名前変更、移動、完全削除ができます。フォルダは空のときだけ削除できます。

**画像・表示名・フォルダ構成はすべて公開されます。** 未公開素材や個人情報を含むデータは登録しないでください。原画は手元で保管してください。削除後も配信済みの画像がブラウザキャッシュに最大5分程度残る場合があります。

PNG、JPEG、GIF、BMP、AVIF を [Generic Toolkit の optimizeImage](https://github.com/kanatafolt/generic-toolkit/blob/fe8da0810116816c5e7b2f827e743a995a4b067b/docs/lib/image.js) でブラウザ内変換します。docs/image.js はこの版のコピーです。初期値は長辺1920px、品質80、目標400KiB。目標を超える場合は品質68、長辺1280pxも試します。アニメーションの変換は先頭フレームのみです。変換済み WebP は再圧縮せず送るため、メタデータも残ります。登録上限は変換後1枚10MiBです。

## 他のリポジトリで表示する

「URL をコピー」で取得した文字列をそのまま img の src、CSS、ゲームのローダーに渡せます。R2 の設定や認証は不要です。画像は UUID で識別するため、フォルダや名前を変えても URL は同じです。削除して登録し直すと新しい ID になります。

```html
<img id="portrait" crossorigin="anonymous" alt="キャラクター">
<script type="module">
  import { imageUrl, listAssets } from "https://kanatafolt-asset-vault.kanatafolt-data-gazer.workers.dev/vault.js";

  // 一覧から選ぶ例。固定のキャラクターには imageUrl("保存したUUID") を使えます。
  const items = await listAssets();
  const hero = items.find(item => item.type === "image" && item.name === "hero.webp");
  if (hero) document.querySelector("#portrait").src = imageUrl(hero.id);
</script>
```

- GET /v1/assets は画像とフォルダの配列を返します。各項目には id、type（image または folder）、name、parent（親の ID、ホームは null）、created（Unix ミリ秒）があり、画像には bytes もあります。違うフォルダでは同名を使えます。
- GET または HEAD /v1/images/{id}.webp で画像にアクセスできます。Canvas で使う場合は src の設定前に crossOrigin を anonymous にします。
- 管理用 POST は /v1/auth、upload、folder、rename、move、remove です。管理用トークンを利用側のコードに埋め込まないでください。

## 公開と設定

1. Cloudflare で R2 バケット asset-vault と workers.dev サブドメインを用意します。R2 の直接公開や S3 キーは不要です。Worker は VAULT バインディングでアクセスします。
2. [Actions Secrets](https://github.com/kanatafolt/asset-vault/settings/secrets/actions) に CLOUDFLARE_ACCOUNT_ID、CLOUDFLARE_API_TOKEN（Workers Scripts 編集）、ASSET_VAULT_ADMIN_TOKEN を設定します。管理用の値にはパスワード管理ツールで生成したランダムな英数字48文字などを使います。使用可能なのは英数字、ハイフン、アンダースコアの32〜128文字です。管理用の値が未設定でデプロイすると書き込みを無効化します。
3. [Pages 設定](https://github.com/kanatafolt/asset-vault/settings/pages) の Source で GitHub Actions を選択します。
4. [Deploy Asset Vault](https://github.com/kanatafolt/asset-vault/actions/workflows/deploy.yml) を main から Run workflow で実行します。Secrets 変更時も再実行してください。main への push でも実行されます。Worker を先に公開し、接続先を docs/config.js に設定した成果物を Pages に配布します。Pages が無効でも先に成功した Worker は利用できます。

R2 では vault/v1/images/{id}.webp に実体、vault/v1/catalog.json に管理情報を保存します。既存の他のキーは取り込みません。小規模なライブラリ向けに一覧全体を取得し、更新時には ETag 条件を付けます。競合時は再読み込みしてください。画像と一覧は別々に更新するため、通信障害時は一覧にない画像が残る場合があります。バックアップは両方を対象にしてください。

## 開発

Node.js 24 で npm ci を実行し、.dev.vars にローカル専用の ADMIN_TOKEN を設定して npm run dev を起動します。ローカルの R2 エミュレーターを使います。npm test で API の検証を行います。ブラウザテストは npx playwright install chromium の後、空のローカル環境で TEST_TOKEN に同じ値を設定して npm run browser を実行します。既存の Chromium を使う場合は CHROMIUM_PATH で指定します。
