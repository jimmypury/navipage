// 浏览器书签 HTML 解析与 URL 比较键。
// 不访问 DOM、网络或存储：只扫描字符串，导入内容不会进入页面。
import { isWebUrl } from "./config.mjs";

export const MAX_BOOKMARK_BYTES = 10 * 1024 * 1024;
export const MAX_BOOKMARK_LINKS = 10000;
export const MAX_BOOKMARK_FOLDER_DEPTH = 32;
// 额外的安全上限：空目录或畸形嵌套不能无限创建节点。正常书签库远低于此值。
export const MAX_BOOKMARK_FOLDERS = 20000;

export const BOOKMARK_FAILURE_MESSAGES = Object.freeze({
  TOO_LARGE: "书签文件超过 10 MiB 上限，已停止导入。请分批从浏览器导出书签后再试。",
  TOO_MANY_LINKS: "书签链接超过 10,000 条上限，已停止导入。请分批导出书签后再试。",
  TOO_DEEP: "文件夹嵌套超过 32 层上限，已停止导入。请整理书签后分批导出。",
  TOO_MANY_FOLDERS: "书签文件夹超过 20,000 个，已停止导入。请整理书签后分批导出。",
  NO_STRUCTURE:
    "未找到可识别的书签结构（缺少目录列表）。请使用 Chrome、Edge 或 Firefox 导出的书签 HTML 文件。",
  INVALID_INPUT: "无法读取书签文件内容。",
});

export const BOOKMARK_REASON_TEXT = Object.freeze({
  EMPTY_URL: "缺少地址",
  INVALID_URL: "地址无效：仅支持完整的 http:// 或 https:// 链接",
});

const NAMED_ENTITIES = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
  middot: "\u00b7",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  laquo: "\u00ab",
  raquo: "\u00bb",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  times: "\u00d7",
  divide: "\u00f7",
  deg: "\u00b0",
  euro: "\u20ac",
  pound: "\u00a3",
  yen: "\u00a5",
  cent: "\u00a2",
  sect: "\u00a7",
  para: "\u00b6",
  bull: "\u2022",
  dagger: "\u2020",
  permil: "\u2030",
  plusmn: "\u00b1",
});

// 这些元素的内部文本不是书签标题：跳到闭合标签，避免 SCRIPT/STYLE 里的假
// <A> 被当作文档结构，也避免样式表或 TITLE 文本混入标题。
const RAW_TEXT_TAGS = new Set([
  "script",
  "style",
  "title",
  "textarea",
  "iframe",
  "xmp",
  "noembed",
  "noframes",
  "noscript",
]);

// 只匹配标签本身：引号内的 > 不会提前结束标签；不匹配的 < 留在普通文本里。
const TAG_PATTERN = /<(\/?)([a-zA-Z][\w:-]*)(?=[\s/>])((?:"[^"]*"|'[^']*'|[^<>"'])*)>/g;
const ATTRIBUTE = /(?:^|\s)([^\s"'<>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+))/g;

function failure(code) {
  return {
    ok: false,
    error: { code, message: BOOKMARK_FAILURE_MESSAGES[code] || BOOKMARK_FAILURE_MESSAGES.INVALID_INPUT },
    entries: [],
    folders: [],
    counts: { links: 0, valid: 0, invalid: 0, folders: 0, anonymousFolders: 0, maxDepth: 0 },
  };
}

export function normalizeLabel(value) {
  return String(value == null ? "" : value)
    .replace(/\s+/g, " ")
    .trim();
}

function utf8Length(text) {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).length;
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.codePointAt(i);
    if (code > 0xffff) i += 1;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

function decodeHtmlEntities(value) {
  if (typeof value !== "string" || value.indexOf("&") === -1) return value;
  return value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, body) => {
    if (body.charCodeAt(0) === 35 /* # */) {
      const hex = body.charCodeAt(1) === 120 || body.charCodeAt(1) === 88;
      const code = hex ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "\ufffd";
      if (code >= 0xd800 && code <= 0xdfff) return "\ufffd";
      try {
        return String.fromCodePoint(code);
      } catch {
        return "\ufffd";
      }
    }
    const name = body.toLowerCase();
    return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : match;
  });
}

export function hostnameOf(url) {
  try {
    return new URL(url).hostname || "";
  } catch {
    return "";
  }
}

function stripNonContent(html) {
  return html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, " ")
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/gi, " ")
    .replace(/<![^>]*>/g, " ")
    .replace(/<\?[\s\S]*?(?:\?>|$)/g, " ");
}

function anchorAttributes(attrsRaw) {
  // 逐个读取完整属性，避免把标题文字里的 href= 当作链接地址。
  const attributes = Object.create(null);
  for (const [, key, double, single, bare] of attrsRaw.matchAll(ATTRIBUTE)) {
    const name = key.toLowerCase();
    if (name === "href" || name === "title" || name === "aria-label") {
      attributes[name] ??= decodeHtmlEntities(double ?? single ?? bare);
    }
  }
  return attributes;
}

