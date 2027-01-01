// 内部拖拽（SortableJS）与页面级外部拖放分流。
// 组件提供：editMode、modules、searchEngines、$refs、linkRowRefs、sortables、
// dragging、dropTarget、modalOpen，以及 saveConfig、acceptDrop、notify。
import { isWebUrl } from "./config.mjs";
import { parseBookmarks, readableTitle, urlKey } from "./bookmark-parser.mjs";

const MESSAGES = {
  multiple: "一次只能拖入一个 HTML 书签文件",
  folder: "暂不支持拖入文件夹，请拖入 HTML 书签文件或使用粘贴链接",
  notHtml: "请拖入网页链接、Windows 网址快捷方式或 HTML 书签文件。",
  unreadable: "未收到可用的网址。请复制收藏链接，在右下角「+ → 添加链接」中粘贴。",
};
const ACCEPTED_TYPES = new Set(["text/uri-list", "text/x-moz-url", "text/plain", "text/html", "url"]);
const states = new WeakMap();

function stateOf(vm) {
  let state = states.get(vm);
  if (!state) states.set(vm, (state = { internal: false, token: 0 }));
  return state;
}
const isInternal = (vm) => states.get(vm)?.internal === true;
function resetFeedback(vm) {
  const state = states.get(vm);
  if (state?.reader) {
    state.reader.remove();
    state.reader = null;
  }
  vm.dragging = false;
  vm.dropTarget = null;
}
const markInternal = (vm) => { const state = stateOf(vm); state.internal = true; state.token += 1; resetFeedback(vm); };
const clearInternal = (vm) => {
  const state = states.get(vm);
  if (state) { state.internal = false; state.token += 1; }
};
const scheduleCleanup = (vm) => {
  const state = stateOf(vm);
  const token = state.token;
  // 原生 drop 会在 Sortable onEnd 之后继续到达 window，延后到微任务清理。
  queueMicrotask(() => { if (states.get(vm) === state && state.token === token) state.internal = false; });
};
const prefersReducedMotion = () =>
  globalThis.window?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
const isEditable = (target) =>
  target?.isContentEditable === true ||
  Boolean(target?.closest?.("input, textarea, select, [contenteditable]"));
function isInternalSource(vm, target) {
  if (!target?.closest) return false;
  if (target.closest(".link-item, [data-link-id], .panel-drag-icon, .drag-handle")) return true;
  return Boolean(vm.editMode && target.closest(".link-module, .engine-wrap, .search-engine-tab"));
}
function moduleIdFrom(target, modules) {
  const el = target?.closest?.(".link-module");
  if (!el) return null;
  const id = Number(el.getAttribute("data-id"));
  return modules.some((module) => module.id === id) ? id : null;
}
const dragTypes = (dt) => Array.from(dt?.types || []).map((type) => String(type).toLowerCase());
function canAccept(dt) {
  const types = dragTypes(dt);
  return types.includes("files") || types.some((type) => ACCEPTED_TYPES.has(type)) || (dt?.files?.length || 0) > 0;
}
// 外部收藏只进行复制或创建链接，不能向来源请求“移动”或删除原收藏。
function externalEffect(allowed) {
  if (allowed === "link" || allowed === "linkMove") return "link";
  if (allowed === "none" || allowed === "move") return "none";
  return "copy";
}

// Edge / Chromium 会把收藏名附在 URI 上。getData 只能读到网址，原生富文本
// 拖放生成的锚点才有这个名称。仅对允许复制的纯网址启用，绝不接收外部 HTML。
function isBookmarkDrag(event) {
  const dt = event.dataTransfer;
  const types = dragTypes(dt);
  return event.isTrusted && externalEffect(dt.effectAllowed) === "copy" &&
    types.includes("text/uri-list") && types.every(t => t === "text/uri-list" || t === "text/plain");
}
function prepareReader(vm) {
  const state = stateOf(vm);
  if (state.reader) return;
  const reader = document.createElement("div");
  reader.className = "bookmark-drop-reader";
  reader.contentEditable = "true";
  reader.tabIndex = -1;
  reader.spellcheck = false;
  // 在浏览器界面取消拖动时，网页有时收不到 dragleave 或 dragend。
  reader.onpointermove = reader.onpointerdown = () => resetFeedback(vm);
  document.body.append(reader);
  state.reader = reader;
}
function underlyingTarget(vm, event) {
  const reader = states.get(vm)?.reader;
  if (!reader || event.target !== reader) return event.target;
  return document.elementsFromPoint(event.clientX, event.clientY).find(el => el !== reader);
}
function receiveBookmark(vm, event, moduleId) {
  const state = states.get(vm);
  const reader = state?.reader;
  if (!reader || event.target !== reader || !isBookmarkDrag(event)) return false;
  const dt = event.dataTransfer;
  const url = readData(dt, "text/uri-list").trim();
  const plain = readData(dt, "text/plain").trim();
  const key = urlKey(url);
  if (!key || (plain && urlKey(plain) !== key) || dt.files.length) return false;

  // 先让浏览器完成默认插入，再核对地址并仅读取文字。没有生成锚点时照常回退。
  reader.onpointermove = reader.onpointerdown = null;
  setTimeout(() => {
    if (state.reader !== reader) return;
    const anchor = reader.querySelector("a[href]");
    const title = anchor && urlKey(anchor.getAttribute("href")) === key && readableTitle(anchor.textContent, url);
    resetFeedback(vm);
    const entry = { url, title: title || localTitles(vm.modules).get(key) || siteTitle(url) };
    vm.acceptDrop({ file: null, entries: [entry], moduleId });
  }, 0);
  return true;
}

