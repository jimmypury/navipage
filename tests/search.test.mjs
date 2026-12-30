import test from "node:test";
import assert from "node:assert/strict";
import { LocalSearch, buildIndex, matchLinks, searchUrl } from "../js/search.mjs";

// ---------------------------------------------------------------------------
// 夹具与测试宿主（Node 无 DOM、无 Vue 运行时）
// ---------------------------------------------------------------------------

// 设计文档 §3.1 / T01 示例：GitHub 位于“高频工作台”，另有两条无关链接。
const githubModules = () => [
  {
    id: 1,
    title: "高频工作台",
    collapsed: false,
    links: [
      { id: 1, title: "GitHub", url: "https://github.com/", aliases: ["gh", "代码仓库"] },
    ],
  },
  {
    id: 2,
    title: "其他站点",
    collapsed: true,
    links: [
      { id: 1, title: "示例站点", url: "https://example.com/", aliases: ["示例"] },
      { id: 2, title: "文档中心", url: "https://docs.example.org/", aliases: [] },
    ],
  },
];

const BING = {
  id: 2,
  name: "Bing",
  searchUrl: "https://www.bing.com/search",
  queryParam: "q",
  homeUrl: "https://www.bing.com",
};
const bing = () => ({ ...BING });

// count 条同名别名的链接，用于验证首批/批次/循环。
function manyLinks(count) {
  return [
    {
      id: 1,
      title: "收藏",
      links: Array.from({ length: count }, (_, index) => ({
        id: index + 1,
        title: `Site ${index + 1}`,
        url: `https://site${index + 1}.example/`,
        aliases: ["gh"],
      })),
    },
  ];
}

// 构造独立于 Vue 运行时的小宿主：data() 生成状态，methods 绑定到状态，
// computed 用 getter 现算（状态是普通对象，无缓存也无需缓存）。
function createHost(overrides = {}) {
  const host = Object.create(null);
  Object.assign(host, LocalSearch.data());
  for (const [name, spec] of Object.entries(LocalSearch.props)) {
    host[name] = Object.prototype.hasOwnProperty.call(overrides, name)
      ? overrides[name]
      : (typeof spec.default === "function" ? spec.default() : spec.default);
  }
  for (const [name, fn] of Object.entries(LocalSearch.methods)) {
    host[name] = fn.bind(host);
  }
  for (const [name, getter] of Object.entries(LocalSearch.computed)) {
    Object.defineProperty(host, name, { get: getter.bind(host), configurable: true });
  }
  host.$refs = {};
  host.$nextTick = (callback) => {
    if (callback) callback.call(host);
    return Promise.resolve();
  };
  host.$el = { contains: () => false };
  host.emitted = [];
  host.$emit = (name, ...args) => {
    host.emitted.push([name, ...args]);
  };
  return host;
}

function keyEvent(key, extra = {}) {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    defaultPrevented: false,
    target: { tagName: "BODY" },
    preventDefault() {
      this.defaultPrevented = true;
    },
    ...extra,
  };
}

function textEvent(value) {
  return { target: { value } };
}

// 安装可控的 window 替身，记录同页导航与新标签打开；结束后恢复原状。
async function withWindow(fn) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const calls = { opened: [], assigned: [] };
  const windowStub = {
    open(...args) {
      calls.opened.push(args);
      return null;
    },
    location: {
      assign(url) {
        calls.assigned.push(url);
      },
    },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: windowStub,
  });
  try {
    await fn(calls, windowStub);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else delete globalThis.window;
  }
}

// ---------------------------------------------------------------------------
// 纯函数：buildIndex / matchLinks
// ---------------------------------------------------------------------------

test("search.mjs 可在无 DOM 的 Node 中导入并导出约定的接口", () => {
  assert.equal(typeof LocalSearch, "object");
  assert.equal(LocalSearch.name, "LocalSearch");
  assert.equal(typeof buildIndex, "function");
  assert.equal(typeof matchLinks, "function");
  assert.equal(typeof searchUrl, "function");
});

test("buildIndex 按模块与链接顺序建立索引，跳过不能安全打开的条目且不修改输入", () => {
  const modules = [
    {
      id: 7,
      title: "高频工作台",
      collapsed: true,
      links: [
        { id: 1, title: "GitHub", url: " https://github.com/ ", aliases: [" gh ", "", 42, "代码仓库"] },
        { id: 2, title: "无协议", url: "github.com" },
        { id: 3, title: "脚本", url: "javascript:alert(1)" },
        { id: 4, title: "内嵌数据", url: "data:text/html,hi" },
        null,
      ],
    },
    {
      id: 8,
      title: "其他",
      links: [
        { id: 1, title: "Example", url: "https://www.example.com/docs" },
        { id: 2, title: "FTP", url: "ftp://example.com/" },
      ],
    },
    null,
    { id: 9, title: "无链接" },
  ];
  const snapshot = JSON.stringify(modules);
  const index = buildIndex(modules);

  assert.equal(JSON.stringify(modules), snapshot, "buildIndex 不应修改原配置");
  assert.equal(index.length, 2);
  assert.deepEqual(
    index.map((entry) => [entry.moduleId, entry.linkId, entry.title, entry.order]),
    [[7, 1, "GitHub", 0], [8, 1, "Example", 1]],
  );
  assert.equal(index[0].url, "https://github.com/");
  assert.equal(index[0].host, "github.com");
  assert.equal(index[0].moduleTitle, "高频工作台");
  assert.deepEqual(index[0].aliases, ["gh", "代码仓库"]);
  assert.equal(index[1].host, "www.example.com");
  // 折叠模块的链接仍然进入索引（上面的 collapsed: true 已包含 GitHub）。
  assert.equal(index.some((entry) => entry.title === "GitHub"), true);
  // 内部归一化字段不可枚举，不进入条目结构。
  assert.deepEqual(
    Object.keys(index[0]).sort(),
    ["aliases", "host", "linkId", "moduleId", "moduleTitle", "order", "title", "url"],
  );
  assert.deepEqual(buildIndex(null), []);
  assert.deepEqual(buildIndex("nope"), []);
  const noAliases = buildIndex([
    { id: 1, title: "", links: [{ id: 1, title: "x", url: "https://x.test/" }] },
  ]);
  assert.deepEqual(noAliases[0].aliases, []);
  assert.equal(noAliases[0].moduleTitle, "");
});

