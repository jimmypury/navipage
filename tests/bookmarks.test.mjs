import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { types as utilTypes } from "node:util";
import {
  BookmarkImport,
  DEFAULT_ROOT_MODULE_TITLE,
  MAX_BOOKMARK_BYTES,
  MAX_BOOKMARK_FOLDERS,
  MAX_BOOKMARK_LINKS,
  entriesFromLinks,
  parseBookmarks,
  planMerge,
  urlKey,
} from "../js/bookmarks.mjs";

const fixture = (name) =>
  readFile(new URL(`./fixtures/bookmarks/${name}`, import.meta.url), "utf8");

test("标题属性内的 href 不会被识别成网址，未加引号的查询串保留等号", () => {
  const parsed = parseBookmarks(`<DL><DT><A TITLE="see href='https://other.example/'" HREF=https://example.org/?q=1&amp;k=2>页面</A></DL>`);
  assert.equal(parsed.entries[0].url, "https://example.org/?q=1&k=2");
});
const [sourceText, parserSource, mergeSource] = await Promise.all([
  readFile(new URL("../js/bookmarks.mjs", import.meta.url), "utf8"),
  readFile(new URL("../js/bookmark-parser.mjs", import.meta.url), "utf8"),
  readFile(new URL("../js/bookmark-merge.mjs", import.meta.url), "utf8"),
]);

const [
  chromeHtml,
  edgeHtml,
  firefoxHtml,
  duplicateHtml,
  hostileHtml,
] = await Promise.all([
  fixture("chrome.html"),
  fixture("edge.html"),
  fixture("firefox.html"),
  fixture("duplicate-sample.html"),
  fixture("hostile.html"),
]);

function link(id, url, title = `链接 ${id}`, extra = {}) {
  return {
    id,
    title,
    url,
    aliases: [],
    iconType: "fa",
    icon: "fa-link",
    ...extra,
  };
}

function currentWithExample() {
  return [
    {
      id: 1,
      title: "已有",
      collapsed: false,
      links: [
        link(1, "https://example.com/", "原有 Example", {
          aliases: ["ex"],
          iconType: "fa",
          icon: "fa-github",
        }),
      ],
    },
  ];
}

