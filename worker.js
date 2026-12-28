const indexKey = "vault/v1/catalog.json";
const key = ({ id, type }) =>
  type === "image" ? "vault/v1/images/" + id + ".webp" : "vault/v1/files/" + id;
const dailyBytes = 2 * 1024 ** 3,
  dailyCount = 8192;
// Each JST date has an independent counter. Reserve before storing any bytes.
// Never refund on failure or deletion. Concurrent writes must win the R2 CAS.
async function reserve(bucket, length) {
  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const name = "vault/v1/usage/" + day + ".json";
  for (let attempt = 0; attempt < 4; attempt++) {
    const entry = await bucket.get(name);
    const usage = entry ? await entry.json() : { bytes: 0, count: 0 };
    check(
      Number.isSafeInteger(usage.bytes) &&
        usage.bytes >= 0 &&
        Number.isSafeInteger(usage.count) &&
        usage.count >= 0,
      "使用量を確認できません",
      503,
    );
    usage.bytes += length;
    usage.count++;
    check(
      usage.bytes <= dailyBytes && usage.count <= dailyCount,
      "本日の登録上限（2 GiB または 8,192件）に達しました。日本時間の午前0時にリセットされます。",
      429,
    );
    const saved = await bucket.put(name, JSON.stringify(usage), {
      onlyIf: entry ? { etagMatches: entry.etag } : { etagDoesNotMatch: "*" },
    });
    if (saved) return;
  }
  throw json(
    { error: "登録が集中しています。少し待って再試行してください" },
    409,
  );
}
const media = new Set([
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/mp4",
  "audio/flac",
  "audio/webm",
  "video/webm",
  "video/mp4",
]);
const binary = "application/octet-stream";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, X-Vault-Session",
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
    const content = request.headers.get("Content-Type")?.split(";")[0];
    const image = content === "image/webp";
    const mime = image || media.has(content) ? content : binary;
    const max = image ? 10 : 32;
    const length = Number(request.headers.get("Content-Length"));
    check(
      Number.isSafeInteger(length) && length > 0 && length <= max * 1024 * 1024,
      "空のファイルは登録できません。上限は " + max + " MiB です",
      413,
    );
    const bytes = await request.arrayBuffer();
    check(bytes.byteLength === length, "サイズが不正です");
    if (image) {
      const code = new TextDecoder().decode(bytes.slice(0, 16));
      check(
        length >= 30 &&
          code.startsWith("RIFF") &&
          /^WEBPVP8[ XL]$/.test(code.slice(8)) &&
          new DataView(bytes).getUint32(4, true) === length - 8,
        "WebP ファイルが不正です",
      );
    }
    added = {
      id: crypto.randomUUID(),
      type: image
        ? "image"
        : mime.split("/")[0] === "application"
          ? "file"
          : mime.split("/")[0],
      mime,
      parent: url.searchParams.get("parent") || null,
      name: url.searchParams.get("name"),
      bytes: length,
      created: Date.now(),
    };
    validate(items, added);
    items.push(added);
    await reserve(bucket, bytes.byteLength);
    await bucket.put(key(added), bytes, {
      httpMetadata: { contentType: mime },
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
        if (item.type !== "folder") removed = item;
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
    if (added) await bucket.delete(key(added));
    throw json({ error: "別の更新がありました。再読み込みしてください" }, 409);
  }
  if (removed) await bucket.delete(key(removed));
  return json(items);
}
const pages = "https://kanatafolt.github.io";
const lifetime = 30 * 86400;
const encoder = new TextEncoder();
function trusted(req) {
  const origin = req.headers.get("Origin");
  return origin === pages || origin === new URL(req.url).origin;
}
async function sign(secret, expires) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode("vault-session:" + expires),
  );
  return expires + "." + btoa(String.fromCharCode(...new Uint8Array(mac)));
}
function equal(a, b) {
  const left = encoder.encode(a),
    right = encoder.encode(b);
  return (
    left.length === right.length && crypto.subtle.timingSafeEqual(left, right)
  );
}
function cookie(req, value) {
  const secure = new URL(req.url).protocol === "https:";
  const cross = req.headers.get("Origin") === pages;
  return (
    "av_session=" +
    value +
    "; HttpOnly; Path=/v1/; Max-Age=" +
    (value ? lifetime : 0) +
    (secure ? "; Secure" : "") +
    (cross ? "; SameSite=None; Partitioned" : "; SameSite=Strict")
  );
}
async function route(req, env) {
  const url = new URL(req.url),
    path = url.pathname;
  if (req.method === "OPTIONS")
    return new Response(null, { headers, status: 204 });
  const bucket = env.VAULT;
  if (req.method === "GET" || req.method === "HEAD") {
    if (path === "/v1/assets") return json((await catalog(bucket)).items);
    const imageId = path.match(/^\/v1\/images\/([a-f0-9-]{36})\.webp$/)?.[1];
    const id = imageId || path.match(/^\/v1\/files\/([a-f0-9-]{36})$/)?.[1];
    const objectKey = key({ id, type: imageId ? "image" : "file" });
    check(id, "Not found", 404);
    const range = req.method === "GET" ? req.headers.get("Range") : null;
    const partial = range && /^bytes=(?:\d+-\d*|-\d+)$/.test(range);
    const obj = await (req.method === "HEAD"
      ? bucket.head(objectKey)
      : bucket.get(objectKey, partial ? { range: req.headers } : {}));
    check(obj, "Not found", 404);
    const mime = imageId
      ? "image/webp"
      : media.has(obj.httpMetadata?.contentType)
        ? obj.httpMetadata.contentType
        : binary;
    const h = {
      ...headers,
      "Content-Type": mime,
      "Content-Security-Policy": "default-src 'none'; sandbox",
      ...(mime === binary ? { "Content-Disposition": "attachment" } : {}),
      "Cache-Control": "public, max-age=300",
      "Accept-Ranges": "bytes",
      ETag: obj.httpEtag,
    };
    if (req.headers.get("If-None-Match") === obj.httpEtag)
      return new Response(null, { headers: h, status: 304 });
    if (partial && obj.range) {
      const { offset, length } = obj.range;
      if (Number.isInteger(offset) && length > 0) {
        return new Response(obj.body, {
          status: 206,
          headers: {
            ...h,
            "Content-Range":
              "bytes " + offset + "-" + (offset + length - 1) + "/" + obj.size,
            "Content-Length": String(length),
          },
        });
      }
    }
    return new Response(obj.body ?? null, {
      headers: { ...h, "Content-Length": String(obj.size) },
    });
  }
  const action = path.match(
    /^\/v1\/(auth|session|logout|upload|folder|rename|move|remove)$/,
  )?.[1];
  check(req.method === "POST" && action, "Not found", 404);
  check(env.ADMIN_TOKEN?.length >= 32, "管理用トークンが未設定です", 503);
  const browser = trusted(req) && req.headers.get("X-Vault-Session") === "1";
  const auth = req.headers.get("Authorization") || "";
  const direct = equal(auth, "Bearer " + env.ADMIN_TOKEN);
  if (action === "logout" && browser) {
    const r = json({ ok: true });
    r.headers.set("Set-Cookie", cookie(req, ""));
    return r;
  }
  if (action === "auth") {
    check(direct, "管理用トークンが違います", 401);
    const r = json({ ok: true });
    if (browser)
      r.headers.set(
        "Set-Cookie",
        cookie(req, await sign(env.ADMIN_TOKEN, Date.now() + lifetime * 1000)),
      );
    return r;
  }
  if (!direct) {
    const value =
      req.headers.get("Cookie")?.match(/(?:^|; *)av_session=([^;]+)/)?.[1] ||
      "";
    const expires = Number(value.split(".")[0]);
    check(
      browser &&
        expires > Date.now() &&
        equal(value, await sign(env.ADMIN_TOKEN, expires)),
      "再ログインしてください",
      401,
    );
  }
  if (action === "session") return json({ ok: true });
  return write(req, bucket, action, url);
}
export default {
  async fetch(req, env) {
    const response = await handle(req, env);
    if ((req.method === "POST" || req.method === "OPTIONS") && trusted(req)) {
      response.headers.set(
        "Access-Control-Allow-Origin",
        req.headers.get("Origin"),
      );
      response.headers.set("Access-Control-Allow-Credentials", "true");
      response.headers.set("Vary", "Origin");
    }
    return response;
  },
};
async function handle(req, env) {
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
}
