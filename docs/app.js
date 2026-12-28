import { optimizeImage } from "./image.js";
import { base, assetUrl, listAssets } from "./vault.js";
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
  loggedIn = false,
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
  img.draggable = false;
  img.loading = "lazy";
  img.src = url;
  img.alt = "";
  return img;
}
function render() {
  if (current && !folders().some((i) => i.id === current)) current = null;
  const assets = items.filter((i) => i.type !== "folder");
  $("#total").textContent =
    assets.length + " 件 ・ " + size(assets.reduce((s, i) => s + i.bytes, 0));
  $("#all span").textContent = assets.length;
  $("#all").classList.toggle("active", all);
  $("nav").replaceChildren();
  function tree(parent, depth) {
    for (const f of folders().filter((i) => i.parent === parent)) {
      const b = btn(
        f.name,
        () => openFolder(f.id),
        !all && current === f.id ? "active" : "",
      );
      bindItem(b, f);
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
  root.dataset.target = "";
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
  if (all) crumb.append(" / すべての素材");
  if (q) crumb.append(" / 全体を検索");
  crumb.firstChild.dataset.target = "";
  [...crumb.querySelectorAll("button")]
    .slice(1)
    .forEach((button, n) => bindItem(button, ancestors(current)[n]));
  const order = ($("#order").value = localStorage.getItem(orderKey()) || "new");
  const shown = items
    .filter((i) =>
      q
        ? i.name.toLowerCase().includes(q)
        : all
          ? i.type !== "folder"
          : i.parent === current,
    )
    .sort(
      (a, b) =>
        Number(b.type === "folder") - Number(a.type === "folder") ||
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
    const card = btn("", () => (folder ? openFolder(i.id) : detail(i)));
    bindItem(card, i);
    card.title = i.name;
    const label = el("span", i.name);
    label.append(
      el(
        "small",
        folder
          ? items.filter((x) => x.parent === i.id).length + " 項目"
          : kind(i) + " ・ " + size(i.bytes),
      ),
    );
    if (folder) {
      const art = el("div", null, "folderArt");
      art.append(icon("folder", 58));
      card.append(art);
    } else card.append(preview(i, assetUrl(i), true));
    card.append(label);
    grid.append(card);
  }
  $("#empty").hidden = shown.length > 0;
  $("#empty h2").textContent = error
    ? "接続できません"
    : q
      ? "一致する項目はありません"
      : "ここに素材を登録しましょう";
  $("#empty p").textContent =
    error ||
    (q
      ? "別の名前で検索してください"
      : "ファイルをドロップ、または端末から選択\n画像は WebP に軽量化し、その他の素材はそのまま保存します。");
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
    dialog.classList.remove("preview");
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
dialog.onclick = (e) => {
  if (e.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  )
    close();
};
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
async function post(path, data, auth = "") {
  const file = data instanceof Blob;
  const res = await fetch(base + "/v1/" + path, {
    method: "POST",
    credentials: "include",
    headers: {
      ...(auth ? { Authorization: "Bearer " + auth } : {}),
      "X-Vault-Session": "1",
      "Content-Type": file
        ? data.type || "application/octet-stream"
        : "application/json",
    },
    body: file ? data : JSON.stringify(data),
  });
  const result = await res.json();
  if (res.status === 401 || res.status === 503) setLogin(false);
  if (!res.ok) throw Error(result.error || "登録に失敗しました");
  if (Array.isArray(result)) {
    items = result;
    render();
  }
}
function admin(fn) {
  if (loggedIn) return fn();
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
      try {
        await post("session", {});
      } catch {
        if (!body.querySelector("a")) {
          const link = el("a", "Worker の管理画面を開く ↗");
          link.href = base;
          link.target = "_blank";
          link.rel = "noopener";
          body.append(link);
        }
        throw Error(
          "Cookie を保存できません。Worker の管理画面からログインしてください。",
        );
      }
      setLogin(true);
      input.value = "";

      return fn;
    },
    el(
      "p",
      "Asset Vault 専用の管理用トークンを入力してください。このブラウザで30日間ログインを維持します。",
    ),
    input,
  );
  input.focus();
}
function setLogin(value) {
  loggedIn = value;
  $("#login").textContent = value ? "ログアウト" : "管理者ログイン";
}
$("#login").onclick = async () => {
  if (!loggedIn) return admin(() => {});
  try {
    await post("logout", {});
    setLogin(false);
  } catch (e) {
    toast(e.message);
  }
};
post("session", {})
  .then(() => setLogin(true))
  .catch(() => {});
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
const menu = $("#context");
let dragging, highlight;
function endDrag() {
  highlight?.classList.remove("drop");
  highlight = null;
  dragging = null;
}
function bindItem(button, item) {
  button.dataset.item = item.id;
  if (item.type === "folder") button.dataset.target = item.id;
  button.draggable = true;
  button.ondragstart = (e) => {
    menu.hidden = true;
    dragging = item;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-asset-vault", item.id);
  };
  button.ondragend = endDrag;
}
function kind(item) {
  return (
    { image: "WebP", audio: "音声", video: "動画" }[item.type] || "ファイル"
  );
}
function preview(item, url, thumbnail = false) {
  if (item.type === "image") return picture(url);
  if (!thumbnail && ["audio", "video"].includes(item.type)) {
    const player = el(item.type);
    player.src = url;
    player.controls = true;
    player.preload = "metadata";
    return player;
  }
  const art = el("div", null, "folderArt fileArt");
  const ext = item.name.includes(".")
    ? item.name.split(".").pop().slice(0, 8).toUpperCase()
    : "FILE";
  art.append(el("b", ({ audio: "♫ ", video: "▶ " }[item.type] || "") + ext));
  return art;
}
async function copy(item) {
  try {
    await navigator.clipboard.writeText(assetUrl(item));
    if (dialog.open)
      $("dialog [role=alert]").textContent = "URL をコピーしました";
    else toast("URL をコピーしました");
  } catch {
    if (!dialog.open) detail(item);
    $("dialog input").select();
    $("dialog [role=alert]").textContent = "選択した URL をコピーしてください";
  }
}
async function download(item) {
  try {
    const res = await fetch(assetUrl(item));
    if (!res.ok) throw Error("ダウンロードできません");
    const link = el("a");
    link.href = URL.createObjectURL(await res.blob());
    link.download = item.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch (e) {
    if (dialog.open) $("dialog [role=alert]").textContent = e.message;
    else toast(e.message);
  }
}
function actions(item) {
  const folder = item.type === "folder";
  return [
    ...(!folder
      ? [
          ["URL をコピー", () => copy(item)],
          ["ダウンロード", () => download(item)],
        ]
      : []),
    ["名前を変更", () => admin(() => nameDialog(item))],
    ["移動", () => admin(() => move(item))],
    [
      "削除",
      () =>
        admin(() =>
          modal(
            "完全に削除",
            "削除する",
            () => post("remove", { id: item.id }),
            el(
              "p",
              item.name +
                " を削除します。元に戻せません。" +
                (folder
                  ? "空のフォルダのみ削除できます。"
                  : "参照中の素材も表示できなくなります。"),
            ),
          ),
        ),
    ],
  ];
}
function detail(item) {
  const url = assetUrl(item);
  const media = preview(item, url);
  const info = el(
    "p",
    kind(item) +
      " ・ " +
      size(item.bytes) +
      " ・ " +
      ["ホーム", ...ancestors(item.parent).map((x) => x.name)].join(" / "),
  );
  if (item.type === "image")
    media.onload = () =>
      (info.textContent +=
        " ・ " + media.naturalWidth + " × " + media.naturalHeight + " px");
  const link = el("input");
  link.readOnly = true;
  link.value = url;
  link.onclick = () => link.select();
  const row = el("div", null, "row");
  for (const [label, fn] of actions(item))
    row.append(
      btn(
        label,
        fn,
        label === "削除" ? "danger" : label === "URL をコピー" ? "primary" : "",
      ),
    );
  modal(item.name, "", null, media, info, link, row);
  dialog.classList.add("preview");
}
window.addEventListener("contextmenu", (e) => {
  if (e.target.closest("input,select,textarea")) return;
  e.preventDefault();
  if (dialog.open) return;
  const id = e.target.closest("[data-item]")?.dataset.item;
  const item = items.find((x) => x.id === id);
  const entries = item
    ? [
        item.type === "folder"
          ? ["開く", () => openFolder(item.id)]
          : ["プレビュー", () => detail(item)],
        ...actions(item),
      ]
    : [
        ["新規フォルダ", () => $("#add").click()],
        ["素材を登録", () => $("#upload").click()],
        ["再読み込み", refresh],
      ];
  menu.replaceChildren();
  for (const [label, fn] of entries) {
    const button = btn(
      label,
      () => {
        menu.hidden = true;
        fn();
      },
      label === "削除" ? "danger" : "",
    );
    button.setAttribute("role", "menuitem");
    menu.append(button);
  }
  menu.hidden = false;
  menu.style.left =
    Math.max(6, Math.min(e.clientX, innerWidth - menu.offsetWidth - 8)) + "px";
  menu.style.top =
    Math.max(6, Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)) +
    "px";
  menu.firstChild.focus({ preventScroll: true });
});
window.addEventListener("pointerdown", (e) => {
  if (!menu.contains(e.target)) menu.hidden = true;
});
for (const event of ["resize", "blur", "scroll"])
  window.addEventListener(event, () => (menu.hidden = true));
window.addEventListener("keydown", (e) => {
  if (menu.hidden) return;
  if (e.key === "Escape" || e.key === "Tab") menu.hidden = true;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    (e.key === "ArrowDown"
      ? document.activeElement.nextElementSibling || menu.firstChild
      : document.activeElement.previousElementSibling || menu.lastChild
    ).focus();
  }
});
async function prepare(files) {
  if (!files.length) return;
  const [file, ...rest] = files;
  const skip = () => prepare(rest);
  modal("ファイルを準備中…", "", null, el("p", file.name));
  const marker = body.firstChild;
  try {
    const result = !/^image\/(png|jpeg|gif|avif|bmp)$/i.test(file.type)
      ? { blob: file, name: file.name }
      : await optimizeImage(file);
    if (!marker.isConnected) return;
    const input = el("input");
    input.required = true;
    input.value = result.name;
    const url = URL.createObjectURL(result.blob);
    modal(
      "素材を登録" + (rest.length ? "（残り " + rest.length + " 件）" : ""),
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
      preview(
        {
          name: result.name,
          type:
            result.blob.type === "image/webp"
              ? "image"
              : result.blob.type.split("/")[0],
        },
        url,
      ),
      el(
        "p",
        result.width
          ? size(file.size) +
              " → " +
              size(result.blob.size) +
              " ・ WebP ・ " +
              result.width +
              " × " +
              result.height
          : size(file.size) + " ・ そのまま登録",
      ),
      input,
      el(
        "p",
        "公開先  /  " +
          ["ホーム", ...ancestors(current).map((x) => x.name)].join(" / ") +
          "\n素材と名前は誰でも閲覧できます。",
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
window.ondragover = (e) => {
  e.preventDefault();
  if (!dragging) return;
  const target = e.target.closest("[data-target]");
  e.dataTransfer.dropEffect = target ? "move" : "none";
  if (highlight !== target) {
    highlight?.classList.remove("drop");
    highlight = target;
    target?.classList.add("drop");
  }
};
window.ondrop = (e) => {
  e.preventDefault();
  if (dragging) {
    const item = dragging;
    endDrag();
    const target = e.target.closest("[data-target]");
    if (!target || dialog.open) return;
    const parent = target.dataset.target || null;
    if (item.parent === parent) return;
    if (ancestors(parent).some((x) => x.id === item.id))
      return toast("自身や配下のフォルダには移動できません");
    admin(async () => {
      try {
        await post("move", { id: item.id, parent });
        toast("移動しました");
      } catch (e) {
        toast(e.message);
      }
    });
    return;
  }
  const files = [...e.dataTransfer.files];
  if (!dialog.open && files.length) admin(() => prepare(files));
};
$("#all").onclick = () => openFolder(null, true);
$("#view").onclick = () => {
  $("#grid").classList.toggle("list");
  render();
};
$("#refresh").onclick = refresh;
function orderKey() {
  return "vault.order." + (all ? "all" : current || "root");
}
$("#order").onchange = () => {
  localStorage.setItem(orderKey(), $("#order").value);
  render();
};
$(".search input").oninput = render;
const scale = $("#scale");
scale.value =
  localStorage.getItem("vault.scale") || (innerWidth < 760 ? 150 : 195);
scale.oninput = () => {
  localStorage.setItem("vault.scale", scale.value);
  $("#grid").style.setProperty("--thumb", scale.value + "px");
};
scale.oninput();
refresh();