test("T01 示例查询都能找到 GitHub，并符合别名/标题/域名/模块分档", () => {
  const index = buildIndex(githubModules());
  const expected = [
    ["gh", 100],
    ["ＧＩＴ", 70],
    ["gthb", 20],
    ["github.com", 80],
    ["工作台", 40],
    ["工作台 gh", 140],
  ];
  for (const [query, score] of expected) {
    const results = matchLinks(index, query);
    assert.ok(results.length >= 1, `${query} 应命中`);
    assert.equal(results[0].title, "GitHub", `${query} 应命中 GitHub`);
    assert.equal(results[0].score, score, `${query} 的得分`);
  }
  // 同一链接同时命中多个字段时只返回一条。
  assert.equal(matchLinks(index, "gh github.com").length, 1);
  assert.equal(matchLinks(index, "gh github.com")[0].score, 180);
});

test("匹配分值按 100/90/80/70/60/40/20 分档，每个词只取最高一档", () => {
  const modules = [
    { id: 1, title: "m1", links: [{ id: 1, title: "X1", url: "https://x1.example/", aliases: ["gh"] }] },
    { id: 2, title: "m2", links: [{ id: 1, title: "gh", url: "https://x2.example/" }] },
    { id: 3, title: "m3", links: [{ id: 1, title: "Z3", url: "https://gh/" }] },
    { id: 4, title: "m4", links: [{ id: 1, title: "X4", url: "https://x4.example/", aliases: ["ghost"] }] },
    { id: 5, title: "m5", links: [{ id: 1, title: "X5", url: "https://x5.example/", aliases: ["x-gh-y"] }] },
    { id: 6, title: "gh模块", links: [{ id: 1, title: "Y6", url: "https://x6.example/" }] },
    { id: 7, title: "m7", links: [{ id: 1, title: "gxxh", url: "https://x7.example/" }] },
  ];
  const results = matchLinks(buildIndex(modules), "gh");
  assert.deepEqual(results.map((result) => result.title), ["X1", "gh", "Z3", "X4", "X5", "Y6", "gxxh"]);
  assert.deepEqual(results.map((result) => result.score), [100, 90, 80, 70, 60, 40, 20]);
});

test("多词查询要求每个词都命中，可在不同字段命中，分值相加", () => {
  const index = buildIndex(githubModules());
  const sum = matchLinks(index, "github gh")[0];
  assert.equal(sum.title, "GitHub");
  assert.equal(sum.score, 190, "标题完全一致 90 + 别名完全一致 100");
  assert.equal(matchLinks(index, "工作台 gh")[0].score, 140);
  assert.deepEqual(matchLinks(index, "gh 不存在的词"), []);
  assert.deepEqual(matchLinks(index, "gh zzz"), []);
  // 大小写、全角/半角与连续空白归一化；制表符/换行也作为分隔词。
  const normalized = matchLinks(index, "  ＧＩＴ   HUB  ")[0];
  assert.equal(normalized.title, "GitHub");
  assert.equal(normalized.score, 130, "标题前缀 70 + 标题子串 60");
  assert.equal(matchLinks(index, "github\ngh")[0].score, 190);
  // 字段本身也做 NFKC 归一化。
  const fullWidth = buildIndex([
    { id: 1, title: "m", links: [{ id: 1, title: "ＧｉｔＨｕｂ", url: "https://example.com/" }] },
  ]);
  assert.equal(matchLinks(fullWidth, "github")[0].score, 90);
  // 空查询与非字符串查询返回空数组。
  assert.deepEqual(matchLinks(index, ""), []);
  assert.deepEqual(matchLinks(index, "   \t\n "), []);
  assert.deepEqual(matchLinks(index, null), []);
  assert.deepEqual(matchLinks(index, 42), []);
});