function fakeFile(textOrBytes, name = "bookmarks.html", options = {}) {
  const bytes =
    typeof textOrBytes === "string"
      ? new TextEncoder().encode(textOrBytes)
      : textOrBytes instanceof Uint8Array
        ? textOrBytes
        : new Uint8Array(textOrBytes);
  return {
    name,
    size: options.size ?? bytes.byteLength,
    async arrayBuffer() {
      if (options.onRead) await options.onRead();
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    },
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createHost(props = {}) {
  const host = Object.create(null);
  Object.assign(host, BookmarkImport.data());
  for (const [key, definition] of Object.entries(BookmarkImport.props)) {
    host[key] = Object.prototype.hasOwnProperty.call(props, key)
      ? props[key]
      : typeof definition.default === "function"
        ? definition.default()
        : definition.default;
  }
  for (const [name, fn] of Object.entries(BookmarkImport.methods)) host[name] = fn.bind(host);
  for (const [name, getter] of Object.entries(BookmarkImport.computed)) {
    Object.defineProperty(host, name, {
      get: getter.bind(host),
      enumerable: true,
      configurable: true,
    });
  }
  host.emitted = [];
  host.$emit = (event, payload) => host.emitted.push({ event, payload });
  host.$refs = {};
  return host;
}

// 深度 Proxy，模拟 Vue reactive 的对象与嵌套数组；只用于验证克隆不泄漏代理。
function reactive(value) {
  if (!value || typeof value !== "object") return value;
  for (const key of Object.keys(value)) value[key] = reactive(value[key]);
  return new Proxy(value, {
    get(target, key, receiver) {
      return Reflect.get(target, key, receiver);
    },
    set(target, key, next) {
      target[key] = reactive(next);
      return true;
    },
  });
}

function nodesOfDepth(depth) {
  let html = "<DL><p>";
  for (let level = 0; level < depth; level += 1) {
    html += `<DT><H3>L${level}</H3><DL><p>`;
  }
  html += '<DT><A HREF="https://example.com/deep">深层链接</A>';
  for (let level = 0; level <= depth; level += 1) html += "</DL><p>";
  return html;
}

function nodesWithLinks(count) {
  let html = "<DL><p>";
  for (let index = 0; index < count; index += 1) {
    html += `<DT><A HREF="https://example.com/${index}">链接 ${index}</A>`;
  }
  html += "</DL><p>";
  return html;
}

// ---------------------------------------------------------------------------
// 比较键 §6.2
// ---------------------------------------------------------------------------

test("urlKey 统一主机大小写、默认端口和空根路径，保留协议、路径、查询与片段差异", () => {
  assert.equal(urlKey("https://example.com/"), "https://example.com/");
  assert.equal(urlKey("https://EXAMPLE.com:443"), "https://example.com/");
  assert.equal(urlKey("http://example.com:80"), "http://example.com/");
  assert.equal(urlKey("  https://example.com/  "), "https://example.com/");
  assert.equal(urlKey("https://example.com/docs"), "https://example.com/docs");
  assert.notEqual(urlKey("https://example.com/docs"), urlKey("https://example.com/docs/"));
  assert.notEqual(urlKey("https://example.com/docs#a"), urlKey("https://example.com/docs#b"));
  assert.notEqual(urlKey("https://example.com/?q=a"), urlKey("https://example.com/?q=b"));
  assert.notEqual(urlKey("https://example.com/?q=a&r=1"), urlKey("https://example.com/?r=1&q=a"));
  assert.notEqual(urlKey("https://example.com/"), urlKey("http://example.com/"));
  assert.notEqual(urlKey("https://www.example.com/"), urlKey("https://example.com/"));
  assert.notEqual(urlKey("https://example.com/Docs"), urlKey("https://example.com/docs"));
});

test("urlKey 对无效、相对、危险协议、凭据和控制字符返回空串", () => {
  for (const value of [
    "",
    "   ",
    "relative/path",
    "//example.com/protocol-relative",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "mailto:someone@example.com",
    "ftp://example.com/file",
    "https://user:" + "pw" + "@example.com/",
    "https://example.com/\u0000x",
    "https://example.com/\nx",
    "not a url",
    null,
    undefined,
    123,
    {},
  ]) {
    assert.equal(urlKey(value), "", `应拒绝：${String(value)}`);
  }
});

// ---------------------------------------------------------------------------
// 解析样例 §6.1
// ---------------------------------------------------------------------------

test("所有样例都明确标注为手工模拟、脱敏且非真实浏览器导出", async () => {
  const readme = await fixture("README.md");
  assert.match(readme, /手工编写/);
  assert.match(readme, /不是真实浏览器导出/);
  for (const [name, html] of [
    ["chrome.html", chromeHtml],
    ["edge.html", edgeHtml],
    ["firefox.html", firefoxHtml],
    ["duplicate-sample.html", duplicateHtml],
    ["hostile.html", hostileHtml],
  ]) {
    assert.match(html, /SYNTHETIC \/ SANITIZED FIXTURE/, name);
    assert.match(html, /[Nn]ot a real .*export|not a real browser export/i, name);
  }
});

test("Chrome 代表格式：根书签、三层嵌套、重名目录、名称含分隔符、实体与空标题", () => {
  const result = parseBookmarks(chromeHtml);
  assert.equal(result.ok, true);
  assert.equal(result.error, null);
  assert.deepEqual(result.counts, {
    links: 17,
    valid: 13,
    invalid: 4,
    folders: 6,
    anonymousFolders: 0,
    maxDepth: 3,
  });
  assert.equal(result.entries.length, 17);
  assert.equal(result.folders.length, 6);

  const byTitle = new Map(result.entries.map((entry) => [entry.title, entry]));
  assert.equal(byTitle.get("文档 & 查询").url, "https://example.com/docs?a=1&b=2");
  assert.equal(byTitle.get("指南 <三>").url, "https://docs.example.org/guide");
  assert.equal(byTitle.get("O'Reilly \"指南\"").url, "https://example.org/quotes");
  // 空标题使用主机名，不请求站点信息。
  assert.equal(byTitle.get("example.org").url, "https://example.org/empty-title");

  const security = byTitle.get("不安全的脚本");
  assert.equal(security.valid, false);
  assert.equal(security.reason, "INVALID_URL");
  assert.match(security.reasonText, /https?/);
  assert.equal(byTitle.get("相对地址").valid, false);
  assert.equal(byTitle.get("带凭据的地址").valid, false);
  assert.equal(byTitle.get("空地址").valid, false);
  assert.equal(byTitle.get("空地址").reason, "EMPTY_URL");

  // 根书签保留在“导入的书签”分组；顶层收藏栏不被删除。
  const rootEntry = byTitle.get("顶层书签");
  assert.equal(rootEntry.folderKey, "");
  assert.equal(rootEntry.folderLabel, "");
  assert.equal(rootEntry.folderPath.length, 0);
  assert.equal(byTitle.get("示例站点").folderLabel, "书签栏");
  assert.equal(byTitle.get("文档 & 查询").folderLabel, "书签栏 / 工作 / 文档");

  // 两个同名“文档”目录按节点身份分开，不能按标题合并。
  const docA = byTitle.get("文档 & 查询");
  const docB = byTitle.get("同名目录中的链接");
  assert.equal(docA.folderLabel, docB.folderLabel);
  assert.notEqual(docA.folderKey, docB.folderKey);
  assert.equal(docA.folderKey.split("/").length, 3);

  // 文件夹名本身含 " / " 与真实嵌套路径标签相同，但节点键不同。
  const realNested = byTitle.get("个人主页");
  const slashName = byTitle.get("带分隔符的目录");
  assert.equal(realNested.folderLabel, "书签栏 / 工作 / 个人");
  assert.equal(slashName.folderLabel, "书签栏 / 工作 / 个人");
  assert.notEqual(realNested.folderKey, slashName.folderKey);

  // folderPath 由 {nodeId, name} 组成，nodeId 在本次解析中唯一。
  const nodeIds = result.folders.map((folder) => folder.nodeId);
  assert.equal(new Set(nodeIds).size, nodeIds.length);
  assert.deepEqual(
    docA.folderPath.map((part) => part.name),
    ["书签栏", "工作", "文档"],
  );
  assert.equal(result.entries[0].sourceOrder, 0);
  assert.deepEqual(result.entries.map((entry) => entry.sourceOrder), [
    ...Array.from({ length: 17 }, (_, index) => index),
  ]);
});

test("Edge 风格样例：省略闭合标签、H3 后直接跟 DL、无引号 HREF 与 DD 描述", () => {
  const result = parseBookmarks(edgeHtml);
  assert.equal(result.ok, true);
  assert.deepEqual(result.counts, {
    links: 6,
    valid: 6,
    invalid: 0,
    folders: 3,
    anonymousFolders: 0,
    maxDepth: 2,
  });
  const titles = result.entries.map((entry) => entry.title);
  assert.deepEqual(titles, [
    "Edge 链接 A",
    "Edge 链接 B",
    "未加引号的链接 C",
    "重复的链接 C",
    "实体链接 D",
    "顶层链接",
  ]);
  assert.equal(result.entries[2].url, "https://edge.example.com/c");
  assert.equal(result.entries[4].url, "https://edge.example.com/d&e");
  // DD 描述不会成为标题，也不会混入 H3 目录名。
  assert.equal(result.entries[1].folderLabel, "收藏夹栏");
  assert.equal(result.entries[2].folderLabel, "收藏夹栏 / 资料");
  assert.equal(result.entries[4].folderLabel, "收藏夹栏 / 资料");
  assert.notEqual(result.entries[2].folderKey, result.entries[4].folderKey);
  assert.ok(result.entries.every((entry) => !entry.title.includes("说明文字")));
});

test("Firefox 风格样例：描述、ICON/TAGS、匿名和空标题文件夹、默认端口统一", () => {
  const result = parseBookmarks(firefoxHtml);
  assert.equal(result.ok, true);
  assert.deepEqual(result.counts, {
    links: 8,
    valid: 8,
    invalid: 0,
    folders: 7,
    anonymousFolders: 2,
    maxDepth: 3,
  });
  const byTitle = new Map(result.entries.map((entry) => [entry.title, entry]));
  assert.equal(byTitle.get("Firefox 示例").folderLabel, "Bookmarks Toolbar");
  assert.equal(byTitle.get("归档条目").folderLabel, "Bookmarks Toolbar / 研究 / 归档");
  assert.equal(byTitle.get("待整理链接").folderLabel, "未整理");
  // 空 H3 与缺失 H3 的目录分别编号，名称为匿名占位。
  assert.equal(byTitle.get("空标题目录链接").folderLabel, "未整理 / 未命名文件夹 1");
  assert.equal(byTitle.get("匿名目录链接").folderLabel, "未整理 / 未命名文件夹 2");
  assert.equal(urlKey(byTitle.get("统一主机名").url), "https://example.com/");
  // OPTIONS_TEXT 与 ICON 等属性被忽略，不会影响标题或地址。
  assert.equal(byTitle.get("Firefox 示例").url, "https://firefox.example.com/");
  assert.ok(result.entries.every((entry) => !/data:image/.test(entry.url)));
  assert.equal(byTitle.get("顶层链接").folderKey, "");
});

test("解析兼容 BOM、空目录和异常输入；没有目录结构时整份报错", () => {
  const withBom = parseBookmarks("\ufeff" + duplicateHtml);
  const withoutBom = parseBookmarks(duplicateHtml);
  assert.deepEqual(withBom, withoutBom);

  const empty = parseBookmarks("<DL><p></DL>");
  assert.equal(empty.ok, true);
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.counts.links, 0);

  for (const bad of [
    "",
    "<html><body><h1>Bookmarks</h1></body></html>",
    '<a href="https://example.com/">孤立链接</a>',
    null,
    undefined,
    42,
  ]) {
    const result = parseBookmarks(bad);
    assert.equal(result.ok, false);
    assert.equal(result.entries.length, 0);
    assert.equal(result.folders.length, 0);
    assert.ok(result.error && result.error.code);
  }
  assert.equal(parseBookmarks("").error.code, "NO_STRUCTURE");
  assert.equal(parseBookmarks(null).error.code, "INVALID_INPUT");
  // 有目录列表但目录为空时仍是可识别结构；DL 之外的链接被忽略，不自动并入。
  const outside = parseBookmarks("<DL></DL><A HREF='https://example.com/'>DL 外的链接</A>");
  assert.equal(outside.ok, true);
  assert.equal(outside.entries.length, 0);
});

test("恶意样例：忽略脚本/样式/框架与图标，拒绝不安全链接，标题保持纯文本", async () => {
  const result = parseBookmarks(hostileHtml);
  assert.equal(result.ok, true);
  assert.deepEqual(result.counts, {
    links: 9,
    valid: 3,
    invalid: 6,
    folders: 1,
    anonymousFolders: 0,
    maxDepth: 1,
  });
  const titles = result.entries.map((entry) => entry.title);
  assert.ok(!titles.includes("evil"), "SCRIPT 中的假链接不得进入结果");
  assert.ok(!result.entries.some((entry) => entry.url.includes("tracker.invalid")));
  assert.ok(!result.entries.some((entry) => entry.url.includes("evil.invalid")));
  assert.deepEqual(
    result.entries.filter((entry) => entry.valid).map((entry) => entry.title),
    ["安全链接", "查询链接", "带注入标题的目录链接"],
  );
  for (const entry of result.entries.filter((item) => !item.valid)) {
    assert.match(entry.reason, /URL/);
  }
  // 标题里的标签样式字符只是文本，不被解析成节点。
  const injected = result.folders.find((folder) => folder.name.includes("<img"));
  assert.ok(injected, "目录名中的 <img ...> 应保留为纯文本");
  assert.equal(injected.name, "<img src=x onerror=alert(1)>");
  assert.equal(result.entries.at(-1).title, "带注入标题的目录链接");
  assert.equal(result.entries.at(-1).folderLabel, "<img src=x onerror=alert(1)>");
});

test("注释中的假书签被忽略，引号内的 > 与未知属性不截断标签", () => {
  const html =
    '<DL><p><!-- <DT><A HREF="https://evil.invalid/">注释里的假链接</A> -->' +
    `<DT><A ICON='data:image/svg+xml,<svg x="1"></svg>' HREF="https://example.com/?q=a&amp;b=2" TITLE="a > b">带尖括号</A></DL>`;
  const result = parseBookmarks(html);
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].title, "带尖括号");
  assert.equal(result.entries[0].url, "https://example.com/?q=a&b=2");
  assert.equal(result.entries[0].valid, true);
  assert.ok(!result.entries.some((entry) => entry.url.includes("evil.invalid")));
});