function containsDirectory(dt) {
  return Array.from(dt?.items || []).some(
    (item) => item.kind === "file" && typeof item.webkitGetAsEntry === "function" &&
      Boolean(item.webkitGetAsEntry()?.isDirectory)
  );
}
function isHtmlFile(file) {
  const name = String(file?.name || "").toLowerCase();
  const type = String(file?.type || "").toLowerCase();
  return type.startsWith("text/html") || /\.html?$/.test(name);
}
const splitLines = (text) =>
  String(text || "").replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
// uri-list 忽略无效行；text/plain 只在整段均为完整 URL 时采用。
function parseUrlLines(text, strict) {
  const entries = [];
  for (const raw of splitLines(text)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (!isWebUrl(line)) {
      if (strict) return [];
      continue;
    }
    entries.push({ url: line });
  }
  return entries;
}
// Firefox text/x-moz-url：地址与标题按行成对出现，缺少标题时回退主机名。
function parseMozUrl(text) {
  const entries = [];
  let current = null;
  const flush = () => {
    if (current) entries.push(current);
  };
  for (const raw of splitLines(text)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (isWebUrl(line)) {
      flush();
      current = { url: line, title: "" };
    } else if (current && !current.title) {
      current.title = line.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
    }
  }
  flush();
  return entries;
}
// 仅在浏览器没有传出可用标题时，用精确的首页域名补全常用站点。
const HOME_TITLES = new Map([
  ["baidu.com", "百度"], ["bing.com", "Bing"], ["google.com", "Google"],
  ["github.com", "GitHub"], ["zhihu.com", "知乎"], ["bilibili.com", "哔哩哔哩"],
  ["douban.com", "豆瓣"], ["weibo.com", "微博"], ["taobao.com", "淘宝"], ["jd.com", "京东"],
]);

function localTitles(modules) {
  const titles = new Map();
  for (const module of modules) {
    for (const { url, title } of module.links) {
      const key = urlKey(url);
      if (!titles.has(key) && readableTitle(title, url)) titles.set(key, title);
    }
  }
  return titles;
}

function siteTitle(url) {
  const site = new URL(url);
  const home = /^\/(?:index\.(?:html?|php))?$/i.test(site.pathname);
  const name = home && !site.port && HOME_TITLES.get(site.hostname.replace(/^www\./, ""));
  return name || site.hostname;
}

function singleTitle(dt, text, url) {
  const key = urlKey(url);
  const lines = splitLines(text).map(s => s.trim()).filter(Boolean);
  const names = lines.filter(s => urlKey(s) !== key);
  if (names.length === 1 && !names[0].startsWith("#") && !/^[a-z][\w+.-]*:/i.test(names[0])) {
    const name = readableTitle(names[0], url);
    if (name) return name;
  }
  const file = dt?.files?.length === 1 && dt.files[0];
  if (file && /\.(url|website)$/i.test(file.name)) {
    return readableTitle(file.name.replace(/\.(url|website)$/i, ""), url);
  }
  return "";
}

function readData(dt, type) {
  try { return dt?.getData?.(type) || ""; } catch { return ""; }
}