test("非连续子序列只在单个字段内按顺序命中", () => {
  const index = buildIndex([
    {
      id: 1,
      title: "m",
      links: [
        { id: 1, title: "gh", url: "https://a.example/" },
        { id: 2, title: "a", url: "https://b.example/", aliases: ["b"] },
        { id: 3, title: "gxxh", url: "https://c.example/" },
        { id: 4, title: "Z", url: "https://d.example/" },
      ],
    },
    { id: 2, title: "gxxh", links: [{ id: 1, title: "Y", url: "https://e.example/" }] },
  ]);
  assert.deepEqual(matchLinks(index, "hg"), [], "顺序不符时不算子序列");
  assert.deepEqual(matchLinks(index, "ab"), [], "跨字段拼凑不算单字段子序列");
  const results = matchLinks(index, "gh");
  assert.deepEqual(results.map((result) => result.title), ["gh", "gxxh", "Y"]);
  assert.deepEqual(results.map((result) => result.score), [90, 20, 20]);
});

test("结果按分值降序、同分按模块与链接顺序；同一条链接只出现一次，同址跨模块分别显示", () => {
  const modules = [
    {
      id: 1,
      title: "A",
      links: [
        { id: 1, title: "Alpha", url: "https://dup.example/", aliases: ["gh"] },
        { id: 2, title: "gh", url: "https://b.example/", aliases: ["gh"] },
      ],
    },
    {
      id: 2,
      title: "B",
      links: [{ id: 1, title: "Beta", url: "https://dup.example/", aliases: ["gh"] }],
    },
    {
      id: 3,
      title: "C",
      links: [{ id: 1, title: "Prefix", url: "https://c.example/", aliases: ["ghost"] }],
    },
  ];
  const results = matchLinks(buildIndex(modules), "gh");
  assert.deepEqual(
    results.map((result) => `${result.moduleId}:${result.linkId}`),
    ["1:1", "1:2", "2:1", "3:1"],
  );
  assert.deepEqual(results.map((result) => result.score), [100, 100, 100, 70]);
  assert.equal(new Set(results.map((result) => result.order)).size, results.length);
  // 1:2 同时命中标题与别名，只返回一次且取最高档 100。
  assert.equal(results.filter((r) => r.moduleId === 1 && r.linkId === 2).length, 1);
  // 不同模块中的同址收藏各保留一条，并带各自模块名。
  assert.deepEqual(
    results.filter((r) => r.url === "https://dup.example/").map((r) => r.moduleTitle),
    ["A", "B"],
  );
});

// ---------------------------------------------------------------------------
// 纯函数：searchUrl
// ---------------------------------------------------------------------------

test("searchUrl 用 URL/searchParams 写入查询，保留固定参数与片段且只编码一次", () => {
  const engine = {
    searchUrl: "https://www.bing.com/search",
    queryParam: "q",
    homeUrl: "https://www.bing.com",
  };
  assert.equal(searchUrl(engine, "gh"), "https://www.bing.com/search?q=gh");
  assert.equal(
    searchUrl(engine, "a+b & 中"),
    "https://www.bing.com/search?q=a%2Bb+%26+%E4%B8%AD",
  );
  assert.equal(searchUrl(engine, "a%20b"), "https://www.bing.com/search?q=a%2520b");
  assert.equal(searchUrl(engine, "  gh  "), "https://www.bing.com/search?q=gh");

  const fixed = { searchUrl: "https://example.com/search?lang=zh&q=old#top", queryParam: "q" };
  assert.equal(
    searchUrl(fixed, "a+b & 中"),
    "https://example.com/search?lang=zh&q=a%2Bb+%26+%E4%B8%AD#top",
  );
  assert.deepEqual(fixed, {
    searchUrl: "https://example.com/search?lang=zh&q=old#top",
    queryParam: "q",
  }, "不应修改传入的引擎对象");

  const fragment = { searchUrl: "https://example.com/search#top", queryParam: "q" };
  assert.equal(
    searchUrl(fragment, "中文"),
    "https://example.com/search?q=%E4%B8%AD%E6%96%87#top",
  );
});

test("searchUrl 空查询进入首页，缺少引擎或地址无效时返回空串", () => {
  const engine = {
    searchUrl: "https://www.bing.com/search",
    queryParam: "q",
    homeUrl: "https://www.bing.com/",
  };
  assert.equal(searchUrl(engine, ""), "https://www.bing.com/");
  assert.equal(searchUrl(engine, "   "), "https://www.bing.com/");
  assert.equal(searchUrl(engine, null), "https://www.bing.com/");
  assert.equal(searchUrl({ searchUrl: "https://example.com/search", queryParam: "q" }, ""), "");
  assert.equal(searchUrl(null, "gh"), "");
  assert.equal(searchUrl(undefined, "gh"), "");
  assert.equal(searchUrl("bing", "gh"), "");
  assert.equal(searchUrl({ searchUrl: "javascript:alert(1)", queryParam: "q" }, "x"), "");
  assert.equal(searchUrl({ searchUrl: "ftp://example.com/search", queryParam: "q" }, "x"), "");
  assert.equal(searchUrl({ searchUrl: "example.com/search", queryParam: "q" }, "x"), "");
  assert.equal(searchUrl({ searchUrl: "https://example.com/search" }, "x"), "");
  assert.equal(searchUrl({ searchUrl: "https://example.com/search", queryParam: "q", homeUrl: "javascript:alert(1)" }, ""), "");
  assert.equal(
    searchUrl({ searchUrl: "not a url", queryParam: "q", homeUrl: "https://example.com" }, ""),
    "https://example.com",
  );
  assert.equal(
    searchUrl({ searchUrl: "https://example.com/search", queryParam: " q ", homeUrl: " https://example.com " }, "x"),
    "https://example.com/search?q=x",
  );
});

