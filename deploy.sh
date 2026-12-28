set -euo pipefail
api="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID"
auth="Authorization: Bearer $CLOUDFLARE_API_TOKEN"
domain=$(curl -fsS -H "$auth" "$api/workers/subdomain" | jq -er '.result.subdomain')
url="https://kanatafolt-asset-vault.$domain.workers.dev"
echo "$url"
if [ -z "$ADMIN_TOKEN" ]; then
  echo "::warning::Set ASSET_VAULT_ADMIN_TOKEN to enable writes"
elif ! [[ "$ADMIN_TOKEN" =~ ^[a-zA-Z0-9_-]{32,128}$ ]]; then
  echo "::error::Use 32-128 URL-safe alphanumeric characters, _ or -"
  exit 1
fi
umask 077
trap 'rm -f "$RUNNER_TEMP/vault.json"' EXIT
node -e 'require("fs").writeFileSync(process.env.RUNNER_TEMP+"/vault.json",JSON.stringify({ADMIN_TOKEN:process.env.ADMIN_TOKEN||"disabled"}))'
unset ADMIN_TOKEN
npx wrangler deploy --secrets-file "$RUNNER_TEMP/vault.json"
echo "export const endpoint = \"$url\";" > docs/config.js
echo "### [$url]($url)" >> "$GITHUB_STEP_SUMMARY"
curl -fsS --retry 6 --retry-all-errors "$url/v1/assets" | jq -e 'type=="array"'
curl -fsS --retry 4 --retry-all-errors "$url/" | grep -q '<title>Asset Vault</title>'
curl -fsS "$url/vault.js" | grep -q 'function imageUrl'
status=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$url/v1/auth")
[[ "$status" == 401 || "$status" == 503 ]]
echo "Anonymous authentication request returned $status"