export function readableTitle(value, url) {
  const title = normalizeLabel(value);
  if (!title || /^https?:\/\//i.test(title)) return "";
  const host = hostnameOf(url).toLowerCase();
  const text = title.toLowerCase().replace(/\/$/, "");
  return text === host || text === host.replace(/^www\./, "") ? "" : title;
}

/**
 * §6.2 比较键：对去空白后的地址做与 §3 一致的安全校验，再取 URL 标准
 * 序列化结果。无效、危险协议、带凭据或相对地址返回空字符串，永远不匹配。
 */
export function urlKey(url) {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!isWebUrl(trimmed)) return "";
  try {
    return new URL(trimmed).href;
  } catch {
    return "";
  }
}

/**
 * 解析 Netscape Bookmark HTML。输入是已解码文本；不会访问 DOM 或网络。
 * 返回 {ok, entries, folders, counts, error}；结构性失败、超限或没有 DL
 * 目录列表时整批返回失败，不提供可提交的部分结果。
 */
export function parseBookmarks(input) {
  if (typeof input !== "string") return failure("INVALID_INPUT");
  let html = input;
  if (html.charCodeAt(0) === 0xfeff) html = html.slice(1);
  if (utf8Length(html) > MAX_BOOKMARK_BYTES) return failure("TOO_LARGE");
  html = stripNonContent(html);

  const lists = []; // 当前打开的 DL 栈；null 代表顶层根列表，其余为文件夹节点。
  const folders = [];
  const entries = [];
  let folderSeq = 0;
  let anonymousCount = 0;
  let maxDepth = 0;
  let validCount = 0;
  let hasDl = false;
  let linkCount = 0;
  let pendingFolder = null; // 紧随 H3 之后、等待下一个 DL 的目录名。
  let h3Text = null;
  let anchor = null;
  let aborted = null;
  let lowerHtml = "";

  function currentFolder() {
    for (let index = lists.length - 1; index >= 0; index -= 1) {
      if (lists[index]) return lists[index];
    }
    return null;
  }

  function currentPath() {
    return lists.filter(Boolean);
  }

  function finishH3() {
    if (h3Text === null) return;
    pendingFolder = normalizeLabel(decodeHtmlEntities(h3Text.join("")));
    h3Text = null;
  }

  function createFolder(name, parent) {
    const depth = parent ? parent.depth + 1 : 1;
    if (depth > MAX_BOOKMARK_FOLDER_DEPTH) {
      aborted = failure("TOO_DEEP");
      return null;
    }
    if (folders.length >= MAX_BOOKMARK_FOLDERS) {
      aborted = failure("TOO_MANY_FOLDERS");
      return null;
    }
    const label = normalizeLabel(name);
    const anonymous = label === "";
    folderSeq += 1;
    const nodeId = folderSeq;
    const displayName = anonymous ? `未命名文件夹 ${++anonymousCount}` : label;
    const folder = {
      nodeId,
      name: displayName,
      anonymous,
      depth,
      parentNodeId: parent ? parent.nodeId : null,
      path: parent ? parent.path.concat(nodeId) : [nodeId],
      folderKey: parent ? `${parent.folderKey}/${nodeId}` : String(nodeId),
      label: parent ? `${parent.label} / ${displayName}` : displayName,
    };
    folders.push(folder);
    if (depth > maxDepth) maxDepth = depth;
    return folder;
  }

  function finishA() {
    if (!anchor) return;
    const current = anchor;
    anchor = null;
    const url = typeof current.href === "string" ? current.href.trim() : "";
    const key = urlKey(url);
    const valid = key !== "";
    const rawTitle = normalizeLabel(decodeHtmlEntities(current.text.join("")));
    let title = rawTitle;
    if ((current["aria-label"] || current.title) && !readableTitle(rawTitle, url)) {
      title = readableTitle(current["aria-label"], url) || readableTitle(current.title, url) || rawTitle;
    }
    title ||= (valid ? hostnameOf(url) : "") || "未命名链接";
    const path = currentPath();
    entries.push({
      index: entries.length,
      sourceOrder: entries.length,
      title,
      url,
      key,
      valid,
      reason: valid ? "" : url ? "INVALID_URL" : "EMPTY_URL",
      reasonText: valid ? "" : BOOKMARK_REASON_TEXT[url ? "INVALID_URL" : "EMPTY_URL"],
      folderPath: path.map((folder) => ({ nodeId: folder.nodeId, name: folder.name })),
      folderKey: path.map((folder) => folder.nodeId).join("/"),
      folderLabel: path.map((folder) => folder.name).join(" / "),
    });
    if (valid) validCount += 1;
  }

  function openList() {
    finishH3();
    finishA();
    hasDl = true;
    if (lists.length === 0 && pendingFolder === null) {
      lists.push(null);
      return;
    }
    const parent = currentFolder();
    const name = pendingFolder === null ? "" : pendingFolder;
    pendingFolder = null;
    const folder = createFolder(name, parent);
    if (folder) lists.push(folder);
  }

  function openTag(name, attrsRaw) {
    if (name === "dl") {
      openList();
      return;
    }
    if (name === "dt") {
      finishA();
      h3Text = null;
      pendingFolder = null;
      return;
    }
    if (name === "dd") {
      finishA();
      finishH3();
      return;
    }
    if (name === "h3") {
      finishA();
      pendingFolder = null;
      h3Text = [];
      return;
    }
    if (name === "a") {
      finishA();
      h3Text = null;
      pendingFolder = null;
      if (lists.length === 0) return;
      linkCount += 1;
      if (linkCount > MAX_BOOKMARK_LINKS) {
        aborted = failure("TOO_MANY_LINKS");
        return;
      }
      anchor = { ...anchorAttributes(attrsRaw), text: [] };
    }
  }

  function closeTag(name) {
    if (name === "a") {
      finishA();
    } else if (name === "h3") {
      finishH3();
    } else if (name === "dt") {
      finishA();
      finishH3();
    } else if (name === "dl") {
      finishA();
      finishH3();
      pendingFolder = null;
      if (lists.length > 0) lists.pop();
    }
  }

  function collectText(chunk) {
    if (!chunk) return;
    if (h3Text !== null) h3Text.push(chunk);
    else if (anchor) anchor.text.push(chunk);
  }

  TAG_PATTERN.lastIndex = 0;
  let cursor = 0;
  let match;
  while (!aborted && (match = TAG_PATTERN.exec(html))) {
    if (match.index > cursor) collectText(html.slice(cursor, match.index));
    cursor = TAG_PATTERN.lastIndex;
    const closing = match[1] === "/";
    const name = match[2].toLowerCase();
    const attrsRaw = match[3] || "";
    if (closing) {
      closeTag(name);
      continue;
    }
    if (RAW_TEXT_TAGS.has(name)) {
      if (/\/\s*$/.test(attrsRaw)) continue;
      if (!lowerHtml) lowerHtml = html.toLowerCase();
      const closeAt = lowerHtml.indexOf(`</${name}`, cursor);
      if (closeAt === -1) {
        cursor = html.length;
        break;
      }
      const closeEnd = html.indexOf(">", closeAt + 2 + name.length);
      cursor = closeEnd === -1 ? html.length : closeEnd + 1;
      TAG_PATTERN.lastIndex = cursor;
      continue;
    }
    openTag(name, attrsRaw);
  }
  if (!aborted && cursor < html.length) collectText(html.slice(cursor));
  if (!aborted) {
    finishA();
    finishH3();
  }
  if (aborted) return aborted;
  if (!hasDl) return failure("NO_STRUCTURE");
  return {
    ok: true,
    error: null,
    entries,
    folders,
    counts: {
      links: entries.length,
      valid: validCount,
      invalid: entries.length - validCount,
      folders: folders.length,
      anonymousFolders: anonymousCount,
      maxDepth,
    },
  };
}