// ---------------------------------------------------------------------------
// 组件：结构与可访问性契约
// ---------------------------------------------------------------------------

test("LocalSearch 保留 .unified-search-form/.search-input 与 combobox/listbox 可访问性结构", () => {
  assert.equal(LocalSearch.name, "LocalSearch");
  assert.deepEqual(Object.keys(LocalSearch.props).sort(), ["disabled", "engine", "modules"]);
  assert.equal(LocalSearch.props.modules.type, Array);
  assert.equal(LocalSearch.props.engine.type, Object);
  assert.equal(LocalSearch.props.disabled.type, Boolean);
  assert.ok(LocalSearch.emits.includes("add-engine"));
  assert.equal(typeof LocalSearch.methods.close, "function");
  assert.equal(typeof LocalSearch.mounted, "function");
  assert.equal(typeof LocalSearch.beforeUnmount, "function");

  const template = LocalSearch.template;
  const needles = [
    'class="unified-search-form"',
    "search-input",
    'role="combobox"',
    'aria-autocomplete="list"',
    "aria-expanded",
    "aria-controls",
    "aria-activedescendant",
    'role="listbox"',
    'role="option"',
    "aria-selected",
    'aria-live="polite"',
    "@submit.prevent",
    "@compositionstart",
    "@compositionend",
    "@mousedown.prevent",
    '@click="onResultClick(index)"',
  ];
  for (const needle of needles) {
    assert.ok(template.includes(needle), `模板缺少 ${needle}`);
  }
  assert.ok(!template.includes("v-html"), "不得用 v-html 渲染配置文本");
  assert.ok(!template.includes("mouseenter") && !template.includes("mouseover"), "悬停只改变样式，不改变选择");
});

// ---------------------------------------------------------------------------
// 组件：回车、网络搜索与空状态
// ---------------------------------------------------------------------------

test("直接回车没有明确选择时走同页网络搜索，即使只有一个精确命中", async () => {
  await withWindow((calls) => {
    const host = createHost({ modules: githubModules(), engine: bing() });
    host.applyQuery("gh");
    assert.equal(host.matches.length, 1);
    assert.equal(host.activeIndex, -1, "单个精确命中也不默认高亮");
    host.onSubmit();
    assert.deepEqual(calls.assigned, ["https://www.bing.com/search?q=gh"]);
    assert.deepEqual(calls.opened, [], "不应打开本地收藏");
  });
});

test("空查询时进入引擎首页，没有首页则保持原页", async () => {
  await withWindow((calls) => {
    const withHome = createHost({ engine: bing() });
    withHome.onSubmit();
    assert.deepEqual(calls.assigned, ["https://www.bing.com"]);

    const withoutHome = createHost({
      engine: { id: 2, name: "Bing", searchUrl: "https://www.bing.com/search", queryParam: "q" },
    });
    withoutHome.onSubmit();
    assert.equal(calls.assigned.length, 1, "没有首页时保持原页");
    assert.equal(calls.opened.length, 0);
  });
});

test("有明确选择时回车只打开该收藏一次，不触发网络提交，随后关闭建议且保留查询", async () => {
  await withWindow((calls) => {
    const host = createHost({ modules: githubModules(), engine: bing() });
    host.applyQuery("gh");
    const down = keyEvent("ArrowDown");
    host.onKeydown(down);
    assert.equal(down.defaultPrevented, true);
    assert.equal(host.activeIndex, 0);
    host.onSubmit();
    assert.deepEqual(calls.opened, [["https://github.com/", "_blank", "noopener,noreferrer"]]);
    assert.deepEqual(calls.assigned, [], "打开收藏不触发网络提交");
    assert.equal(host.activeIndex, -1);
    assert.equal(host.activeKey, "");
    assert.equal(host.activeResult, null);
    assert.equal(host.showPanel, false);
    assert.equal(host.query, "gh", "查询保留");
    // 下一次独立回车没有选择，正常走网络搜索。
    host.onSubmit();
    assert.deepEqual(calls.assigned, ["https://www.bing.com/search?q=gh"]);
    assert.equal(calls.opened.length, 1);
  });
});

test("点击结果只打开一次新标签，不触发网络提交；禁用或组合输入期间忽略点击", async () => {
  await withWindow((calls) => {
    const host = createHost({ modules: githubModules(), engine: bing() });
    host.applyQuery("gh");
    host.onResultClick(0);
    host.onResultClick(0); // 双击 / 重复触发
    assert.deepEqual(calls.opened, [["https://github.com/", "_blank", "noopener,noreferrer"]]);
    assert.deepEqual(calls.assigned, []);
    assert.equal(host.query, "gh");
    assert.equal(host.showPanel, false);

    const disabledHost = createHost({ modules: githubModules(), engine: bing(), disabled: true });
    disabledHost.applyQuery("gh");
    disabledHost.onResultClick(0);

    const composingHost = createHost({ modules: githubModules(), engine: bing() });
    composingHost.applyQuery("gh");
    composingHost.composing = true;
    composingHost.onResultClick(0);
    assert.equal(calls.opened.length, 1);
  });
});