test("解析和打开文件都不发起网络请求，也不把导入内容当 HTML 插入", async () => {
  const calls = [];
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, "fetch");
  const originalXhr = Object.getOwnPropertyDescriptor(globalThis, "XMLHttpRequest");
  const define = (key, value) =>
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  define("fetch", (...args) => {
    calls.push(["fetch", args[0]]);
    throw new Error("不应发起网络请求");
  });
  define("XMLHttpRequest", class {
    constructor() {
      calls.push(["xhr"]);
      throw new Error("不应发起网络请求");
    }
  });
  try {
    parseBookmarks(hostileHtml);
    const host = createHost({ modules: [], revision: 0 });
    const ok = await host.openFile(fakeFile(hostileHtml, "hostile.html"));
    assert.equal(ok, true);
    assert.equal(host.plan.summary.invalid, 6);
    assert.equal(calls.length, 0);
  } finally {
    if (originalFetch) Object.defineProperty(globalThis, "fetch", originalFetch);
    else delete globalThis.fetch;
    if (originalXhr) Object.defineProperty(globalThis, "XMLHttpRequest", originalXhr);
    else delete globalThis.XMLHttpRequest;
  }

  // 模板只使用文本插值，不绑定导入地址到 href/src，不使用 v-html。
  const template = BookmarkImport.template;
  assert.doesNotMatch(template, /\bv-html\b/i);
  assert.doesNotMatch(template, /<img\b/i);
  assert.doesNotMatch(template, /\bhref\s*=/i);
  assert.doesNotMatch(template, /\bsrc\s*=/i);
  // 组件、解析和合并模块本身不引用 DOM、网络、存储或 HTML 注入 API。
  for (const moduleSource of [sourceText, parserSource, mergeSource]) {
    assert.doesNotMatch(moduleSource, /\bfetch\s*\(/);
    assert.doesNotMatch(moduleSource, /\bXMLHttpRequest\b/);
    assert.doesNotMatch(moduleSource, /\bDOMParser\b/);
    assert.doesNotMatch(moduleSource, /\.innerHTML\b/);
    assert.doesNotMatch(moduleSource, /\binsertAdjacentHTML\b/);
    assert.doesNotMatch(moduleSource, /\blocalStorage\b/);
    assert.doesNotMatch(moduleSource, /\bsessionStorage\b/);
  }
});

test("超限保护：10 MiB、10,000 个链接和 32 层目录整批停止；边界值可用", () => {
  const tooLarge = parseBookmarks("a".repeat(MAX_BOOKMARK_BYTES + 1));
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.error.code, "TOO_LARGE");
  assert.equal(tooLarge.entries.length, 0);

  const tooMany = parseBookmarks(nodesWithLinks(MAX_BOOKMARK_LINKS + 1));
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.error.code, "TOO_MANY_LINKS");
  assert.equal(tooMany.entries.length, 0);

  const tooDeep = parseBookmarks(nodesOfDepth(33));
  assert.equal(tooDeep.ok, false);
  assert.equal(tooDeep.error.code, "TOO_DEEP");
  assert.equal(tooDeep.entries.length, 0);
  assert.equal(tooDeep.folders.length, 0);

  const atLimitDepth = parseBookmarks(nodesOfDepth(32));
  assert.equal(atLimitDepth.ok, true);
  assert.equal(atLimitDepth.counts.maxDepth, 32);
  assert.equal(atLimitDepth.entries.length, 1);
  assert.equal(atLimitDepth.entries[0].folderPath.length, 32);

  const atLimitLinks = parseBookmarks(nodesWithLinks(MAX_BOOKMARK_LINKS));
  assert.equal(atLimitLinks.ok, true);
  assert.equal(atLimitLinks.entries.length, MAX_BOOKMARK_LINKS);
});

test("空 DL 嵌套受深度与文件夹总量限制，畸形目录不能无限创建节点", () => {
  let nested = "<DL><p>";
  for (let level = 0; level < 33; level += 1) nested += "<DL><p>";
  for (let level = 0; level < 34; level += 1) nested += "</DL><p>";
  const deep = parseBookmarks(nested);
  assert.equal(deep.ok, false);
  assert.equal(deep.error.code, "TOO_DEEP");
  assert.equal(deep.entries.length, 0);
  assert.equal(deep.folders.length, 0);

  // 32 层空目录仍可用，没有链接也不算结构失败。
  let allowed = "<DL><p>";
  for (let level = 0; level < 32; level += 1) allowed += "<DT><H3>空</H3><DL><p>";
  for (let level = 0; level <= 32; level += 1) allowed += "</DL><p>";
  const ok = parseBookmarks(allowed);
  assert.equal(ok.ok, true);
  assert.equal(ok.counts.maxDepth, 32);
  assert.equal(ok.entries.length, 0);

  // 横向堆叠上万空目录也会在达到总量上限时整批停止。
  const flood = "<DL><p>" + "<DT><DL><p></DL><p>".repeat(MAX_BOOKMARK_FOLDERS + 1) + "</DL><p>";
  const wide = parseBookmarks(flood);
  assert.equal(wide.ok, false);
  assert.equal(wide.error.code, "TOO_MANY_FOLDERS");
  assert.equal(wide.entries.length, 0);
  assert.equal(wide.folders.length, 0);
});

// ---------------------------------------------------------------------------
// 合并计划 §6.2
// ---------------------------------------------------------------------------

test("§6.2 可复核示例默认预览为新增 2、已存在 1、本批重复 1、无效 1", () => {
  const parsed = parseBookmarks(duplicateHtml);
  const current = currentWithExample();
  const plan = planMerge(current, parsed.entries, {});
  assert.deepEqual(
    {
      add: plan.summary.add,
      existing: plan.summary.existing,
      duplicate: plan.summary.duplicate,
      invalid: plan.summary.invalid,
      excluded: plan.summary.excluded,
    },
    { add: 2, existing: 1, duplicate: 1, invalid: 1, excluded: 0 },
  );
  assert.equal(plan.canConfirm, true);
  assert.deepEqual(
    plan.entries.map((entry) => entry.status),
    ["existing", "add", "duplicate", "add", "invalid"],
  );
  assert.equal(plan.entries[0].conflict.kind, "existing");
  assert.equal(plan.entries[0].conflict.moduleTitle, "已有");
  assert.equal(plan.entries[0].conflict.linkTitle, "原有 Example");
  assert.equal(plan.entries[2].conflict.kind, "batch");
  assert.equal(plan.entries[2].conflict.index, 1);

  assert.equal(plan.modules.length, 2);
  assert.notEqual(plan.modules[0], current[0], "合并后的模块必须是与旧数据分离的副本");
  assert.deepEqual(plan.modules[0], current[0], "已有模块必须原样保留");
  assert.deepEqual(
    plan.modules[1].links.map((item) => item.url),
    ["https://example.com/docs", "https://example.com/docs#api"],
  );
  assert.equal(plan.modules[1].title, "工作 / 文档");
  assert.equal(plan.modules[1].collapsed, false);
  for (const item of plan.modules[1].links) {
    assert.equal(Number.isSafeInteger(item.id) && item.id > 0, true);
    assert.deepEqual(item.aliases, []);
    assert.equal(item.iconType, "fa");
    assert.equal(item.icon, "fa-link");
  }
  assert.equal(new Set(plan.modules[1].links.map((item) => item.id)).size, 2);
  // 输入条目和当前模块都不被修改。
  assert.deepEqual(current, currentWithExample());
  assert.equal(parsed.entries.length, 5);
  assert.equal(parsed.entries[1].status, undefined);
});

test("重复导入不增长；重导后全部变为已存在且不创建空模块", () => {
  const parsed = parseBookmarks(duplicateHtml);
  const current = currentWithExample();
  const first = planMerge(current, parsed.entries, {});
  const second = planMerge(first.modules, parsed.entries, {});
  assert.equal(second.summary.add, 0);
  assert.equal(second.summary.existing, 4);
  assert.equal(second.summary.duplicate, 0);
  assert.equal(second.summary.invalid, 1);
  assert.equal(second.canConfirm, false);
  assert.equal(second.modules.length, first.modules.length);
  assert.deepEqual(second.modules, first.modules);
  assert.equal(second.groups[0].counts.add, 0);
  assert.equal(second.groups[0].target.moduleId, null, "无新增的分组不创建模块");
});

