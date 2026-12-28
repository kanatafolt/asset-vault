import { endpoint } from "./config.js";
export const base = endpoint || new URL(import.meta.url).origin;
export function imageUrl(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("無効なアセットID");
  return base + "/v1/images/" + id + ".webp";
}
export async function listAssets() {
  const response = await fetch(base + "/v1/assets");
  if (!response.ok)
    throw Error("一覧を取得できません。接続設定を確認してください");
  return response.json();
}