test("没有引擎时本地收藏仍可用，直接回车只提示并提供添加入口", async () => {
  await withWindow((calls) => {
    const host = createHost({ modules: githubModules(), engine: null });
    host.applyQuery("gh");
    host.onKeydown(keyEvent("ArrowDown"));
    assert.equal(host.activeIndex, 0);
    host.onSubmit();
    assert.deepEqual(calls.opened, [["https://github.com/", "_blank", "noopener,noreferrer"]]);
    assert.deepEqual(calls.assigned, []);

    const noSelection = createHost({ modules: githubModules(), engine: null });
    noSelection.applyQuery("gh");
    noSelection.onSubmit();
    assert.equal(calls.opened.length, 1);
    assert.deepEqual(calls.assigned, []);
    assert.equal(noSelection.notice, "尚未配置搜索引擎");
    assert.equal(noSelection.showPanel, true);
    assert.equal(noSelection.liveMessage, "尚未配置搜索引擎");
    // 模板中给出添加入口，点击后发出 add-engine 并收起面板。
    assert.ok(LocalSearch.template.includes("添加搜索引擎"));
    assert.ok(LocalSearch.template.includes('@click="onAddEngine"'));
    noSelection.onAddEngine();
    assert.deepEqual(noSelection.emitted, [["add-engine"]]);
    assert.equal(noSelection.showPanel, false);

    // 空查询且没有引擎：回车同样只提示，不导航。
    const empty = createHost({ modules: [], engine: null });
    empty.onSubmit();
    assert.equal(empty.notice, "尚未配置搜索引擎");
    assert.equal(empty.showPanel, true);
    assert.deepEqual(calls.assigned, []);
  });
});

// ---------------------------------------------------------------------------
// 组件：方向键、批次与选择状态
// ---------------------------------------------------------------------------

test("方向键在全部命中中循环，首次 ↓ 选第 1 项、首次 ↑ 选末项并补齐所在批次", () => {
  const host = createHost({ modules: manyLinks(20), engine: bing() });
  host.applyQuery("gh");
  assert.equal(host.matches.length, 20);
  assert.equal(host.visibleCount, 8);
  assert.equal(host.visibleMatches.length, 8);

  const down = keyEvent("ArrowDown");
  host.onKeydown(down);
  assert.equal(down.defaultPrevented, true);
  assert.equal(host.activeIndex, 0);
  assert.equal(host.visibleCount, 8);

  const up = keyEvent("ArrowUp");
  host.onKeydown(up);
  assert.equal(up.defaultPrevented, true);
  assert.equal(host.activeIndex, 19);
  assert.equal(host.visibleCount, 20, "补齐目标所在批次");
  assert.equal(host.visibleMatches.length, 20);
  assert.equal(host.activeOptionId.endsWith("-option-19"), true);

  host.onKeydown(keyEvent("ArrowDown"));
  assert.equal(host.activeIndex, 0, "末项继续向下循环回第 1 项");
  host.onKeydown(keyEvent("ArrowUp"));
  assert.equal(host.activeIndex, 19, "第 1 项继续向上循环回末项");

  // 向下走到第 8 项（已展示末项）时自动追加下一批。
  const walk = createHost({ modules: manyLinks(20), engine: bing() });
  walk.applyQuery("gh");
  for (let step = 0; step < 8; step += 1) walk.onKeydown(keyEvent("ArrowDown"));
  assert.equal(walk.activeIndex, 7);
  assert.equal(walk.visibleCount, 16);

  // 首次 ↑ 直接选中全部结果的末项。
  const upFirst = createHost({ modules: manyLinks(20), engine: bing() });
  upFirst.applyQuery("gh");
  upFirst.onKeydown(keyEvent("ArrowUp"));
  assert.equal(upFirst.activeIndex, 19);
  assert.equal(upFirst.visibleCount, 20);
});

test("展开剩余结果按批追加；改词或列表变更后恢复首批并取消选择", () => {
  const host = createHost({ modules: manyLinks(20), engine: bing() });
  host.applyQuery("gh");
  host.showMore();
  assert.equal(host.visibleCount, 16);
  host.showMore();
  assert.equal(host.visibleCount, 20);
  host.showMore();
  assert.equal(host.visibleCount, 20);

  host.onKeydown(keyEvent("ArrowDown"));
  host.onKeydown(keyEvent("ArrowDown"));
  assert.equal(host.activeIndex, 1);
  host.applyQuery("gh");
  assert.equal(host.activeIndex, -1, "改词后取消选择");
  assert.equal(host.visibleCount, 8, "改词后恢复首批");

  host.setActive(3);
  host.visibleCount = 20;
  LocalSearch.watch.index.call(host);
  assert.equal(host.activeIndex, -1, "链接/别名/顺序变化后取消选择");
  assert.equal(host.activeKey, "");
  assert.equal(host.visibleCount, 8);
});