test("取消勾选首条后，下一条重复记录可被选入；无效项不可强制加入", () => {
  const parsed = parseBookmarks(duplicateHtml);
  const current = currentWithExample();
  const withoutFirst = planMerge(current, parsed.entries, { excluded: [1] });
  assert.equal(withoutFirst.summary.add, 2);
  assert.equal(withoutFirst.summary.excluded, 1);
  assert.equal(withoutFirst.summary.duplicate, 0);
  assert.equal(withoutFirst.summary.invalid, 1);
  assert.equal(withoutFirst.entries[1].status, "excluded");
  assert.equal(withoutFirst.entries[2].status, "add");
  assert.deepEqual(
    withoutFirst.modules[1].links.map((item) => item.url),
    ["https://example.com/docs", "https://example.com/docs#api"],
  );

  const invalidForced = planMerge(current, parsed.entries, { keepDuplicates: [4] });
  assert.equal(invalidForced.entries[4].status, "invalid");
  assert.equal(invalidForced.summary.invalid, 1);
  assert.equal(invalidForced.summary.add, 2);
  assert.equal(invalidForced.entries.some((entry) => entry.forced), false);
});

test("冲突项可以显式保留，分配独立编号且不覆盖旧标题和别名；撤销后禁用确认", () => {
  const parsed = parseBookmarks(duplicateHtml);
  const current = currentWithExample();
  const forcedDuplicate = planMerge(current, parsed.entries, { keepDuplicates: [2] });
  assert.equal(forcedDuplicate.summary.add, 3);
  assert.equal(forcedDuplicate.summary.duplicate, 0);
  assert.equal(forcedDuplicate.summary.forced, 1);
  assert.equal(forcedDuplicate.entries[2].status, "add");
  assert.equal(forcedDuplicate.entries[2].forced, true);
  const docs = forcedDuplicate.modules[1].links.filter(
    (item) => item.url === "https://example.com/docs",
  );
  assert.equal(docs.length, 2);
  assert.notEqual(docs[0].id, docs[1].id);

  const forcedExisting = planMerge(current, parsed.entries, { keepDuplicates: [0] });
  assert.equal(forcedExisting.summary.add, 3);
  assert.equal(forcedExisting.summary.existing, 0);
  assert.equal(forcedExisting.summary.forced, 1);
  assert.equal(forcedExisting.entries[0].forced, true);
  assert.equal(forcedExisting.modules[0].links[0].title, "原有 Example");
  assert.deepEqual(forcedExisting.modules[0].links[0].aliases, ["ex"]);
  assert.equal(forcedExisting.modules[0].links[0].icon, "fa-github");
  const newExample = forcedExisting.modules[1].links.find(
    (item) => item.url === "https://EXAMPLE.com:443",
  );
  assert.ok(newExample);
  assert.equal(forcedExisting.modules[0].links.length, 1, "旧收藏不因强制保留而改变");
  assert.equal(newExample.id, 1, "新模块内独立编号");
  assert.deepEqual(newExample.aliases, []);
});

test("全部重复时确认禁用，显式保留一条后启用，撤销后再次禁用", () => {
  const parsed = parseBookmarks(duplicateHtml);
  const current = currentWithExample();
  const merged = planMerge(current, parsed.entries, {});
  const entries = parseBookmarks(duplicateHtml).entries;
  const allExisting = planMerge(merged.modules, entries, {});
  assert.equal(allExisting.summary.add, 0);
  assert.equal(allExisting.canConfirm, false);
  assert.equal(allExisting.summary.existing, 4);

  const kept = planMerge(merged.modules, entries, { keepDuplicates: [1] });
  assert.equal(kept.summary.add, 1);
  assert.equal(kept.summary.forced, 1);
  assert.equal(kept.canConfirm, true);

  const revoked = planMerge(merged.modules, entries, { keepDuplicates: [] });
  assert.equal(revoked.canConfirm, false);
  assert.equal(revoked.summary.add, 0);
});

test("按文件夹路径分组：同名目录按节点身份分别建组，重名/分隔符冲突加后缀并展示序号", () => {
  const parsed = parseBookmarks(chromeHtml);
  const plan = planMerge([], parsed.entries, {});
  assert.equal(plan.summary.add, 11);
  assert.equal(plan.summary.duplicate, 2);
  assert.equal(plan.summary.invalid, 4);
  assert.equal(plan.summary.existing, 0);
  assert.equal(plan.groups.length, 6);

  const labelCounts = new Map();
  for (const group of plan.groups) {
    labelCounts.set(group.baseTitle, (labelCounts.get(group.baseTitle) || 0) + 1);
  }
  // 两个同名目录、以及“工作 / 个人”两种来源的重名路径。
  assert.equal(labelCounts.get("书签栏 / 工作 / 文档"), 2);
  assert.equal(labelCounts.get("书签栏 / 工作 / 个人"), 2);
  assert.equal(labelCounts.get("书签栏"), 1);
  assert.equal(labelCounts.get(DEFAULT_ROOT_MODULE_TITLE), 1);

  const docGroups = plan.groups.filter((group) => group.baseTitle === "书签栏 / 工作 / 文档");
  assert.equal(new Set(docGroups.map((group) => group.key)).size, 2);
  assert.deepEqual(docGroups.map((group) => group.duplicateIndex), [1, 2]);
  assert.ok(docGroups.every((group) => group.sameNameCount === 2));
  assert.deepEqual(
    docGroups.map((group) => group.target.moduleTitle),
    ["书签栏 / 工作 / 文档", "书签栏 / 工作 / 文档 (2)"],
  );
  assert.deepEqual(
    docGroups.map((group) => group.counts.add),
    [3, 1],
  );

  const personalGroups = plan.groups.filter((group) => group.baseTitle === "书签栏 / 工作 / 个人");
  assert.deepEqual(
    personalGroups.map((group) => group.target.moduleTitle),
    ["书签栏 / 工作 / 个人", "书签栏 / 工作 / 个人 (2)"],
  );
  assert.notEqual(personalGroups[0].key, personalGroups[1].key);
  assert.equal(personalGroups[0].counts.add, 1);
  assert.equal(personalGroups[1].counts.add, 3);

  // 新模块按首次出现顺序追加。
  assert.deepEqual(
    plan.modules.map((module) => module.title),
    [
      "书签栏",
      "书签栏 / 工作 / 文档",
      "书签栏 / 工作 / 文档 (2)",
      "书签栏 / 工作 / 个人",
      "书签栏 / 工作 / 个人 (2)",
      "导入的书签",
    ],
  );
  // 目录内按书签原始顺序追加。
  assert.deepEqual(
    plan.modules[1].links.map((item) => item.url),
    [
      "https://example.com/docs?a=1&b=2",
      "https://example.com/docs?a=1&b=2#api",
      "https://docs.example.org/guide",
    ],
  );
  // 根书签进入“导入的书签”分组。
  assert.deepEqual(
    plan.modules.at(-1).links.map((item) => item.title),
    ["顶层书签"],
  );
});