// Edge 可以同时给出网址、HTML 锚点和一个虚拟文件。同步读取字符串，
// 离开 drop 事件后浏览器会收回对 DataTransfer 的访问权限。
export function readEntries(dt, modules = []) {
  const read = type => readData(dt, type);
  let uriList = parseUrlLines(read("text/uri-list"), false);
  if (!uriList.length) uriList = parseUrlLines(read("URL"), false);
  const mozUrl = parseMozUrl(read("text/x-moz-url"));
  const text = read("text/plain");
  const plain = parseUrlLines(text, true);
  const html = read("text/html");
  // 只提取链接和文字，不渲染拖入的 HTML，也不加载其中的资源。
  const anchors = html && /<a\s/i.test(html)
    ? parseBookmarks(`<DL>${html}</DL>`).entries.filter(a => a.valid).map(({ title, url }) => ({ title, url }))
    : [];
  const primary = [uriList, mozUrl, plain, anchors].find(list => list.length);
  if (!primary) return [];
  const titles = new Map();
  for (const entry of [...mozUrl, ...anchors]) {
    const title = readableTitle(entry.title, entry.url);
    if (title) titles.set(urlKey(entry.url), title);
  }
  let saved;
  return primary.map(({ url, title }) => {
    const key = urlKey(url);
    const supplied = readableTitle(title, url) || titles.get(key) ||
      (primary.length === 1 && (readableTitle(read("text/x-moz-url-desc"), url) || singleTitle(dt, text, url)));
    if (supplied) return { url, title: supplied };
    // 仅在确实缺少标题时遍历一次本地收藏，多条拖入也共用这份索引。
    saved ??= localTitles(modules);
    return { url, title: saved.get(key) || siteTitle(url) };
  });
}

// Windows InternetShortcut 是文本文件。仅读取 URL 字段，忽略图标等其他路径。
async function readShortcut(file) {
  if (file.size > 65536) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le"
    : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  const lines = splitLines(new TextDecoder(encoding, { fatal: true }).decode(bytes));
  let section = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith("[")) section = /^\[InternetShortcut\]$/i.test(line);
    if (!section || !/^URL\s*=/i.test(line)) continue;
    const url = line.slice(line.indexOf("=") + 1).trim();
    if (!isWebUrl(url)) return null;
    const title = readableTitle(file.name.replace(/\.(url|website)$/i, ""), url);
    return { title: title || siteTitle(url), url };
  }
  return null;
}
function moveItem(list, from, to) {
  if (!Array.isArray(list) || !Number.isInteger(from) || !Number.isInteger(to)) return false;
  if (from === to || from < 0 || from >= list.length) return false;
  const [item] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(to, list.length)), 0, item);
  return true;
}
// 还原 Sortable 直接移动的 DOM，随后由 Vue 按数据重新渲染。
function restoreDom(event) {
  const { from, item, oldIndex } = event || {};
  if (!from || !item) return;
  item.remove();
  from.insertBefore(item, from.children[oldIndex] || null);
}