test("无命中、未启用或组合输入时不拦截方向键；Esc 收起并保留查询", async () => {
  await withWindow((calls) => {
    const zero = createHost({ modules: manyLinks(20), engine: bing() });
    zero.applyQuery("zzz");
    assert.equal(zero.matches.length, 0);
    const zeroArrow = keyEvent("ArrowDown");
    zero.onKeydown(zeroArrow);
    assert.equal(zeroArrow.defaultPrevented, false);
    assert.equal(zero.activeIndex, -1);

    const disabled = createHost({ modules: manyLinks(20), engine: bing(), disabled: true });
    disabled.applyQuery("gh");
    assert.equal(disabled.isOpen, false);
    assert.equal(disabled.showPanel, false);
    assert.equal(disabled.liveMessage, "");
    const disabledArrow = keyEvent("ArrowDown");
    disabled.onKeydown(disabledArrow);
    assert.equal(disabledArrow.defaultPrevented, false);
    assert.equal(disabled.activeIndex, -1);
    // disabled 只抑制快捷键与建议，网络搜索仍可用。
    disabled.onSubmit();
    assert.deepEqual(calls.assigned, ["https://www.bing.com/search?q=gh"]);

    const host = createHost({ modules: manyLinks(20), engine: bing() });
    host.applyQuery("gh");
    host.onKeydown(keyEvent("ArrowDown"));
    assert.equal(host.activeIndex, 0);
    const esc = keyEvent("Escape");
    host.onKeydown(esc);
    assert.equal(esc.defaultPrevented, true);
    assert.equal(host.isOpen, false);
    assert.equal(host.activeIndex, -1);
    assert.equal(host.query, "gh", "Esc 保留查询");
    assert.equal(host.showPanel, false);
    // 收起后直接回车走网络。
    host.onSubmit();
    assert.deepEqual(calls.assigned, ["https://www.bing.com/search?q=gh", "https://www.bing.com/search?q=gh"]);

    // 收起后有文字时，一次方向键就重新打开并选择。
    const reopen = createHost({ modules: manyLinks(20), engine: bing() });
    reopen.applyQuery("gh");
    reopen.onKeydown(keyEvent("Escape"));
    assert.equal(reopen.showPanel, false);
    const reopenArrow = keyEvent("ArrowUp");
    reopen.onKeydown(reopenArrow);
    assert.equal(reopenArrow.defaultPrevented, true);
    assert.equal(reopen.isOpen, true);
    assert.equal(reopen.activeIndex, 19);

    // 无建议时 Esc 不拦截按键。
    const idle = createHost({ modules: manyLinks(20), engine: bing() });
    const idleEsc = keyEvent("Escape");
    idle.onKeydown(idleEsc);
    assert.equal(idleEsc.defaultPrevented, false);
  });
});

// ---------------------------------------------------------------------------
// 组件：输入法、全局快捷键、外部点击与生命周期
// ---------------------------------------------------------------------------

test("输入法组合期间不接管按键，确认回车只上屏，下一次独立回车才网搜一次", async () => {
  await withWindow((calls) => {
    const host = createHost({ modules: githubModules(), engine: bing() });
    host.onCompositionStart();
    assert.equal(host.composing, true);

    const arrow = keyEvent("ArrowDown", { isComposing: true });
    host.onKeydown(arrow);
    assert.equal(arrow.defaultPrevented, false);
    assert.equal(host.activeIndex, -1);

    const confirm = keyEvent("Enter", { isComposing: true });
    host.onKeydown(confirm);
    assert.equal(confirm.defaultPrevented, false, "组合输入期间不阻止 IME 默认行为");
    assert.equal(host.pendingSubmitGuard, true);

    host.onCompositionEnd({ target: { value: "gh" } });
    assert.equal(host.composing, false);
    assert.equal(host.query, "gh");
    assert.equal(host.committedQuery, "gh");
    assert.equal(host.activeIndex, -1, "组合完成后才重新匹配");
    assert.equal(host.isOpen, true);

    // 浏览器为同一确认键补发的 submit：只上屏，不导航。
    host.onSubmit();
    assert.deepEqual(calls.assigned, []);

    // 下一次独立回车：keydown 清除保护，submit 正常网搜一次。
    host.onKeydown(keyEvent("Enter"));
    host.onSubmit();
    assert.deepEqual(calls.assigned, ["https://www.bing.com/search?q=gh"]);
    host.onSubmit();
    assert.equal(calls.assigned.length, 2, "独立回车不做额外抑制");
  });
});

test("组合输入期间 Esc 与全局快捷键不生效；组合完成后匹配恢复", () => {
  const host = createHost({ modules: githubModules(), engine: bing() });
  const input = { focusCount: 0, focus() { this.focusCount += 1; }, select() {} };
  host.$refs.input = input;
  host.applyQuery("gh");
  host.onCompositionStart();

  const esc = keyEvent("Escape", { isComposing: true });
  host.onKeydown(esc);
  assert.equal(esc.defaultPrevented, false);
  assert.equal(host.isOpen, true);
  assert.equal(host.activeIndex, -1);

  const shortcut = keyEvent("/", { target: { tagName: "BODY" }, isComposing: true });
  host.onGlobalKeydown(shortcut);
  assert.equal(shortcut.defaultPrevented, false);
  assert.equal(input.focusCount, 0);

  host.onCompositionEnd({ target: { value: "github" } });
  assert.equal(host.query, "github");
  assert.equal(host.committedQuery, "github");
  assert.equal(host.activeIndex, -1);
  assert.equal(host.isOpen, true);
  assert.equal(host.matches[0].title, "GitHub");
});

