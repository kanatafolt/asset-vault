const indexKey = "vault/v1/catalog.json";
const key = (id) => "vault/v1/images/" + id + ".webp";
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const json = (data, status = 200) => Response.json(data, { headers, status });
function check(ok, message, status = 400) {
  if (!ok) throw json({ error: message }, status);
}
async function catalog(bucket) {
  const entry = await bucket.get(indexKey);
  return { items: entry ? await entry.json() : [], etag: entry?.etag };
}
function validate(items, item) {
  check(typeof item.name === "string", "名前が必要です");
  item.name = item.name.trim().normalize();
  check(
    item.name.length &&
      item.name.length <= 120 &&
      !/[\\/\x00-\x1f]/.test(item.name) &&
      ![".", ".."].includes(item.name),
    "名前はスラッシュを含めず120文字以内にしてください",
  );
  check(
    !items.some(
      (x) =>
        x.id !== item.id && x.parent === item.parent && x.name === item.name,
    ),
    "同じ場所に同名の項目があります",
    409,
  );
  let parent = item.parent;
  while (parent !== null) {
    const folder = items.find((x) => x.id === parent && x.type === "folder");
    check(folder && folder.id !== item.id, "移動先が無効です");
    parent = folder.parent;
  }
}
async function write(request, bucket, action, url) {
  const { items, etag } = await catalog(bucket);
  let added, removed;
  if (action === "upload") {
    check(
      request.headers.get("Content-Type") === "image/webp",
      "WebP のみ登録できます",
    );
    const length = Number(request.headers.get("Content-Length"));
    check(
      length > 0 && length <= 10 * 1024 * 1024,
      "画像は10 MiB までです",
      413,
    );
    const bytes = await request.arrayBuffer();
    const code = new TextDecoder().decode(bytes.slice(0, 16));
    check(
      bytes.byteLength === length &&
        length >= 30 &&
        code.startsWith("RIFF") &&
        /^WEBPVP8[ XL]$/.test(code.slice(8)) &&
        new DataView(bytes).getUint32(4, true) === length - 8,
      "WebP ファイルが不正です",
    );
    added = {
      id: crypto.randomUUID(),
      type: "image",
      parent: url.searchParams.get("parent") || null,
      name: url.searchParams.get("name"),
      bytes: length,
      created: Date.now(),
    };
    validate(items, added);
    items.push(added);
    await bucket.put(key(added.id), bytes, {
      httpMetadata: { contentType: "image/webp" },
    });
  } else {
    check(
      Number(request.headers.get("Content-Length")) <= 4096,
      "入力が長すぎます",
    );
    const body = await request.json().catch(() => null);
    check(body, "入力が不正です");
    if (action === "folder") {
      const folder = {
        id: crypto.randomUUID(),
        type: "folder",
        name: body.name,
        parent: body.parent ?? null,
        created: Date.now(),
      };
      validate(items, folder);
      items.push(folder);
    } else {
      const item = items.find((x) => x.id === body.id);
      check(item, "項目が見つかりません", 404);
      if (action === "remove") {
        check(
          !items.some((x) => x.parent === item.id),
          "フォルダを空にしてください",
          409,
        );
        items.splice(items.indexOf(item), 1);
        if (item.type === "image") removed = item.id;
      } else {
        if (action === "rename") item.name = body.name;
        else item.parent = body.parent;
        validate(items, item);
      }
    }
  }
  const saved = await bucket.put(indexKey, JSON.stringify(items), {
    onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
  });
  if (!saved) {
    if (added) await bucket.delete(key(added.id));
    throw json({ error: "別の更新がありました。再読み込みしてください" }, 409);
  }
  if (removed) await bucket.delete(key(removed));
  return json(items);
}
async function route(req, env) {
  const url = new URL(req.url),
    path = url.pathname;
  if (req.method === "OPTIONS")
    return new Response(null, { headers, status: 204 });
  const bucket = env.VAULT;
  if (req.method === "GET" || req.method === "HEAD") {
    if (path === "/v1/assets") return json((await catalog(bucket)).items);
    const id = path.match(/^\/v1\/images\/([a-f0-9-]{36})\.webp$/)?.[1];
    check(id, "Not found", 404);
    const obj = await (req.method === "HEAD"
      ? bucket.head(key(id))
      : bucket.get(key(id)));
    check(obj, "Not found", 404);
    const h = {
      ...headers,
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=300",
      ETag: obj.httpEtag,
    };
    if (req.headers.get("If-None-Match") === obj.httpEtag)
      return new Response(null, { headers: h, status: 304 });
    return new Response(obj.body ?? null, {
      headers: { ...h, "Content-Length": String(obj.size) },
    });
  }
  const action = path.match(
    /^\/v1\/(auth|upload|folder|rename|move|remove)$/,
  )?.[1];
  check(req.method === "POST" && action, "Not found", 404);
  check(env.ADMIN_TOKEN?.length >= 32, "管理用トークンが未設定です", 503);
  const enc = new TextEncoder(),
    actual = enc.encode(req.headers.get("Authorization") || ""),
    expected = enc.encode("Bearer " + env.ADMIN_TOKEN);
  check(
    actual.length === expected.length &&
      crypto.subtle.timingSafeEqual(actual, expected),
    "管理用トークンが違います",
    401,
  );
  if (action === "auth") return json({ ok: true });
  return write(req, bucket, action, url);
}
export default {
  async fetch(req, env) {
    try {
      return await route(req, env);
    } catch (e) {
      if (e instanceof Response) return e;
      console.error(e);
      return json(
        { error: "ストレージ操作に失敗しました。一覧を更新してください" },
        500,
      );
    }
  },
};
