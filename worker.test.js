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
  return (path, data, auth = token) =>
    mf.dispatchFetch(
      "http://localhost/v1/" + path,
      data === undefined
        ? {}
        : {
            method: "POST",
            headers: {
              Authorization: "Bearer " + auth,
              "Content-Type":
                typeof data === "string" ? "image/webp" : "application/json",
            },
            body: typeof data === "string" ? data : JSON.stringify(data),
          },
    );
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