test("输入变化立即重新匹配并清空选择，组合输入期间不更新匹配", () => {
  const host = createHost({ modules: githubModules(), engine: bing() });
  host.applyQuery("gh");
  host.onKeydown(keyEvent("ArrowDown"));
  assert.equal(host.activeIndex, 0);

  host.onInput(textEvent("git"));
  assert.equal(host.committedQuery, "git");
  assert.equal(host.activeIndex, -1);
  host.onKeydown(keyEvent("ArrowDown"));
  assert.equal(host.activeIndex, 0);

  host.onCompositionStart();
  host.onInput(textEvent("gith"));
  assert.equal(host.committedQuery, "git", "组合输入期间不重新匹配");
  assert.equal(host.activeIndex, 0);
  host.onCompositionEnd({ target: { value: "github" } });
  assert.equal(host.query, "github");
  assert.equal(host.committedQuery, "github");
  assert.equal(host.activeIndex, -1);
  assert.equal(host.isOpen, true);

  host.onInput(textEvent("   "));
  assert.equal(host.showPanel, false, "空白查询隐藏建议");
  assert.equal(host.committedQuery.trim(), "");
});

test("聚焦时选中已有文字并打开建议", () => {
  const host = createHost({ modules: githubModules(), engine: bing() });
  host.applyQuery("gh");
  host.close();
  assert.equal(host.showPanel, false);
  let selected = 0;
  host.onFocus({ target: { select() { selected += 1; } } });
  assert.equal(selected, 1);
  assert.equal(host.showPanel, true);
  assert.equal(host.activeIndex, -1);
});

test("全局 / 与 Ctrl/⌘+K 聚焦并选中文字；其它输入框、可编辑区域、弹窗、组合输入或已阻止事件不抢焦点", () => {
  const host = createHost({ modules: githubModules(), engine: bing() });
  const input = {
    focusCount: 0,
    selectCount: 0,
    focus() { this.focusCount += 1; },
    select() { this.selectCount += 1; },
  };
  host.$refs.input = input;
  const body = () => ({ tagName: "BODY" });

  const slash = keyEvent("/", { target: body() });
  host.onGlobalKeydown(slash);
  assert.equal(slash.defaultPrevented, true);
  assert.equal(input.focusCount, 1);
  assert.equal(input.selectCount, 1);

  const ctrlK = keyEvent("k", { ctrlKey: true, target: body() });
  host.onGlobalKeydown(ctrlK);
  assert.equal(ctrlK.defaultPrevented, true);
  assert.equal(input.focusCount, 2);

  const metaK = keyEvent("K", { metaKey: true, shiftKey: true, target: body() });
  host.onGlobalKeydown(metaK);
  assert.equal(metaK.defaultPrevented, true);
  assert.equal(input.focusCount, 3);

  // 搜索框内 "/" 按字面输入（不拦截）；Ctrl+K 选中已有文字。
  const literal = keyEvent("/", { target: input });
  host.onGlobalKeydown(literal);
  assert.equal(literal.defaultPrevented, false);
  assert.equal(input.focusCount, 3);
  const innerK = keyEvent("k", { ctrlKey: true, target: input });
  host.onGlobalKeydown(innerK);
  assert.equal(innerK.defaultPrevented, true);
  assert.equal(input.focusCount, 4);

  const blocked = [
    keyEvent("/", { target: { tagName: "TEXTAREA" } }),
    keyEvent("/", { target: { tagName: "DIV", isContentEditable: true } }),
    keyEvent("/", { target: { tagName: "DIV", closest: (selector) => (selector.includes("dialog") ? {} : null) } }),
    keyEvent("/", { isComposing: true, target: body() }),
    keyEvent("/", {
      defaultPrevented: true,
      target: body(),
      preventDefault() { throw new Error("已阻止的事件不应再次 preventDefault"); },
    }),
    keyEvent("k", { ctrlKey: true, altKey: true, target: body() }),
  ];
  for (const event of blocked) {
    host.onGlobalKeydown(event);
    assert.equal(input.focusCount, 4, "不应抢占焦点");
  }

  // 已有查询时，快捷键聚焦后重新打开建议（首批、无选择）。
  host.applyQuery("gh");
  const reopen = keyEvent("/", { target: body() });
  host.onGlobalKeydown(reopen);
  assert.equal(reopen.defaultPrevented, true);
  assert.equal(input.focusCount, 5);
  assert.equal(host.showPanel, true);
  assert.equal(host.activeIndex, -1);
  assert.equal(host.visibleCount, 8);

  // 禁用时不处理全局快捷键。
  host.disabled = true;
  const disabledEvent = keyEvent("/", { target: body() });
  host.onGlobalKeydown(disabledEvent);
  assert.equal(disabledEvent.defaultPrevented, false);
  assert.equal(input.focusCount, 5);
});