test("路径与现有模块同名时默认新建并加后缀，显式选择后才追加到现有模块", () => {
  const parsed = parseBookmarks(chromeHtml);
  const current = [
    {
      id: 7,
      title: "书签栏 / 工作 / 文档",
      collapsed: true,
      links: [link(1, "https://existing.example.com/", "已有链接")],
    },
  ];
  const plan = planMerge(current, parsed.entries, {});
  const docGroups = plan.groups.filter((group) => group.baseTitle === "书签栏 / 工作 / 文档");
  assert.deepEqual(
    docGroups.map((group) => group.target.moduleTitle),
    ["书签栏 / 工作 / 文档 (2)", "书签栏 / 工作 / 文档 (3)"],
  );
  assert.ok(docGroups.every((group) => group.existingSameName === true));
  assert.equal(docGroups.every((group) => group.target.type === "new"), true);
  assert.deepEqual(plan.modules[0], current[0], "同名现有模块默认不被合并");
  assert.equal(plan.modules.length, 7);

  // 只把第一个“文档”分组显式追加到现有模块 7。
  const targetKey = docGroups[0].key;
  const merged = planMerge(current, parsed.entries, {
    groupTargets: { [targetKey]: { type: "existing", moduleId: 7 } },
  });
  const chosen = merged.groups.find((group) => group.key === targetKey);
  assert.equal(chosen.target.type, "existing");
  assert.equal(chosen.target.moduleId, 7);
  assert.equal(chosen.target.moduleTitle, "书签栏 / 工作 / 文档");
  assert.equal(chosen.existingSameName, false);
  // 现有模块保留折叠状态、旧链接和顺序，新链接按原始顺序追加在末尾。
  const targetModule = merged.modules.find((module) => module.id === 7);
  assert.equal(targetModule.collapsed, true);
  assert.deepEqual(
    targetModule.links.map((item) => item.url),
    [
      "https://existing.example.com/",
      "https://example.com/docs?a=1&b=2",
      "https://example.com/docs?a=1&b=2#api",
      "https://docs.example.org/guide",
    ],
  );
  assert.equal(targetModule.links[0].title, "已有链接");
  // 只有被跳过的分组不创建：第二个“文档”分组仍新建为 (2)。
  assert.equal(merged.modules.some((module) => module.title === "书签栏 / 工作 / 文档 (3)"), false);
  assert.equal(
    merged.groups.find((group) => group.key !== targetKey && group.baseTitle === "书签栏 / 工作 / 文档")
      .target.moduleTitle,
    "书签栏 / 工作 / 文档 (2)",
  );
});

test("仅有跳过项的分组不创建模块；统计随勾选和目标重算", () => {
  const html =
    '<DL><p><DT><A HREF="https://root.example.com/">根</A>' +
    '<DT><H3>空分组</H3><DL><p><DT><A HREF="https://folder.example.com/">目录</A></DL><p></DL><p>';
  const parsed = parseBookmarks(html);
  assert.equal(parsed.entries.length, 2);
  // 只取消根书签：根分组不创建，目录分组照常创建。
  const rootExcluded = planMerge([], parsed.entries, { excluded: [0] });
  assert.equal(rootExcluded.summary.add, 1);
  assert.equal(rootExcluded.summary.excluded, 1);
  assert.equal(rootExcluded.modules.length, 1);
  assert.equal(rootExcluded.modules[0].title, "空分组");
  const rootGroup = rootExcluded.groups.find((group) => group.key === "");
  assert.equal(rootGroup.counts.add, 0);
  assert.equal(rootGroup.target.moduleId, null);

  // 全部取消：不创建任何模块，确认禁用。
  const none = planMerge([], parsed.entries, { excluded: [0, 1] });
  assert.equal(none.summary.add, 0);
  assert.equal(none.modules.length, 0);
  assert.equal(none.canConfirm, false);
});

test("全部追加到一个模块：可直接追加到落点模块，也可新建或选择同名新模块", () => {
  const parsed = parseBookmarks(firefoxHtml);
  const current = [
    {
      id: 3,
      title: "落点",
      collapsed: false,
      links: [link(1, "https://firefox.example.com/root", "已有根链接")],
    },
  ];
  const singleExisting = planMerge(current, parsed.entries, { mode: "single", targetModuleId: 3 });
  assert.equal(singleExisting.groups.length, 1);
  assert.equal(singleExisting.groups[0].target.type, "existing");
  assert.equal(singleExisting.groups[0].target.moduleId, 3);
  assert.equal(singleExisting.summary.add, 7, "落点中的已有链接应跳过");
  assert.equal(singleExisting.modules.length, 1);
  assert.equal(singleExisting.modules[0].links.length, 8);
  assert.equal(singleExisting.modules[0].links[0].title, "已有根链接");

  const singleNew = planMerge(current, parsed.entries, { mode: "single", targetModuleId: null });
  assert.equal(singleNew.groups[0].target.type, "new");
  assert.equal(singleNew.groups[0].target.moduleTitle, DEFAULT_ROOT_MODULE_TITLE);
  assert.equal(singleNew.modules.length, 2);
  assert.equal(singleNew.modules[1].title, DEFAULT_ROOT_MODULE_TITLE);

  const withRootTitle = [
    ...current,
    { id: 4, title: DEFAULT_ROOT_MODULE_TITLE, collapsed: false, links: [] },
  ];
  const conflicted = planMerge(withRootTitle, parsed.entries, { mode: "single", targetModuleId: null });
  assert.equal(conflicted.groups[0].target.moduleTitle, `${DEFAULT_ROOT_MODULE_TITLE} (2)`);
  assert.equal(conflicted.groups[0].existingSameName, true);

  // 非数字或不存在的目标模块 ID 走新建，不静默写入其他模块。
  const fallback = planMerge(current, parsed.entries, { mode: "single", targetModuleId: 999 });
  assert.equal(fallback.groups[0].target.type, "new");
  assert.equal(fallback.modules.length, 2);
});

test("相同 URL 仅按标准序列化去重，不按标题去重，也不追踪重定向", () => {
  const html =
    '<DL><p><DT><A HREF="https://example.com/">标题 A</A>' +
    '<DT><A HREF="https://EXAMPLE.com:443">标题 B</A>' +
    '<DT><A HREF="https://example.com/docs">文档</A>' +
    '<DT><A HREF="https://example.com/docs/">文档斜杠</A>' +
    '<DT><A HREF="https://example.com/docs#a">章节 A</A>' +
    '<DT><A HREF="https://example.com/docs#b">章节 B</A>' +
    '<DT><A HREF="https://example.com/?q=a">查询 A</A>' +
    '<DT><A HREF="https://example.com/?q=b">查询 B</A>' +
    '<DT><H3>其他</H3><DL><p><DT><A HREF="https://example.com/">同址另一模块</A></DL><p></DL><p>';
  const parsed = parseBookmarks(html);
  const plan = planMerge([], parsed.entries, {});
  assert.equal(plan.summary.add, 7, "仅大小写/默认端口相同的根地址视为同批重复");
  assert.equal(plan.summary.duplicate, 2, "根地址与同址另一模块各重复一次");
  assert.equal(plan.entries[0].title, "标题 A");
  assert.equal(plan.entries[1].status, "duplicate");
  assert.equal(plan.entries[8].status, "duplicate");
  // 不同路径、尾斜杠、章节和查询参数全部允许保留。
  for (const index of [2, 3, 4, 5, 6, 7]) {
    assert.notEqual(plan.entries[index].status, "duplicate", `条目 ${index}`);
  }
});

test("planMerge 深拷贝 Vue 代理数据，不泄漏代理、不修改旧数据，返回值可结构化克隆", () => {
  const raw = [
    {
      id: 1,
      title: "已有",
      collapsed: true,
      links: [
        link(1, "https://example.com/", "原有", { aliases: ["ex"] }),
        link(5, "https://other.example.com/", "其他"),
      ],
    },
  ];
  const proxied = reactive(raw);
  const parsed = parseBookmarks(duplicateHtml);
  const plan = planMerge(proxied, parsed.entries, {});
  assert.equal(plan.modules.length, 2);
  assert.equal(utilTypes.isProxy(plan.modules), false);
  assert.equal(utilTypes.isProxy(plan.modules[0]), false);
  assert.equal(utilTypes.isProxy(plan.modules[0].links), false);
  assert.equal(utilTypes.isProxy(plan.modules[0].links[0]), false);
  assert.equal(utilTypes.isProxy(plan.modules[0].links[0].aliases), false);
  const cloned = structuredClone(plan.modules);
  assert.deepEqual(cloned, plan.modules);

  // 修改返回值不影响输入，输入也没有被写入。
  plan.modules[0].links[0].title = "被修改";
  plan.modules[0].links[0].aliases.push("changed");
  plan.modules[1].title = "被修改的模块";
  assert.equal(raw[0].links[0].title, "原有");
  assert.deepEqual(raw[0].links[0].aliases, ["ex"]);
  assert.equal(raw.length, 1);
  assert.deepEqual(raw[0].collapsed, true);

  // 新模块/新链接编号不与已有编号冲突。
  const ids = planMerge(proxied, parsed.entries, {}).modules.map((module) => module.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => Number.isSafeInteger(id) && id > 0));
});

