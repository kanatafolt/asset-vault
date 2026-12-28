import { optimizeImage } from "./image.js";
import { base, imageUrl, listAssets } from "./vault.js";
const $ = (s) => document.querySelector(s);
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
const paths = {
  moon: "M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  folder:
    "M2 7V5Q2 3 4 3H9L12 6H20Q22 6 22 8V19Q22 21 20 21H4Q2 21 2 19Z M2 9H22",
  upload: "M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5",
  image:
    "M3 3H21V21H3Z M3 18l6-6 4 4 4-5 4 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0",
  grid: "M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z",
  list: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
  refresh: "M20 10a8.5 8.5 0 1 0 0 6M20 4v6h-6",
  search: "M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0M15 15l6 6",
  close: "M5 5l14 14M19 5 5 19",
};
function icon(name, size = 20) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size);
  s.setAttribute("height", size);
  s.innerHTML =
    '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" d="' +
    paths[name] +
    '"/>';
  return s;
}
for (const [selector, key] of Object.entries({
  "#all": "image",
  "#add": "folder",
  "#refresh": "refresh",
  "#upload": "upload",
  ".search": "search",
  "#close": "close",
}))
  $(selector).prepend(icon(key));
function theme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("#theme").replaceChildren(icon(dark ? "sun" : "moon"));
}
theme(
  (localStorage.theme ??
    (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light")) ===
    "dark",
);
$("#theme").onclick = () => {
  theme(document.documentElement.dataset.theme !== "dark");
  localStorage.theme = document.documentElement.dataset.theme;
};
let items = [],
  current = null,
  all = false,
  token = "",
  error = "",
  timer;
const folders = () => items.filter((i) => i.type === "folder");
const size = (n) =>
  n >= 1048576
    ? (n / 1048576).toFixed(1) + " MiB"
    : Math.ceil(n / 1024) + " KiB";
function toast(msg) {
  const e = $("[role=status]");
  e.textContent = msg;
  e.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (e.hidden = true), 3500);
}
function btn(name, fn, cls) {
  const b = el("button", name, cls);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function ancestors(id) {
  const chain = [];
  while (id) {
    const i = items.find((x) => x.id === id);
    if (!i) break;
    chain.unshift(i);
    id = i.parent;
  }
  return chain;
}
function openFolder(id, global = false) {
  current = id;
  all = global;
  $(".search input").value = "";
  render();
}
function picture(url) {
  const img = el("img");
  img.loading = "lazy";
  img.src = url;
  img.alt = "";
  return img;
}
function render() {
  if (current && !folders().some((i) => i.id === current)) current = null;
  const images = items.filter((i) => i.type === "image");
  $("#total").textContent =
    images.length + " 枚 ・ " + size(images.reduce((s, i) => s + i.bytes, 0));
  $("#all span").textContent = images.length;
  $("#all").classList.toggle("active", all);
  $("nav").replaceChildren();
  function tree(parent, depth) {
    for (const f of folders().filter((i) => i.parent === parent)) {
      const b = btn(
        f.name,
        () => openFolder(f.id),
        !all && current === f.id ? "active" : "",
      );
      b.prepend(icon("folder", 18));
      b.style.paddingLeft = 14 + 12 * Math.min(depth, 5) + "px";
      $("nav").append(b);
      if (f.id) tree(f.id, depth + 1);
    }
  }
  const root = btn(
    "ホーム",
    () => openFolder(null),
    !all && !current ? "active" : "",
  );
  root.prepend(icon("folder", 18));
  $("nav").append(root);
  tree(null, 1);
  const q = $(".search input").value.trim().toLowerCase();
  const crumb = $("#crumb");
  crumb.replaceChildren(btn("ホーム", () => openFolder(null)));
  for (const f of ancestors(current))
    crumb.append(
      " / ",
      btn(f.name, () => openFolder(f.id)),
    );
  if (all) crumb.append(" / すべての画像");
  if (q) crumb.append(" / 全体を検索");
  const order = $("#order").value;
  const shown = items
    .filter((i) =>
      q
        ? i.name.toLowerCase().includes(q)
        : all
          ? i.type === "image"
          : i.parent === current,
    )
    .sort(
      (a, b) =>
        a.type.localeCompare(b.type) ||
        (order === "name"
          ? a.name.localeCompare(b.name, "ja")
          : order === "size"
            ? (b.bytes || 0) - (a.bytes || 0)
            : b.created - a.created),
    );
  const grid = $("#grid");
  grid.replaceChildren();
  $("#view").replaceChildren(
    icon(grid.classList.contains("list") ? "grid" : "list"),
  );
  for (const i of shown) {
    const folder = i.type === "folder";
    const card = btn("", () => detail(i));
    card.title = i.name;
    const label = el("span", i.name);
    label.append(
      el(
        "small",
        folder
          ? items.filter((x) => x.parent === i.id).length + " 項目"
          : "WebP ・ " + size(i.bytes),
      ),
    );
    if (folder) {
      const art = el("div", null, "folderArt");
      art.append(icon("folder", 58));
      card.append(art);
    } else card.append(picture(imageUrl(i.id)));
    card.append(label);
    grid.append(card);
  }
  $("#empty").hidden = shown.length > 0;
  $("#empty h2").textContent = error
    ? "接続できません"
    : q
      ? "一致する項目はありません"
      : "ここに画像を登録しましょう";
  $("#empty p").textContent =
    error ||
    (q
      ? "別の名前で検索してください"
      : "画像をドロップ、またはファイルから選択\nブラウザで WebP に軽量化して保存します。");
  $("#choose").hidden = !!(error || q);
}
async function refresh() {
  try {
    items = await listAssets();
    error = "";
  } catch (e) {
    error = e.message;
    toast(error);
  }
  render();
}
const dialog = $("dialog"),
  form = $("form"),
  body = $("dialog section"),
  submit = $("#confirm");
let busy = false,
  cleanup = () => {};
function close() {
  if (!busy) {
    dialog.close();
    cleanup();
    cleanup = () => {};
    body.replaceChildren();
    form.onsubmit = null;
  }
}
dialog.oncancel = (e) => {
  e.preventDefault();
  close();
};
$("#close").onclick = close;
function modal(title, label, fn, ...nodes) {
  close();
  $("dialog h2").textContent = title;
  body.append(...nodes);
  submit.hidden = !label;
  submit.textContent = label;
  $("[role=alert]").textContent = "";
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy || !fn) return;
    busy = submit.disabled = true;
    try {
      const next = await fn();
      busy = submit.disabled = false;
      close();
      if (typeof next === "function") next();
    } catch (e) {
      $("[role=alert]").textContent = e.message;
      busy = submit.disabled = false;
    }
  };
  dialog.showModal();
}
async function post(path, data, auth = token) {
  const file = data instanceof Blob;
  const res = await fetch(base + "/v1/" + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + auth,
      "Content-Type": file ? "image/webp" : "application/json",
    },
    body: file ? data : JSON.stringify(data),
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "登録に失敗しました");
  if (Array.isArray(result)) {
    items = result;
    render();
  }
}
function admin(fn) {
  if (token) return fn();
  const input = el("input");
  input.type = "password";
  input.placeholder = "管理用トークン";
  input.required = true;
  input.autocomplete = "off";
  modal(
    "管理者ログイン",
    "ログイン",
    async () => {
      await post("auth", {}, input.value);
      token = input.value;
      input.value = "";
      $("#login").textContent = "ログアウト";
      return fn;
    },
    el(
      "p",
      "Asset Vault 専用の管理用トークンを入力してください。ページを閉じるとログアウトします。",
    ),
    input,
  );
  input.focus();
}
$("#login").onclick = () => {
  if (!token) return admin(() => {});
  token = "";
  $("#login").textContent = "管理者ログイン";
};
function nameDialog(item) {
  const input = el("input");
  input.value = item?.name || "";
  input.required = true;
  input.maxLength = 120;
  input.placeholder = "名前";
  modal(
    item ? "名前を変更" : "フォルダを作成",
    "保存",
    async () => {
      await post(item ? "rename" : "folder", {
        id: item?.id,
        name: input.value,
        parent: current,
      });
      if (!item) openFolder(current);
    },
    input,
  );
  input.select();
}
function move(i) {
  const select = el("select");
  for (const f of [{ id: null }, ...folders()]) {
    const chain = ancestors(f.id);
    if (chain.some((x) => x.id === i.id)) continue;
    select.add(
      new Option(
        ["ホーム", ...chain.map((x) => x.name)].join(" / "),
        f.id || "",
        false,
        f.id === i.parent,
      ),
    );
  }
  modal(
    "移動先を選択",
    "移動",
    () => post("move", { id: i.id, parent: select.value || null }),
    select,
  );
}
function detail(i) {
  const folder = i.type === "folder",
    actions = el("div", null, "row");
  for (const [title, fn] of [
    ["名前を変更", () => nameDialog(i)],
    ["移動", () => move(i)],
    [
      "削除",
      () =>
        modal(
          "完全に削除",
          "削除する",
          () => post("remove", { id: i.id }),
          el(
            "p",
            i.name +
              " を削除します。元に戻せません。" +
              (folder
                ? "空のフォルダのみ削除できます。"
                : "参照中の画像も表示できなくなります。"),
          ),
        ),
    ],
  ]) {
    actions.append(
      btn(title, () => admin(fn), title === "削除" ? "danger" : ""),
    );
  }
  const nodes = [
    el("p", ["ホーム", ...ancestors(i.parent).map((x) => x.name)].join(" / ")),
  ];
  if (!folder) {
    const url = imageUrl(i.id),
      img = picture(url),
      info = el("p", "WebP ・ " + size(i.bytes));
    img.onload = () =>
      (info.textContent +=
        " ・ " + img.naturalWidth + " × " + img.naturalHeight + " px");
    const link = el("input");
    link.readOnly = true;
    link.value = url;
    link.onclick = () => link.select();
    nodes.push(img, info, link, el("p"));
    actions.prepend(
      btn(
        "URL をコピー",
        async () => {
          try {
            await navigator.clipboard.writeText(url);
            toast("URL をコピーしました");
          } catch {
            link.select();
            toast("選択した URL をコピーしてください");
          }
        },
        "primary",
      ),
    );
  }
  modal(
    i.name,
    folder ? "開く" : "",
    folder ? () => () => openFolder(i.id) : null,
    ...nodes,
    actions,
  );
}
async function prepare(files) {
  if (!files.length) return;
  const [file, ...rest] = files;
  const skip = () => prepare(rest);
  modal("WebP に変換中…", "", null, el("p", file.name));
  const marker = body.firstChild;
  try {
    const result =
      file.type === "image/webp"
        ? { blob: file, name: file.name }
        : await optimizeImage(file);
    if (!marker.isConnected) return;
    const input = el("input");
    input.required = true;
    input.value = result.name;
    const url = URL.createObjectURL(result.blob);
    modal(
      "画像を登録" + (rest.length ? "（残り " + rest.length + " 枚）" : ""),
      "公開して登録",
      async () => {
        const params = new URLSearchParams({
          name: input.value,
          parent: current || "",
        });
        await post("upload?" + params, result.blob);
        openFolder(current);
        toast("登録しました");
        return skip;
      },
      picture(url),
      el(
        "p",
        size(file.size) +
          " → " +
          size(result.blob.size) +
          " ・ WebP" +
          (result.width
            ? " ・ " + result.width + " × " + result.height
            : "（変換済み）"),
      ),
      input,
      el(
        "p",
        "公開先  /  " +
          ["ホーム", ...ancestors(current).map((x) => x.name)].join(" / ") +
          "\n画像と名前は誰でも閲覧できます。",
      ),
      ...(rest.length
        ? [
            btn("スキップ", () => {
              close();
              skip();
            }),
          ]
        : []),
    );
    cleanup = () => URL.revokeObjectURL(url);
  } catch (e) {
    if (marker.isConnected)
      modal(
        "変換できません",
        rest.length ? "次へ" : "閉じる",
        () => skip,
        el("p", e.message),
      );
  }
}
$("#add").onclick = () => admin(() => nameDialog());
$("#choose").onclick = $("#upload").onclick = () => $("#files").click();
$("#files").onchange = (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  admin(() => prepare(files));
};
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  const files = [...e.dataTransfer.files];
  if (!dialog.open && files.length) admin(() => prepare(files));
};
$("#all").onclick = () => openFolder(null, true);
$("#view").onclick = () => {
  $("#grid").classList.toggle("list");
  render();
};
$("#refresh").onclick = refresh;
$("#order").onchange = $(".search input").oninput = render;
refresh();