test("Tab、点击外部与切换引擎收起建议并清除选择；内部点击与禁用状态不误关", () => {
  const inside = { tagName: "LI" };
  const outside = { tagName: "DIV" };
  const host = createHost({ modules: githubModules(), engine: bing() });
  host.$el = { contains: (node) => node === inside };
  host.applyQuery("gh");
  host.onKeydown(keyEvent("ArrowDown"));
  host.onDocumentPointerDown({ target: inside });
  assert.equal(host.showPanel, true);
  assert.equal(host.activeIndex, 0);
  host.onDocumentPointerDown({ target: outside });
  assert.equal(host.showPanel, false);
  assert.equal(host.activeIndex, -1);
  assert.equal(host.query, "gh");

  const tabHost = createHost({ modules: githubModules(), engine: bing() });
  tabHost.applyQuery("gh");
  tabHost.onKeydown(keyEvent("ArrowDown"));
  const tab = keyEvent("Tab");
  tabHost.onKeydown(tab);
  assert.equal(tab.defaultPrevented, false, "Tab 不阻止正常焦点移动");
  assert.equal(tabHost.isOpen, false);
  assert.equal(tabHost.activeIndex, -1);

  const engineHost = createHost({ modules: githubModules(), engine: { id: 1, name: "Bing" } });
  engineHost.applyQuery("gh");
  engineHost.onKeydown(keyEvent("ArrowDown"));
  engineHost.engine = { id: 2, name: "Google" };
  LocalSearch.watch.engineId.call(engineHost);
  assert.equal(engineHost.showPanel, false);
  assert.equal(engineHost.activeIndex, -1);

  const disabledHost = createHost({ modules: githubModules(), engine: { id: 1, name: "Bing" } });
  disabledHost.applyQuery("gh");
  disabledHost.onKeydown(keyEvent("ArrowDown"));
  disabledHost.disabled = true;
  LocalSearch.watch.disabled.call(disabledHost, true);
  assert.equal(disabledHost.showPanel, false);
  assert.equal(disabledHost.activeIndex, -1);
  assert.equal(disabledHost.query, "gh");
});

test("选择用复合 ID 核实；列表变更但 watcher 未运行时不会误开旧选择", async () => {
  await withWindow((calls) => {
    const host = createHost({ modules: githubModules(), engine: bing() });
    host.applyQuery("gh");
    host.onKeydown(keyEvent("ArrowDown"));
    assert.equal(host.activeResult.title, "GitHub");
    assert.equal(host.activeKey, "1:1");

    host.modules = [
      { id: 9, title: "新模块", links: [{ id: 9, title: "Ghost", url: "https://ghost.example/", aliases: ["gh"] }] },
    ];
    assert.equal(host.activeIndex, 0);
    assert.equal(host.activeResult, null, "复合 ID 不一致时不承认旧选择");
    host.onSubmit();
    assert.deepEqual(calls.opened, [], "不会误开旧收藏");
    assert.deepEqual(calls.assigned, ["https://www.bing.com/search?q=gh"]);
  });
});

test("启用/禁用切换时关闭建议，禁用仅抑制快捷键与建议", () => {
  const host = createHost({ modules: githubModules(), engine: bing() });
  host.applyQuery("gh");
  host.onKeydown(keyEvent("ArrowDown"));
  assert.equal(host.showPanel, true);
  LocalSearch.watch.disabled.call(host, true);
  assert.equal(host.showPanel, false);
  assert.equal(host.activeIndex, -1);
  assert.equal(host.query, "gh");

  // 重新启用后，之前已清空的选择不会复活；输入仍可更新查询。
  host.disabled = false;
  host.onInput(textEvent("git"));
  assert.equal(host.committedQuery, "git");
  assert.equal(host.showPanel, true);
  assert.equal(host.activeIndex, -1);
});

test("提示文案与实时区随引擎和结果变化", () => {
  const host = createHost({ modules: githubModules(), engine: bing() });
  assert.match(host.placeholder, /Bing/);
  assert.equal(host.liveMessage, "");
  host.applyQuery("gh");
  assert.equal(host.liveMessage, "本地收藏 1 项");
  assert.equal(host.emptyText, "没有匹配的本地收藏，按 Enter 用 Bing 搜索");
  host.applyQuery("zzz");
  assert.equal(host.liveMessage, "没有匹配的本地收藏");
  host.close();
  assert.equal(host.liveMessage, "");
  const noEngine = createHost({ modules: [], engine: null });
  assert.equal(noEngine.placeholder, "搜索网络或本地收藏");
  assert.equal(noEngine.emptyText, "没有匹配的本地收藏，尚未配置搜索引擎");
});

test("挂载时注册全局键盘与外部指针监听，卸载时按同一引用移除", () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const windowListeners = new Map();
  const documentListeners = new Map();
  const tracker = (map) => ({
    addEventListener(type, fn, capture) {
      map.set(`${type}:${Boolean(capture)}`, fn);
    },
    removeEventListener(type, fn, capture) {
      const key = `${type}:${Boolean(capture)}`;
      if (map.get(key) === fn) map.delete(key);
    },
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: tracker(windowListeners),
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: tracker(documentListeners),
  });
  try {
    const host = createHost();
    LocalSearch.mounted.call(host);
    assert.equal(windowListeners.size, 1);
    assert.equal(windowListeners.get("keydown:false"), host.onGlobalKeydown);
    assert.equal(documentListeners.size, 2);
    assert.equal(documentListeners.get("mousedown:true"), host.onDocumentPointerDown);
    assert.equal(documentListeners.get("touchstart:true"), host.onDocumentPointerDown);

    LocalSearch.beforeUnmount.call(host);
    assert.equal(windowListeners.size, 0);
    assert.equal(documentListeners.size, 0);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else delete globalThis.window;
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else delete globalThis.document;
  }
});