export const dragMethods = {
  initSortable() {
    this.destroySortables();
    if (!this.editMode) return;
    const Sortable = globalThis.Sortable;
    if (!Sortable) return console.error("Sortable 未加载，无法初始化拖拽");
    const vm = this;
    const animation = prefersReducedMotion() ? 0 : 150;
    const onStart = () => markInternal(vm);
    const onEnd = (handler) => (event) => {
      scheduleCleanup(vm);
      handler(event);
    };
    const base = { animation, ghostClass: "sortable-ghost", filter: ".tool", preventOnFilter: false, onStart };
    const refs = this.$refs || {};

    if (refs.searchEnginesContainer) {
      this.sortables.push(
        Sortable.create(refs.searchEnginesContainer, {
          ...base,
          draggable: ".engine-wrap",
          handle: ".drag-handle",
          onEnd: onEnd((event) => {
            restoreDom(event);
            if (moveItem(vm.searchEngines, event.oldIndex, event.newIndex)) vm.saveConfig();
          }),
        })
      );
    }

    if (refs.modulesContainer) {
      this.sortables.push(
        Sortable.create(refs.modulesContainer, {
          ...base,
          draggable: ".link-module",
          handle: ".panel-drag-icon",
          onEnd: onEnd((event) => {
            restoreDom(event);
            if (moveItem(vm.modules, event.oldIndex, event.newIndex)) vm.saveConfig();
          }),
        })
      );
    }

    for (const module of this.modules) {
      const row = this.linkRowRefs[module.id];
      if (!row) continue;
      this.sortables.push(
        Sortable.create(row, {
          ...base,
          group: "links",
          draggable: ".link-item",
          filter: ".tool, .add-link-tile",
          onEnd: onEnd((event) => {
            const { from, item, oldIndex } = event;
            const { row: targetRow, index } = vm.linkDropPosition(event);
            // 先撤销 Sortable 的 DOM 移动，让 Vue 根据数据重新渲染。
            item.remove();
            from.insertBefore(item, from.children[oldIndex] || null);
            if (from === targetRow && oldIndex === index) return;
            const target = vm.modules.find((m) => vm.linkRowRefs[m.id] === targetRow);
            if (!target || !module.links[oldIndex]) return;
            const [link] = module.links.splice(oldIndex, 1);
            if (target !== module && target.links.some((l) => l.id === link.id)) {
              link.id = vm.nextLinkId(target.links);
            }
            target.links.splice(index, 0, link);
            vm.saveConfig();
          }),
        })
      );
    }
  },

  destroySortables() {
    for (const sortable of this.sortables.splice(0)) sortable?.destroy?.();
    resetFeedback(this);
    states.delete(this);
  },

  linkDropPosition({ from, to, oldIndex, newIndex, originalEvent }) {
    // Sortable 换位后会短暂忽略移动。快速拖动时，原生落点可能已经越过预览位置。
    if (originalEvent?.type === "drop") {
      const target = originalEvent.target;
      const row = target.closest(".link-module .row");
      const hovered = target.closest(".link-item");
      const items = row ? [...row.querySelectorAll(".link-item")] : [];
      if (row && row !== to) {
        return { row, index: hovered ? items.indexOf(hovered) : items.length };
      }
      if (row === from && from === to && hovered) {
        const index = items.indexOf(hovered);
        if ((oldIndex < newIndex && index > newIndex) || (oldIndex > newIndex && index < newIndex)) {
          return { row, index };
        }
      }
    }
    return { row: to, index: newIndex };
  },

  nextLinkId(links) {
    const ids = new Set(links.map((link) => link.id));
    let id = ids.size + 1;
    while (ids.has(id)) id++;
    return id;
  },

  // 每次 dragstart 开启一次新拖拽，先清掉可能残留的旧来源。
  onPageDragStart(event) {
    clearInternal(this);
    resetFeedback(this);
    if (isInternalSource(this, event?.target)) markInternal(this);
  },

  onPageDragOver(event) {
    if (!event) return;
    const target = underlyingTarget(this, event);
    if (isEditable(target)) {
      resetFeedback(this);
      return;
    }
    if (this.modalOpen) {
      resetFeedback(this);
      event.preventDefault();
      return;
    }
    if (isInternal(this)) {
      resetFeedback(this);
      return;
    }
    const dt = event.dataTransfer;
    if (!dt) {
      resetFeedback(this);
      return;
    }
    // 富文本落点需要保留 dragover 和 drop 的默认行为才能获得原生标题。
    if (isBookmarkDrag(event)) prepareReader(this);
    else event.preventDefault();
    dt.dropEffect = externalEffect(dt.effectAllowed);
    if (!canAccept(dt) || dt.dropEffect === "none") {
      resetFeedback(this);
      return;
    }
    this.dragging = true;
    this.dropTarget = moduleIdFrom(target, this.modules) ?? "page";
  },

  onPageDragLeave(event) {
    const related = event?.relatedTarget;
    // 仍在页面内部移动时由后续 dragover 更新落点。
    if (related?.ownerDocument?.documentElement?.contains(related)) return;
    resetFeedback(this);
  },

  onPageDrop(event) {
    if (!event) return;
    const target = underlyingTarget(this, event);
    if (isEditable(target)) {
      resetFeedback(this);
      return;
    }
    if (this.modalOpen) {
      resetFeedback(this);
      event.preventDefault();
      return;
    }
    if (isInternal(this)) {
      // 内部拖动即使带 URI 数据也交还原拖拽逻辑，绝不新增副本。
      resetFeedback(this);
      event.preventDefault();
      return;
    }
    const dt = event.dataTransfer;
    const moduleId = moduleIdFrom(target, this.modules);
    const token = ++stateOf(this).token;
    if (receiveBookmark(this, event, moduleId)) return;
    event.preventDefault();
    resetFeedback(this);
    if (dt && containsDirectory(dt)) return this.notify(MESSAGES.folder);
    const files = Array.from(dt?.files || []);
    if (files.length === 1 && isHtmlFile(files[0]) && !/\.(url|website)$/i.test(files[0].name)) {
      return this.acceptDrop({ file: files[0], entries: [], moduleId });
    }
    const entries = readEntries(dt, this.modules);
    if (entries.length) return this.acceptDrop({ file: null, entries, moduleId });
    if (files.length && files.every(f => /\.(url|website)$/i.test(f.name))) {
      return Promise.all(files.map(file => readShortcut(file).catch(() => null))).then(links => {
        if (stateOf(this).token !== token || this.modalOpen) return;
        if (links.some(link => !link)) return this.notify(MESSAGES.unreadable);
        this.acceptDrop({ file: null, entries: links, moduleId });
      });
    }
    if (files.length) return this.notify(files.length > 1 ? MESSAGES.multiple : MESSAGES.notHtml);
    this.notify(MESSAGES.unreadable);
  },

  onPageDragEnd() {
    clearInternal(this);
    resetFeedback(this);
  },
};