test("entriesFromLinks 规范化外部拖入链接：空标题回退主机名，无效项保留原因", () => {
  const result = entriesFromLinks([
    { title: "", url: "https://example.com/a?x=1" },
    { title: " 带  空格 的标题 ", url: " https://example.com/b " },
    { title: "脚本", url: "javascript:alert(1)" },
    { url: "" },
    null,
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 5);
  assert.equal(result.entries[0].title, "example.com");
  assert.equal(result.entries[0].valid, true);
  assert.equal(result.entries[1].title, "带 空格 的标题");
  assert.equal(result.entries[1].url, "https://example.com/b");
  assert.equal(result.entries[2].valid, false);
  assert.equal(result.entries[2].reason, "INVALID_URL");
  assert.equal(result.entries[3].valid, false);
  assert.equal(result.entries[3].reason, "EMPTY_URL");
  assert.equal(result.entries[4].valid, false);
  assert.equal(result.entries[0].folderKey, "");
  assert.equal(result.entries[0].folderLabel, "");
  assert.equal(entriesFromLinks([]).entries.length, 0);
  assert.equal(entriesFromLinks("not-an-array").ok, false);
  const tooMany = entriesFromLinks(Array.from({ length: MAX_BOOKMARK_LINKS + 1 }, () => ({})));
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.error.code, "TOO_MANY_LINKS");
});

// ---------------------------------------------------------------------------
// Vue 组件行为（不依赖 Vue 运行时，用最小宿主模拟 ref 与事件）
// ---------------------------------------------------------------------------

test("组件导出为 Vue 3 Options API 内联模板组件，接口和集成属性符合约定", () => {
  assert.equal(BookmarkImport.name, "BookmarkImport");
  assert.ok(BookmarkImport.props.modules);
  assert.ok(BookmarkImport.props.revision);
  assert.equal(BookmarkImport.props.modules.type, Array);
  assert.deepEqual(BookmarkImport.emits, ["merge"]);
  assert.equal(typeof BookmarkImport.template, "string");
  assert.equal(typeof BookmarkImport.data, "function");
  assert.equal(typeof BookmarkImport.methods.openFile, "function");
  assert.equal(typeof BookmarkImport.methods.openEntries, "function");
  assert.equal(typeof BookmarkImport.methods.confirmMerge, "function");
  assert.match(BookmarkImport.template, /type="file"/);
  assert.match(BookmarkImport.template, /accept="\.html,\.htm,text\/html"/);
  assert.match(BookmarkImport.template, /工?具?目标模块设置|目标模块设置/);
  assert.match(BookmarkImport.template, /仍然添加/);
  assert.match(BookmarkImport.template, /重新确认预览/);
  assert.match(BookmarkImport.template, /aria-label/);
});

test("openFile 读取 UTF-8、显示预览并按当前配置计算，确认 emit merge 与当前 revision", async () => {
  const modules = currentWithExample();
  const host = createHost({ modules, revision: 7 });
  const ok = await host.openFile(fakeFile(duplicateHtml, "duplicate-sample.html"));
  assert.equal(ok, true);
  assert.equal(host.hasPreview, true);
  assert.equal(host.sourceLabel, "duplicate-sample.html");
  assert.equal(host.entries.length, 5);
  assert.equal(host.mode, "folders");
  assert.deepEqual(
    {
      add: host.plan.summary.add,
      existing: host.plan.summary.existing,
      duplicate: host.plan.summary.duplicate,
      invalid: host.plan.summary.invalid,
    },
    { add: 2, existing: 1, duplicate: 1, invalid: 1 },
  );
  assert.equal(host.canConfirm, true);
  assert.equal(host.confirmLabel, "确认合并 2 条链接");
  assert.equal(host.loading, false);

  assert.equal(host.confirmMerge(), true);
  assert.equal(host.emitted.length, 1);
  assert.equal(host.emitted[0].event, "merge");
  const payload = host.emitted[0].payload;
  assert.equal(payload.revision, 7);
  assert.equal(payload.modules.length, 2);
  // emit 的计划不直接修改旧数据；成功由父组件提交并关闭设置弹窗。
  assert.equal(modules.length, 1);
  assert.equal(modules[0].links.length, 1);
  assert.notEqual(payload.modules[0], modules[0]);
  assert.deepEqual(
    payload.modules[1].links.map((item) => item.url),
    ["https://example.com/docs", "https://example.com/docs#api"],
  );
  assert.deepEqual(modules, currentWithExample());
});

test("openFile 拒绝超限文件、非 UTF-8 内容、无结构文件和空选择", async () => {
  const host = createHost({ modules: [], revision: 0 });

  let readCalled = false;
  const tooBig = {
    name: "huge.html",
    size: MAX_BOOKMARK_BYTES + 1,
    async arrayBuffer() {
      readCalled = true;
      return new ArrayBuffer(0);
    },
  };
  assert.equal(await host.openFile(tooBig), false);
  assert.equal(readCalled, false, "超限文件不应被读入内存");
  assert.equal(host.entries, null);
  assert.match(host.localError, /10 MiB/);
  assert.equal(host.loading, false);

  assert.equal(await host.openFile(fakeFile(new Uint8Array([0xff, 0xfe, 0xff]), "bad.html")), false);
  assert.equal(host.entries, null);
  assert.match(host.localError, /UTF-8/);

  assert.equal(await host.openFile(fakeFile("<html><body>没有书签</body></html>", "plain.html")), false);
  assert.equal(host.entries, null);
  assert.match(host.localError, /目录列表/);

  assert.equal(await host.openFile(null), false);
  assert.match(host.localError, /选择书签/);

  // 只有合法空目录时仍显示预览，但无可新增项。
  assert.equal(await host.openFile(fakeFile("<DL><p></DL>", "empty.html")), true);
  assert.equal(host.hasPreview, true);
  assert.equal(host.entries.length, 0);
  assert.equal(host.canConfirm, false);
  assert.equal(host.confirmMerge(), false);
  assert.equal(host.emitted.length, 0);
});

test("并发打开文件时只有最后一次请求生效；取消会废弃在途结果", async () => {
  const host = createHost({ modules: [], revision: 0 });
  const first = createDeferred();
  const second = createDeferred();
  const fileA = {
    name: "chrome.html",
    size: 20,
    async arrayBuffer() {
      await first.promise;
      return new TextEncoder().encode(chromeHtml).buffer;
    },
  };
  const fileB = {
    name: "firefox.html",
    size: 20,
    async arrayBuffer() {
      await second.promise;
      return new TextEncoder().encode(firefoxHtml).buffer;
    },
  };
  const pendingA = host.openFile(fileA);
  assert.equal(host.loading, true);
  const pendingB = host.openFile(fileB);
  assert.equal(host.loading, true);
  second.resolve();
  assert.equal(await pendingB, true);
  assert.equal(host.loading, false);
  assert.equal(host.sourceLabel, "firefox.html");
  first.resolve();
  assert.equal(await pendingA, false);
  assert.equal(host.sourceLabel, "firefox.html", "旧请求不得覆盖新预览");
  assert.equal(host.entries.length, 8);

  // 取消后旧请求完成也不得复活预览。
  const third = createDeferred();
  const fileC = {
    name: "chrome.html",
    size: 20,
    async arrayBuffer() {
      await third.promise;
      return new TextEncoder().encode(chromeHtml).buffer;
    },
  };
  const pendingC = host.openFile(fileC);
  host.closePreview();
  assert.equal(host.hasPreview, false);
  third.resolve();
  assert.equal(await pendingC, false);
  assert.equal(host.hasPreview, false);
});