/**
 * 把外部拖入或粘贴的 [{title, url}] 规范成与 parseBookmarks 相同的条目，
 * 以便复用同一预览和合并流程。无效条目保留为 invalid，不会被强制加入。
 */
export function entriesFromLinks(list) {
  if (!Array.isArray(list)) return failure("INVALID_INPUT");
  if (list.length > MAX_BOOKMARK_LINKS) return failure("TOO_MANY_LINKS");
  const entries = [];
  let validCount = 0;
  for (let index = 0; index < list.length; index += 1) {
    const raw = list[index] && typeof list[index] === "object" ? list[index] : {};
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    const key = urlKey(url);
    const valid = key !== "";
    const sourceTitle = typeof raw.title === "string" ? normalizeLabel(raw.title) : "";
    const title = sourceTitle || (valid ? hostnameOf(url) : "") || "未命名链接";
    const reason = valid ? "" : url ? "INVALID_URL" : "EMPTY_URL";
    entries.push({
      index,
      sourceOrder: index,
      title,
      url,
      key,
      valid,
      reason,
      reasonText: valid ? "" : BOOKMARK_REASON_TEXT[reason],
      folderPath: [],
      folderKey: "",
      folderLabel: "",
    });
    if (valid) validCount += 1;
  }
  return {
    ok: true,
    error: null,
    entries,
    folders: [],
    counts: {
      links: entries.length,
      valid: validCount,
      invalid: entries.length - validCount,
      folders: 0,
      anonymousFolders: 0,
      maxDepth: 0,
    },
  };
}
