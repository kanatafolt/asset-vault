import { createServer } from "node:http";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 800 },
  });
  page.setDefaultTimeout(4000);
  page.on("pageerror", (error) => console.error(error));
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.url(), r.status());
  });
  await page.goto("http://127.0.0.1:8787");
  await page.locator("#choose").waitFor({ state: "visible" });
  await page.screenshot({ path: "/tmp/vault.png" });
  await page.click("#theme");
  await page.reload();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  await page.setViewportSize({ width: 375, height: 750 });
  await page.click("#add");
  await page.fill("dialog input", process.env.TEST_TOKEN);
  await page.click("#confirm");
  const name = "test-" + Date.now();
  await page.locator("dialog input[placeholder=名前]").fill(name);
  await page.click("#confirm");
  await page.locator("#grid button", { hasText: name }).waitFor();
  await page.selectOption("#order", "size");
  await page.reload();
  await page.getByText("ログアウト").waitFor();
  assert.equal(await page.inputValue("#order"), "size");
  await page.locator("#grid button", { hasText: name }).click();
  assert.equal(await page.inputValue("#order"), "new");
  await page.selectOption("#order", "name");
  const png = await page.screenshot();
  await page.setInputFiles("#files", {
    name: "人物.png",
    mimeType: "image/png",
    buffer: png,
  });
  await page.getByText("公開して登録").click();
  await page.locator("#grid button", { hasText: "人物.webp" }).click();
  const url = await page.inputValue("dialog input");
  assert.equal(
    (await page.request.get(url)).headers()["content-type"],
    "image/webp",
  );
  await page.getByText("名前を変更").click();
  await page.fill("dialog input", "Hero");
  await page.click("#confirm");
  await page.locator("#grid button", { hasText: "Hero" }).click();
  await page.getByText("移動", { exact: true }).click();
  await page.selectOption("dialog select", "");
  await page.click("#confirm");
  await page.locator("#all").click();
  await page.locator("#grid button", { hasText: "Hero" }).click();
  assert.equal(await page.inputValue("dialog input"), url);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  // A second origin uses only the public module and a canvas, with no credentials.
  const game = await browser.newPage();
  const server = createServer((_, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<canvas></canvas>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  await game.goto("http://127.0.0.1:" + server.address().port + "/");
  server.close();
  const source = await game.evaluate(async () => {
    const { imageUrl, listAssets } =
      await import("http://127.0.0.1:8787/vault.js");
    const asset = (await listAssets()).find((x) => x.name === "Hero");
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = imageUrl(asset.id);
    await img.decode();
    const ctx = document.querySelector("canvas").getContext("2d");
    ctx.drawImage(img, 0, 0);
    ctx.getImageData(0, 0, 1, 1);
    return img.src;
  });
  assert.equal(source, url);
  await game.close();
  async function remove() {
    await page.getByText("削除", { exact: true }).click();
    await page.getByText("削除する").click();
    await page.locator("dialog").waitFor({ state: "hidden" });
  }
  await page.mouse.click(2, 2);
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator("nav button", { hasText: "ホーム" }).click();
  const hero = page.locator("#grid button", { hasText: "Hero" });
  const folder = page.locator("#grid button", { hasText: name });
  const height = (await hero.locator("img").boundingBox()).height;
  await page.locator("#scale").press("End");
  assert((await hero.locator("img").boundingBox()).height > height);
  await hero.click({ button: "right" });
  await page.locator("#context").getByText("プレビュー").click();
  assert((await page.locator("dialog img").boundingBox()).height > 450);
  await page.mouse.click(2, 2);
  await hero.dragTo(folder);
  await hero.waitFor({ state: "hidden" });
  await folder.click();
  assert.equal(await page.inputValue("#order"), "name");
  await hero.click({ button: "right" });
  await remove();
  assert.equal((await page.request.get(url)).status(), 404);
  await page.locator("nav button", { hasText: "ホーム" }).click();
  await folder.click({ button: "right" });
  await remove();
  await page.locator("#empty h2").click({ button: "right" });
  await page.locator("#context").getByText("新規フォルダ").waitFor();
  await page.keyboard.press("Escape");
  await page.setInputFiles("#files", {
    name: "game.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await page.getByText("公開して登録").click();
  await page.locator("#grid button", { hasText: "game.json" }).click();
  const fileURL = await page.inputValue("dialog input");
  assert.equal(await (await page.request.get(fileURL)).text(), "{}");
  await remove();
  await page.click("#login");
  await page.getByText("管理者ログイン").waitFor();
  assert(
    !(await page.context().cookies()).some((c) => c.name === "av_session"),
  );
  console.log("Browser OK");
} finally {
  await browser.close();
}