test("openEntries 接受 [{title,url}] 与模块 ID：默认落点 single 模式，null 新建", () => {
  const modules = currentWithExample();
  const host = createHost({ modules, revision: 2 });
  const ok = host.openEntries(
    [
      { title: "", url: "https://example.com/new" },
      { title: "脚本", url: "javascript:alert(1)" },
    ],
    1,
  );
  assert.equal(ok, true);
  assert.equal(host.mode, "single");
  assert.equal(host.targetModuleId, 1);
  assert.equal(host.entries[0].title, "example.com");
  assert.equal(host.plan.summary.add, 1);
  assert.equal(host.plan.summary.invalid, 1);
  assert.equal(host.plan.groups.length, 1);
  assert.equal(host.plan.groups[0].target.type, "existing");
  assert.equal(host.plan.groups[0].target.moduleId, 1);
  assert.equal(host.canConfirm, true);

  // null 或失效的模块 ID 默认新建“导入的书签”。
  assert.equal(host.openEntries([{ title: "新", url: "https://example.org/new" }], null), true);
  assert.equal(host.mode, "single");
  assert.equal(host.targetModuleId, null);
  assert.equal(host.plan.groups[0].target.type, "new");
  assert.equal(host.plan.groups[0].target.moduleTitle, DEFAULT_ROOT_MODULE_TITLE);

  assert.equal(host.openEntries([{ title: "新", url: "https://example.org/new" }], 999), true);
  assert.equal(host.targetModuleId, null);

  // 空数组、非数组与超限条数直接报错，不生成预览。
  assert.equal(host.openEntries([], 1), false);
  assert.equal(host.entries, null);
  assert.match(host.localError, /没有可导入/);
  assert.equal(host.openEntries("bad", null), false);
  const tooMany = Array.from({ length: MAX_BOOKMARK_LINKS + 1 }, () => ({
    title: "批量",
    url: "https://example.com/",
  }));
  assert.equal(host.openEntries(tooMany, null), false);
  assert.match(host.localError, /10,000/);
  assert.equal(host.entries, null);
});

test("勾选、取消、保留重复与目标变化都会重算统计并控制确认按钮", async () => {
  const host = createHost({ modules: currentWithExample(), revision: 0 });
  await host.openFile(fakeFile(duplicateHtml));
  let plan = host.plan;
  assert.equal(plan.summary.add, 2);

  // 取消首条重复记录：下一条被选入，待新增总数不变。
  host.toggleEntry(plan.entries[1]);
  plan = host.plan;
  assert.equal(plan.summary.excluded, 1);
  assert.equal(plan.summary.add, 2);
  assert.equal(plan.entries[1].status, "excluded");
  assert.equal(plan.entries[2].status, "add");
  assert.equal(host.isChecked(plan.entries[1]), false);
  host.toggleEntry(plan.entries[1]);
  assert.equal(host.plan.summary.excluded, 0);

  // 无效项不可勾选或强制加入。
  const invalid = host.plan.entries[4];
  assert.equal(invalid.valid, false);
  assert.equal(host.isChecked(invalid), false);
  host.toggleEntry(invalid);
  host.toggleForce(invalid);
  assert.equal(host.plan.summary.excluded, 0);
  assert.equal(host.plan.entries[4].status, "invalid");

  // 冲突项“仍然添加”后启用/撤销。
  host.toggleForce(host.plan.entries[2]);
  plan = host.plan;
  assert.equal(plan.entries[2].status, "add");
  assert.equal(plan.entries[2].forced, true);
  assert.equal(plan.summary.add, 3);
  assert.equal(plan.summary.duplicate, 0);
  assert.equal(plan.summary.forced, 1);
  host.confirmMerge();
  assert.equal(host.emitted.length, 1);
  host.toggleForce(host.plan.entries[2]);
  plan = host.plan;
  assert.equal(plan.entries[2].status, "duplicate");
  assert.equal(plan.summary.add, 2);

  // 全部重复时确认禁用；保留一条后启用；撤销后再次禁用。
  const merged = planMerge(currentWithExample(), parseBookmarks(duplicateHtml).entries, {}).modules;
  const allDupHost = createHost({ modules: merged, revision: 0 });
  await allDupHost.openFile(fakeFile(duplicateHtml));
  assert.equal(allDupHost.plan.summary.add, 0);
  assert.equal(allDupHost.canConfirm, false);
  assert.equal(allDupHost.confirmLabel, "没有可新增的链接");
  assert.equal(allDupHost.confirmMerge(), false);
  assert.equal(allDupHost.emitted.length, 0);
  allDupHost.toggleForce(allDupHost.plan.entries[1]);
  assert.equal(allDupHost.plan.summary.add, 1);
  assert.equal(allDupHost.canConfirm, true);
  assert.equal(allDupHost.confirmMerge(), true);
  assert.equal(allDupHost.emitted.length, 1);
  allDupHost.toggleForce(allDupHost.plan.entries[1]);
  assert.equal(allDupHost.canConfirm, false);

  // 目标模块从“新建”改为现有模块，统计保持但写入模块变化。
  const targetHost = createHost({ modules: currentWithExample(), revision: 4 });
  await targetHost.openFile(fakeFile(duplicateHtml));
  targetHost.mode = "single";
  assert.equal(targetHost.plan.groups[0].target.type, "new");
  targetHost.onSingleTargetChange({ target: { value: "existing:1" } });
  assert.equal(targetHost.targetModuleId, 1);
  assert.equal(targetHost.plan.groups[0].target.type, "existing");
  assert.equal(targetHost.plan.groups[0].target.moduleId, 1);
  assert.equal(targetHost.plan.summary.add, 2);
  targetHost.confirmMerge();
  const payload = targetHost.emitted.at(-1).payload;
  assert.equal(payload.modules.length, 1);
  assert.equal(payload.modules[0].links.length, 3);
  targetHost.onSingleTargetChange({ target: { value: "new" } });
  assert.equal(targetHost.targetModuleId, null);
  assert.equal(targetHost.plan.groups[0].target.type, "new");

  // 文件夹分组逐个选择现有模块。
  const groupHost = createHost({ modules: currentWithExample(), revision: 0 });
  await groupHost.openFile(fakeFile(duplicateHtml));
  const group = groupHost.plan.groups[0];
  groupHost.onGroupTargetChange(group, { target: { value: "existing:1" } });
  assert.deepEqual(groupHost.groupTargets[group.key], { type: "existing", moduleId: 1 });
  assert.equal(groupHost.plan.groups[0].target.type, "existing");
  assert.equal(groupHost.plan.modules.length, 1);
  groupHost.onGroupTargetChange(group, { target: { value: "new" } });
  assert.equal(groupHost.groupTargets[group.key], undefined);
  assert.equal(groupHost.plan.groups[0].target.type, "new");
  assert.equal(groupHost.plan.modules.length, 2);
});

test("预览后配置变化会重新计算并要求二次确认；确认时携带当前 revision", async () => {
  const host = createHost({ modules: currentWithExample(), revision: 0 });
  await host.openFile(fakeFile(duplicateHtml));
  assert.equal(host.needsReconfirm, false);
  assert.equal(host.canConfirm, true);

  // 父组件编辑或应用背景后 revision 递增。
  host.revision = 1;
  BookmarkImport.watch.revision.call(host);
  assert.equal(host.needsReconfirm, true);
  assert.equal(host.canConfirm, false);
  assert.equal(host.confirmLabel, "请先重新确认预览");
  assert.equal(host.confirmMerge(), false);
  assert.equal(host.emitted.length, 0);

  host.acknowledgeReconfirm();
  assert.equal(host.needsReconfirm, false);
  assert.equal(host.canConfirm, true);
  host.confirmMerge();
  assert.equal(host.emitted.length, 1);
  assert.equal(host.emitted[0].payload.revision, 1);

  // modules 引用变化（如外部合并/导入）也要求重新确认。
  host.modules = [...host.modules];
  BookmarkImport.watch.modules.call(host);
  assert.equal(host.needsReconfirm, true);
  assert.equal(host.canConfirm, false);
  host.acknowledgeReconfirm();
  assert.equal(host.canConfirm, true);
});

test("预览列表与文件夹目标分批渲染，筛选后重置批次，避免一次挂载上万行", async () => {
  const host = createHost({ modules: [], revision: 0 });
  const html = nodesWithLinks(120);
  await host.openFile(fakeFile(html, "many.html"));
  assert.equal(host.filteredEntries.length, 120);
  assert.equal(host.visibleEntries.length, 80);
  host.visibleLimit += 80;
  assert.equal(host.visibleEntries.length, 120);

  host.filter = "add";
  BookmarkImport.watch.filter.call(host);
  assert.equal(host.visibleLimit, 80);
  assert.equal(host.filteredEntries.length, 120);
  host.filter = "invalid";
  assert.equal(host.filteredEntries.length, 0);
  assert.equal(host.visibleEntries.length, 0);

  // Chrome 样例有 6 个文件夹分组；分组过多时按批显示。
  const chromeHost = createHost({ modules: [], revision: 0 });
  await chromeHost.openFile(fakeFile(chromeHtml));
  assert.equal(chromeHost.plan.groups.length, 6);
  assert.equal(chromeHost.visibleGroups.length, 6);
});

