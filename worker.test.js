import test from "node:test";
import assert from "node:assert/strict";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
const token = "t".repeat(48);
function setup(t, admin = token) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: "worker.js",
      r2Buckets: ["VAULT"],
      bindings: { ADMIN_TOKEN: admin },
      compatibilityDate: "2026-05-01",
    }),
  );
  t.after(() => mf.dispose());
  const call = (path, data, auth = token, mime) =>
    mf.dispatchFetch(
      "http://localhost/v1/" + path,
      data === undefined
        ? {}
        : {
            method: "POST",
            headers: {
              Authorization: "Bearer " + auth,
              "Content-Type":
                mime ||
                (typeof data === "string" ? "image/webp" : "application/json"),
            },
            body: typeof data === "string" ? data : JSON.stringify(data),
          },
    );
  call.mf = mf;
  return call;
}

test("public catalog and protected writes", async (t) => {
  const api = setup(t);
  const r = await api("assets");
  assert.equal(r.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await r.json(), []);
  for (const path of ["auth", "folder", "move", "rename", "remove", "upload"])
    assert.equal((await api(path, {}, "z".repeat(48))).status, 401);
  assert.equal((await api("upload?name=x", "invalid")).status, 400);
  assert.equal((await api("images/../../catalog.json")).status, 404);
});
test("disabled when missing a strong admin token", async (t) => {
  const api = setup(t, "disabled");
  assert.equal((await api("auth", {}, "disabled")).status, 503);
});
test("folder constraints and rename", async (t) => {
  const api = setup(t);
  const [parent] = await (await api("folder", { name: "背景" })).json();
  assert.equal((await api("folder", { name: "背景 " })).status, 409);
  const [, child] = await (
    await api("folder", { name: "森", parent: parent.id })
  ).json();
  assert.equal(
    (await api("move", { id: parent.id, parent: child.id })).status,
    400,
  );
  assert.equal((await api("remove", { id: parent.id })).status, 409);
  assert.equal((await api("rename", { id: child.id, name: "/" })).status, 400);
  assert.equal(
    (await api("rename", { id: child.id, name: "草原" })).status,
    200,
  );
  assert.equal((await api("move", { id: child.id, parent: null })).status, 200);
  assert.equal((await api("remove", { id: parent.id })).status, 200);
  assert.deepEqual(
    (await (await api("assets")).json()).map((i) => i.name),
    ["草原"],
  );
});
test("uploads share a JST quota, including concurrent requests and deleted data", async (t) => {
  const api = setup(t);
  const bucket = await api.mf.getR2Bucket("VAULT");
  const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const usage = "vault/v1/usage/" + day + ".json";
  const max = 2 * 1024 ** 3;
  await bucket.put(usage, JSON.stringify({ bytes: max - 5, count: 0 }));
  const upload = (name) =>
    api("upload?name=" + name, "12345", token, "text/html");
  const results = await Promise.all([upload("one"), upload("two")]);
  assert.deepEqual(results.map((x) => x.status).sort(), [200, 429]);
  const [file] = await (await api("assets")).json();
  const r = await api("files/" + file.id);
  assert.equal(r.headers.get("Content-Disposition"), "attachment");
  assert.equal(await r.text(), "12345");
  assert.equal((await api("remove", { id: file.id })).status, 200);
  assert.equal((await api("files/" + file.id)).status, 404);
  assert.equal((await upload("three")).status, 429);
  assert.deepEqual(await (await bucket.get(usage)).json(), {
    bytes: max,
    count: 1,
  });
  await bucket.put(usage, JSON.stringify({ bytes: 0, count: 8192 }));
  assert.equal((await upload("four")).status, 429);
});
test("Pages cookie requires trusted origin, custom header and valid signature", async (t) => {
  const api = setup(t);
  const origin = "https://kanatafolt.github.io";
  const request = (action, headers) =>
    api.mf.dispatchFetch("https://vault.example/v1/" + action, {
      method: "POST",
      headers: { Origin: origin, "X-Vault-Session": "1", ...headers },
    });
  const response = await request("auth", { Authorization: "Bearer " + token });
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), origin);
  const value = response.headers.get("set-cookie");
  assert.match(value, /HttpOnly.*Secure.*Partitioned/);
  assert.ok(!value.includes(token));
  const Cookie = value.split(";")[0];
  assert.equal((await request("session", { Cookie })).status, 200);
  assert.equal(
    (await request("session", { Cookie, Origin: "https://other.example" }))
      .status,
    401,
  );
  assert.equal(
    (await request("session", { Cookie, "X-Vault-Session": "" })).status,
    401,
  );
  assert.equal(
    (await request("session", { Cookie: Cookie + "x" })).status,
    401,
  );
  assert.match(
    (await request("logout", { Cookie })).headers.get("set-cookie"),
    /Max-Age=0/,
  );
});

test("audio assets support playback ranges and keep their URL after rename", async (t) => {
  const api = setup(t);
  const [audio] = await (
    await api("upload?name=theme.mp3", "test audio", token, "audio/mpeg")
  ).json();
  assert.equal(audio.type, "audio");
  await api("rename", { id: audio.id, name: "music" });
  const r = await api.mf.dispatchFetch(
    "http://localhost/v1/files/" + audio.id,
    { headers: { Range: "bytes=2-5" } },
  );
  assert.equal(r.status, 206);
  assert.equal(r.headers.get("Content-Range"), "bytes 2-5/10");
  assert.equal(r.headers.get("Content-Type"), "audio/mpeg");
  assert.equal(await r.text(), "st a");
});