test("重复导入与关闭预览：关闭清理状态，旧数据保持不变", async () => {
  const modules = currentWithExample();
  const host = createHost({ modules, revision: 0 });
  await host.openFile(fakeFile(chromeHtml));
  host.toggleEntry(host.plan.entries[0]);
  host.toggleForce(host.plan.entries[12]);
  host.closePreview();
  assert.equal(host.hasPreview, false);
  assert.equal(host.entries, null);
  assert.deepEqual(host.excluded, {});
  assert.deepEqual(host.forced, {});
  assert.deepEqual(host.groupTargets, {});
  assert.equal(host.targetModuleId, null);
  assert.equal(host.confirmMerge(), false);
  assert.deepEqual(modules, currentWithExample());
});

test("响应式已存在模块的保存不通过组件修改；所有入口都只读当前模块", async () => {
  const modules = currentWithExample();
  const host = createHost({ modules: reactive(modules), revision: 0 });
  await host.openFile(fakeFile(duplicateHtml));
  assert.equal(host.plan.summary.existing, 1);
  const payload = (() => {
    host.confirmMerge();
    return host.emitted[0].payload;
  })();
  assert.equal(utilTypes.isProxy(payload.modules), false);
  assert.equal(utilTypes.isProxy(payload.modules[0]), false);
  assert.equal(utilTypes.isProxy(payload.modules[1]), false);
  assert.equal(utilTypes.isProxy(payload.modules[1].links[0]), false);
  assert.deepEqual(modules, currentWithExample());
});

test("解析、合并与组件分别位于独立模块，bookmarks.mjs 保留原导出接口", async () => {
  const parser = await import("../js/bookmark-parser.mjs");
  const merge = await import("../js/bookmark-merge.mjs");
  const facade = await import("../js/bookmarks.mjs");
  assert.equal(facade.parseBookmarks, parser.parseBookmarks);
  assert.equal(facade.entriesFromLinks, parser.entriesFromLinks);
  assert.equal(facade.urlKey, parser.urlKey);
  assert.equal(facade.planMerge, merge.planMerge);
  assert.equal(facade.DEFAULT_ROOT_MODULE_TITLE, merge.DEFAULT_ROOT_MODULE_TITLE);
  assert.equal(facade.BookmarkImport, BookmarkImport);
  assert.equal(facade.MAX_BOOKMARK_BYTES, parser.MAX_BOOKMARK_BYTES);
  assert.equal(facade.MAX_BOOKMARK_LINKS, parser.MAX_BOOKMARK_LINKS);
  assert.equal(facade.MAX_BOOKMARK_FOLDER_DEPTH, parser.MAX_BOOKMARK_FOLDER_DEPTH);
  assert.equal(facade.MAX_BOOKMARK_FOLDERS, parser.MAX_BOOKMARK_FOLDERS);
  assert.equal(facade.default, BookmarkImport);
});

test("复选框与最终新增状态一致：未强制保留的已存在/本批重复项默认不勾选", async () => {
  const host = createHost({ modules: currentWithExample(), revision: 0 });
  await host.openFile(fakeFile(duplicateHtml));
  let plan = host.plan;
  const checkedIndexes = () => plan.entries.filter((item) => host.isChecked(item)).map((item) => item.index);
  assert.deepEqual(checkedIndexes(), [1, 3], "只有两条真正会新增的记录默认勾选");
  assert.equal(checkedIndexes().length, plan.summary.add);
  assert.equal(plan.entries[0].status, "existing");
  assert.equal(host.isChecked(plan.entries[0]), false);
  assert.equal(plan.entries[2].status, "duplicate");
  assert.equal(host.isChecked(plan.entries[2]), false);
  assert.equal(host.isChecked(plan.entries[4]), false);

  // 点击冲突复选框等价于“仍然添加”；再次点击等价于“撤销保留”。
  host.toggleEntry(plan.entries[2]);
  plan = host.plan;
  assert.equal(plan.entries[2].status, "add");
  assert.equal(plan.entries[2].forced, true);
  assert.equal(host.isChecked(plan.entries[2]), true);
  assert.equal(plan.summary.add, 3);
  assert.equal(plan.summary.duplicate, 0);
  assert.equal(plan.summary.forced, 1);
  assert.equal(checkedIndexes().length, plan.summary.add);
  host.toggleEntry(plan.entries[2]);
  plan = host.plan;
  assert.equal(plan.entries[2].status, "duplicate");
  assert.equal(plan.entries[2].forced, false);
  assert.equal(host.isChecked(plan.entries[2]), false);
  assert.equal(plan.summary.add, 2);

  // 已存在项同样通过勾选明确保留，撤销后回到未勾选。
  host.toggleEntry(plan.entries[0]);
  plan = host.plan;
  assert.equal(plan.entries[0].status, "add");
  assert.equal(host.isChecked(plan.entries[0]), true);
  assert.equal(plan.summary.forced, 1);
  assert.equal(checkedIndexes().length, plan.summary.add);
  host.toggleEntry(plan.entries[0]);
  plan = host.plan;
  assert.equal(plan.entries[0].status, "existing");
  assert.equal(host.isChecked(plan.entries[0]), false);
  assert.equal(plan.summary.add, 2);

  // 普通待新增行取消勾选后变为已取消，下一条重复记录因此转为待新增并勾选。
  host.toggleEntry(plan.entries[1]);
  plan = host.plan;
  assert.equal(plan.entries[1].status, "excluded");
  assert.equal(host.isChecked(plan.entries[1]), false);
  assert.equal(plan.entries[2].status, "add");
  assert.equal(host.isChecked(plan.entries[2]), true);
  assert.equal(checkedIndexes().length, plan.summary.add);
  // 再勾选已取消行恢复；原先顶上的第二条回到未勾选的重复状态。
  host.toggleEntry(plan.entries[1]);
  plan = host.plan;
  assert.equal(plan.entries[1].status, "add");
  assert.equal(host.isChecked(plan.entries[1]), true);
  assert.equal(plan.entries[2].status, "duplicate");
  assert.equal(host.isChecked(plan.entries[2]), false);
  assert.equal(checkedIndexes().length, plan.summary.add);

  // 按钮与复选框使用同一状态：按钮“仍然添加”后复选框也随之勾选。
  host.toggleForce(plan.entries[2]);
  plan = host.plan;
  assert.equal(plan.entries[2].forced, true);
  assert.equal(host.isChecked(plan.entries[2]), true);
  assert.equal(host.canForce(plan.entries[2]), true);
  host.toggleEntry(plan.entries[2]);
  plan = host.plan;
  assert.equal(plan.entries[2].status, "duplicate");
  assert.equal(host.isChecked(plan.entries[2]), false);
});

test("10,000 条进入同一模块时编号唯一，且不再对同模块反复全量 nextId 扫描", () => {
  const entries = entriesFromLinks(
    Array.from({ length: 10000 }, (_, index) => ({
      title: `批量 ${index}`,
      url: `https://example.com/item/${index}`,
    })),
  ).entries;
  const current = [
    {
      id: 1,
      title: "落点",
      collapsed: false,
      links: [link(1, "https://example.com/existing", "已有")],
    },
  ];
  const started = performance.now();
  const plan = planMerge(current, entries, { mode: "single", targetModuleId: 1 });
  const elapsed = performance.now() - started;
  assert.equal(plan.summary.add, 10000);
  assert.equal(plan.summary.existing, 0);
  assert.equal(plan.modules.length, 1);
  const links = plan.modules[0].links;
  assert.equal(links.length, 10001);
  assert.equal(links[0].title, "已有");
  const ids = links.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, Array.from({ length: 10001 }, (_, index) => index + 1));
  assert.equal(links.at(-1).url, "https://example.com/item/9999");
  assert.ok(elapsed < 1500, `合并 10,000 条到同一模块耗时 ${elapsed.toFixed(1)}ms，疑似退化为平方级`);

  const newPlan = planMerge([], entries, { mode: "single", targetModuleId: null });
  assert.equal(newPlan.modules.length, 1);
  assert.equal(newPlan.modules[0].links.length, 10000);
  assert.deepEqual(
    newPlan.modules[0].links.map((item) => item.id),
    Array.from({ length: 10000 }, (_, index) => index + 1),
  );
});
