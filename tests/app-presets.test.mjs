import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { prepareConfig } from "../js/config.mjs";
import { searchUrl } from "../js/search.mjs";

// 捕获 Vue.createApp 收到的 options。app.js 在模块顶层直接调用 createApp，
// 且 Node 会缓存 ESM 模块，因此整个文件只导入一次；每个测试通过
// options.data() 生成全新状态并重新绑定 methods，彼此互不干扰。
let vueOptions = null;
global.Vue = {
  markRaw: value => value,
  createApp(options) {
    vueOptions = options;
    return { mount() {} };
  },
};
await import("../js/app.js");
assert.ok(vueOptions, "app.js 应调用 Vue.createApp");

// 构造一个独立于 Vue 运行时的最小宿主：data() 生成状态，
// methods 全部绑定到该状态，并用纯 JS 记录方法调用顺序。
function createHost(options) {
  const state = options.data();
  const host = Object.create(null);
  Object.assign(host, state);
  for (const [name, fn] of Object.entries(options.methods)) {
    host[name] = fn.bind(host);
  }
  for (const [name, getter] of Object.entries(options.computed)) {
    Object.defineProperty(host, name, { get: getter.bind(host) });
  }
  host.calls = [];
  host.$refs = {};
  host.$nextTick = fn => fn();
  host.notify = message => { host.message = message; };
  return host;
}

// 通过属性描述符安装并恢复全局替身。不能先读取 `globalThis.localStorage`：
// 启用 Web Storage 的 Node 中，原生 localStorage getter 在未指定
// --localstorage-file 时一访问就抛错，因此这里只取描述符、不触发 getter。
function stubGlobals({
  storage = new Map(),
  storageOverrides = {},
  fetchImpl,
  confirmImpl,
  alertImpl,
} = {}) {
  const keys = ["localStorage", "fetch", "document", "window", "confirm", "alert"];
  const originals = new Map(
    keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  const define = (key, value) =>
    Object.defineProperty(globalThis, key, {
      configurable: true,
      enumerable: true,
      writable: true,
      value,
    });

  const storageStub = {
    getItem(key) {
      return storage.has(key) ? storage.get(key) : null;
    },
    setItem(key, value) {
      storage.set(key, String(value));
    },
    removeItem(key) {
      storage.delete(key);
    },
    // 测试经替身读取已持久化的内容；生产代码不使用该属性。
    __storage: storage,
    ...storageOverrides,
  };
  define("localStorage", storageStub);
  if (fetchImpl) define("fetch", fetchImpl);
  if (confirmImpl) define("confirm", confirmImpl);
  if (alertImpl) define("alert", alertImpl);

  define("document", { documentElement: { dataset: {} } });
  define("window", { addEventListener() {} });

  return function restore() {
    for (const [key, descriptor] of originals) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        delete globalThis[key];
      }
    }
  };
}

// 可手动完成/拒绝的 Promise，用于让启动请求晚于用户操作返回。
function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// 读取仓库中的真实预设文件，作为 fetch 替身的响应体。
async function loadPresetFixture(key) {
  const fixture = JSON.parse(
    await readFile(new URL(`../configs/${key}.json`, import.meta.url), "utf8")
  );
  for (const module of fixture.modules) {
    module.collapsed = false;
    for (const link of module.links) link.aliases = [];
  }
  return fixture;
}

// 启动请求（configs/default.json）挂起在 deferred 上，其余预设请求直接读文件返回。
function createDeferredStartupFetch(startup) {
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(url);
    if (url === "configs/default.json") {
      return startup.promise;
    }
    const key = String(url).split("?")[0].replace(/^configs\//, "").replace(/\.json$/, "");
    const fixture = await loadPresetFixture(key);
    return { ok: true, status: 200, json: async () => fixture };
  };
  return { fetchImpl, requests };
}

// 用 mounted() 走完整启动流程（含首次启动的持久化）。
// initSortable 依赖 $refs 与 Sortable，在宿主中替换为空操作。
function startMounted(host) {
  host.initSortable = () => {};
  return vueOptions.mounted.call(host);
}

// 静音 console.error，返回恢复函数。
function silenceConsoleError() {
  const original = console.error;
  console.error = () => {};
  return () => {
    console.error = original;
  };
}

// 使用内置回退时应得到的搜索引擎 id 序列。
const BUILTIN_ENGINE_IDS = [1, 2, 3];

// Sortable 在触发 onEnd 前已把节点放入目标行，此时节点仍带着源模块的属性。
function setupLinkDrag(t) {
  t.after(stubGlobals({ confirmImpl: () => true }));
  const host = createHost(vueOptions);
  host.applyConfig({ modules: host.getDefaultModules(), searchEngines: host.getDefaultSearchEngines() });
  host.modules.push({ id: 4, title: "空模块", links: [] });
  host.editMode = true;
  host.$refs = {};
  host.$nextTick = (fn) => fn();
  const handlers = new Map();
  globalThis.Sortable = { create(row, options) { handlers.set(row, options); } };
  t.after(() => { delete globalThis.Sortable; });
  for (const mod of host.modules) {
    host.linkRowRefs[mod.id] = {
      children: mod.links.map(link => ({
        getAttribute: key => String(key === "data-link-id" ? link.id : mod.id),
      })),
      querySelectorAll() { return this.children; },
      insertBefore(node, ref) {
        this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, node);
      },
    };
  }
  host.initSortable();
  function drag(source, target, oldIndex, newIndex, originalEvent) {
    const from = host.linkRowRefs[source.id];
    const to = host.linkRowRefs[target.id];
    const [item] = from.children.splice(oldIndex, 1);
    to.children.splice(newIndex, 0, item);
    item.remove = () => to.children.splice(to.children.indexOf(item), 1);
    handlers.get(from).onEnd({ from, to, item, oldIndex, newIndex, originalEvent });
  }
  return { host, drag };
}

test("跨模块拖到首位时，按目标容器移动链接", t => {
  const { host, drag } = setupLinkDrag(t);
  const [source, target] = host.modules;
  const [first] = source.links;
  drag(source, target, 0, 0);
  assert.equal(target.links[0].url, first.url);
  assert.equal(source.links.length, 2);
});

test("拖入空模块时保留原编号", t => {
  const { host, drag } = setupLinkDrag(t);
  const [source, , , empty] = host.modules;
  const second = source.links[1];
  drag(source, empty, 1, 0);
  assert.equal(empty.links[0].url, second.url);
  assert.equal(empty.links[0].id, 2);
});

test("快速跨过中间模块时，以浏览器实际放下链接的行作为目标", t => {
  const { host, drag } = setupLinkDrag(t);
  const [source, middle, , empty] = host.modules;
  const [first] = source.links;
  const original = structuredClone(middle.links);
  drag(source, middle, 0, 1, {
    type: "drop",
    target: { closest: selector => selector === ".link-module .row" ? host.linkRowRefs[empty.id] : null },
  });
  assert.deepEqual(middle.links, original);
  assert.deepEqual(empty.links, [first]);
});

test("跨模块拖拽遇到相同编号，删除移入的链接后原有链接全部保留", t => {
  const { host, drag } = setupLinkDrag(t);
  const [source, target] = host.modules;
  const original = structuredClone(target.links);
  const url = source.links[0].url;
  drag(source, target, 0, 1);
  assert.equal(target.links[1].url, url);
  host.deleteLink(target, target.links[1].id);
  assert.deepEqual(target.links, original);
});

test("同模块重新排序保留链接编号，交回 Vue 渲染前恢复节点顺序", t => {
  const { host, drag } = setupLinkDrag(t);
  const [source] = host.modules;
  const row = host.linkRowRefs[source.id];
  const nodes = [...row.children];
  drag(source, source, 0, 2);
  assert.deepEqual(source.links.map(link => link.id), [2, 3, 1]);
  assert.deepEqual(row.children, nodes);
});

test("快速连续换位时，按拖动方向补上预览尚未跟上的最后一次换位", t => {
  const { host, drag } = setupLinkDrag(t);
  const [source] = host.modules;
  const row = host.linkRowRefs[source.id];
  const last = row.children[2];
  drag(source, source, 0, 1, {
    type: "drop",
    target: { closest: selector => selector === ".link-module .row" ? row : last },
  });
  assert.deepEqual(source.links.map(link => link.id), [2, 3, 1]);
});

test("加载已有重复编号的配置后可单独删除链接，保留其他有效编号", t => {
  t.after(stubGlobals({ confirmImpl: () => true }));
  const host = createHost(vueOptions);
  const modules = host.getDefaultModules();
  modules[0].links[1].id = 1;
  host.applyConfig(prepareConfig({ modules, searchEngines: [] }, "local").value);
  const [mod] = host.modules;
  host.deleteLink(mod, 1);
  assert.deepEqual(mod.links.map(link => link.title), ["BiliBili", "网易云音乐"]);
  assert.equal(mod.links[1].id, 3);
});

test("切换搜索引擎或应用背景后，导出配置与保存值一致", t => {
  t.after(stubGlobals());
  const host = createHost(vueOptions);
  host.applyConfig({ modules: host.getDefaultModules(), searchEngines: host.getDefaultSearchEngines(), selectedSearchEngineId: 1 });
  assert.equal(JSON.parse(host.exportedConfig).selectedSearchEngineId, 1);
  host.selectSearchEngine(2);
  assert.equal(JSON.parse(host.exportedConfig).selectedSearchEngineId, 2);
  host.applyBackgroundDraft({ ...host.backgroundSettings, bgColor: "#123456", bgOpacity: 0 });
  assert.equal(host.bgOpacity, 0);
  const { version, exportDate, ...exported } = JSON.parse(host.exportedConfig);
  assert.deepEqual(exported, JSON.parse(localStorage.getItem("naviConfig")));
});

test("data().presets 按固定顺序列出五个预设入口", async () => {
  const options = vueOptions;
  const presets = options.data().presets;
  assert.deepEqual(
    presets.map((preset) => preset.key),
    ["default", "life", "default_old", "minimal_old", "full_old"],
  );
  assert.deepEqual(
    presets.map((preset) => preset.name),
    ["开发", "二次元与游戏", "默认配置_old", "极简配置_old", "完整配置_old"],
  );
});

test("无 naviConfig 时 loadConfig() 请求 configs/default.json 并加载该配置", async () => {
  const options = vueOptions;
  const fixture = await loadPresetFixture("default");
  const requests = [];
  const restore = stubGlobals({
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return { ok: true, status: 200, json: async () => fixture };
    },
  });
  try {
    const host = createHost(options);
    await host.loadConfig();

    assert.equal(requests.length, 1, "应恰好请求一次默认配置");
    assert.equal(requests[0].url, "configs/default.json");
    assert.equal(requests[0].init?.cache, "no-cache");
    assert.deepEqual(host.searchEngines, fixture.searchEngines);
    assert.deepEqual(host.modules, fixture.modules);
    assert.equal(host.selectedSearchEngineId, fixture.selectedSearchEngineId);
    assert.equal(host.bgColor, fixture.bgColor);
    assert.equal(host.bgOpacity, fixture.bgOpacity);
  } finally {
    restore();
  }
});

test("本地配置 JSON 损坏时走相同的默认配置加载路径", async () => {
  const options = vueOptions;
  const fixture = await loadPresetFixture("default");
  const requests = [];
  const restore = stubGlobals({
    storage: new Map([["naviConfig", "{not valid json"]]),
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return { ok: true, status: 200, json: async () => fixture };
    },
  });
  try {
    const host = createHost(options);
    const restoreConsole = silenceConsoleError();
    try {
      await host.loadConfig();
    } finally {
      restoreConsole();
    }

    assert.equal(requests.length, 1, "损坏配置应触发一次默认配置请求");
    assert.equal(requests[0].url, "configs/default.json");
    assert.deepEqual(host.searchEngines, fixture.searchEngines);
    assert.deepEqual(host.modules, fixture.modules);
  } finally {
    restore();
  }
});

test("默认请求 reject 时使用内置默认数组，不再次请求也不抛出", async () => {
  const options = vueOptions;
  const requests = [];
  const restore = stubGlobals({
    fetchImpl: async (url) => {
      requests.push({ url });
      throw new TypeError("Failed to fetch");
    },
  });
  try {
    const host = createHost(options);
    const restoreConsole = silenceConsoleError();
    try {
      await host.loadConfig();
    } finally {
      restoreConsole();
    }

    assert.equal(requests.length, 1, "失败后不应重试");
    assert.deepEqual(
      host.searchEngines.map((e) => e.id),
      BUILTIN_ENGINE_IDS,
    );
    assert.deepEqual(host.modules, host.getDefaultModules());
    assert.equal(host.selectedSearchEngineId, 1);
    assert.equal(host.bgColor, "#46a3ff");
    assert.equal(host.bgOpacity, 0.5);
  } finally {
    restore();
  }
});

test("默认请求 response.ok 为 false 时使用内置默认数组，不再次请求也不抛出", async () => {
  const options = vueOptions;
  const requests = [];
  let jsonCalls = 0;
  const restore = stubGlobals({
    fetchImpl: async (url) => {
      requests.push({ url });
      return {
        ok: false,
        status: 404,
        json: async () => {
          jsonCalls += 1;
          return {};
        },
      };
    },
  });
  try {
    const host = createHost(options);
    const restoreConsole = silenceConsoleError();
    try {
      await host.loadConfig();
    } finally {
      restoreConsole();
    }

    assert.equal(requests.length, 1, "HTTP 失败后不应重试");
    // 若删除 response.ok 检查，空对象会走成功分支并恰好得到与内置回退相同的值，
    // 因此必须断言失败响应的响应体从未被解析。
    assert.equal(jsonCalls, 0, "HTTP 失败时不应解析响应体");
    assert.deepEqual(
      host.searchEngines.map((e) => e.id),
      BUILTIN_ENGINE_IDS,
    );
    assert.deepEqual(host.modules, host.getDefaultModules());
    assert.equal(host.selectedSearchEngineId, 1);
  } finally {
    restore();
  }
});

test("默认请求成功但响应体解析失败时使用内置默认数组，只请求一次且不抛出", async () => {
  const options = vueOptions;
  const requests = [];
  const restore = stubGlobals({
    fetchImpl: async (url) => {
      requests.push({ url });
      return {
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("Unexpected token < in JSON at position 0");
        },
      };
    },
  });
  try {
    const host = createHost(options);
    const originalError = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args);
    try {
      await host.loadConfig();
    } finally {
      console.error = originalError;
    }

    assert.equal(requests.length, 1, "解析失败后不应重试");
    // 响应体解析失败、且结构本身被判定无效时，最多记录两次错误（解析 + 回退）。
    assert.ok(logged.length >= 1, "解析失败应记录错误");
    assert.equal(host.searchEngines.length, BUILTIN_ENGINE_IDS.length);
    assert.deepEqual(
      host.searchEngines.map((e) => e.id),
      BUILTIN_ENGINE_IDS,
    );
    assert.deepEqual(host.modules, host.getDefaultModules());
    assert.equal(host.selectedSearchEngineId, 1);
    assert.equal(host.bgColor, "#46a3ff");
    assert.equal(host.bgOpacity, 0.5);
  } finally {
    restore();
  }
});

test("有效本地配置存在时不请求默认 JSON 并保留选中引擎与背景", async () => {
  const options = vueOptions;
  // 两个引擎且选中第二项：若本地配置被忽略或选中项被重置为首项，
  // selectedSearchEngineId 都不再是 12。
  const saved = {
    searchEngines: [
      { id: 11, name: "Saved first", searchUrl: "https://s1.example/", homeUrl: "https://s1.example/", queryParam: "q", icon: "fa-search" },
      { id: 12, name: "Saved second", searchUrl: "https://s2.example/", homeUrl: "https://s2.example/", queryParam: "q", icon: "fa-search" },
    ],
    modules: [{ id: 4, title: "Saved module", links: [] }],
    bgColor: "#123456",
    bgImageUrl: "",
    bgImageData: "",
    bgOpacity: 0.8,
    selectedSearchEngineId: 12,
  };
  const requests = [];
  const restore = stubGlobals({
    storage: new Map([["naviConfig", JSON.stringify(saved)]]),
    fetchImpl: async (url) => {
      requests.push({ url });
      return { ok: true, status: 200, json: async () => ({}) };
    },
  });
  try {
    const host = createHost(options);
    await host.loadConfig();

    assert.equal(requests.length, 0, "有有效本地配置时不应请求默认 JSON");
    assert.deepEqual(host.searchEngines, saved.searchEngines);
    assert.deepEqual(host.modules, saved.modules.map(m => ({ ...m, collapsed: false })));
    assert.equal(host.selectedSearchEngineId, 12, "应保留保存的选中引擎（第二项）");
    assert.equal(host.bgColor, "#123456");
    assert.equal(host.bgOpacity, 0.8);
  } finally {
    restore();
  }
});

test("mounted() 在 loadConfig 完成后才初始化拖拽、应用背景并提供已加载配置的导出", async () => {
  const options = vueOptions;
  const fixture = await loadPresetFixture("default");
  let resolveFetch = null;
  const restore = stubGlobals({
    fetchImpl: () =>
      new Promise((resolve) => {
        resolveFetch = () =>
          resolve({ ok: true, status: 200, json: async () => fixture });
      }),
  });
  try {
    const host = createHost(options);

    // 背景现在由计算属性驱动，配置就绪后即可供背景层和导出共同使用。
    host.initSortable = () => host.calls.push("initSortable");

    // 包装 loadConfig，记录其开始与真正完成的时刻。
    const realLoadConfig = host.loadConfig;
    host.loadConfig = async function () {
      host.calls.push("loadConfig:start");
      await realLoadConfig();
      host.calls.push("loadConfig:done");
    };

    const mountedPromise = options.mounted.call(host);

    // fetch 尚未 resolve：此时不应有任何初始化调用发生。
    await Promise.resolve();
    assert.deepEqual(
      host.calls,
      ["loadConfig:start"],
      "默认配置尚未加载完成时不应执行后续初始化",
    );

    resolveFetch();
    await mountedPromise;

    assert.deepEqual(host.calls, [
      "loadConfig:start",
      "loadConfig:done",
      "initSortable",
    ]);
    assert.equal(host.backgroundSettings.bgColor, fixture.bgColor);
    assert.equal(host.backgroundSettings.bgOpacity, fixture.bgOpacity);
    assert.deepEqual(JSON.parse(host.exportedConfig).modules, fixture.modules);
    assert.deepEqual(host.modules, fixture.modules, "mounted 结束时配置已就位");
  } finally {
    restore();
  }
});

// ---------------------------------------------------------------------------
// 最终审查回归：启动竞态、临时回退重试、结构校验、Web Storage 不可用
// ---------------------------------------------------------------------------

test("启动请求晚到（成功）时，不覆盖等待期间用户确认加载的 Life 预设", async () => {
  const options = vueOptions;
  const startup = createDeferred();
  const { fetchImpl } = createDeferredStartupFetch(startup);
  const restore = stubGlobals({ fetchImpl, confirmImpl: () => true, alertImpl: () => {} });
  const restoreConsole = silenceConsoleError();
  try {
    const host = createHost(options);
    const mountedPromise = startMounted(host);
    await Promise.resolve();

    // 启动请求仍在途：用户明确选择 Life 预设。
    await host.loadPreset("life");
    const life = await loadPresetFixture("life");

    // 启动请求此时才成功返回开发预设。
    startup.resolve({
      ok: true,
      status: 200,
      json: async () => loadPresetFixture("default"),
    });
    await mountedPromise;

    const dev = await loadPresetFixture("default");
    assert.deepEqual(host.modules, life.modules, "内存中仍是用户选择的 Life 模块");
    assert.deepEqual(host.searchEngines, life.searchEngines, "内存中仍是 Life 搜索引擎");
    assert.equal(host.selectedSearchEngineId, life.selectedSearchEngineId);
    assert.equal(host.bgColor, life.bgColor, "背景仍是 Life 预设的背景");
    const persisted = JSON.parse(localStorage.__storage.get("naviConfig"));
    assert.deepEqual(persisted.modules, life.modules, "持久化内容仍为 Life 模块");
    assert.notDeepEqual(persisted.modules, dev.modules, "不应持久化晚到的开发预设");
  } finally {
    restoreConsole();
    restore();
  }
});

test("启动请求晚到（失败）时，不覆盖等待期间用户确认导入的自定义配置", async () => {
  const options = vueOptions;
  const startup = createDeferred();
  const { fetchImpl } = createDeferredStartupFetch(startup);
  const custom = {
    searchEngines: [
      { id: 21, name: "Custom", searchUrl: "https://c.example/", homeUrl: "https://c.example/", queryParam: "q", icon: "fa-search" },
    ],
    modules: [{ id: 7, title: "自定义模块", links: [] }],
    bgColor: "#ABCDEF",
    bgImageUrl: "",
    bgImageData: "",
    bgOpacity: 0.3,
    selectedSearchEngineId: 21,
  };
  const alerts = [];
  const restore = stubGlobals({
    fetchImpl,
    confirmImpl: () => true,
    alertImpl: (msg) => alerts.push(msg),
  });
  const restoreConsole = silenceConsoleError();
  try {
    const host = createHost(options);
    const mountedPromise = startMounted(host);
    await Promise.resolve();

    host.importedConfig = JSON.stringify(custom);
    await host.importFromJSON();
    assert.equal(host.message, "配置已恢复");
    custom.modules[0].collapsed = false;

    // 启动请求此时才失败（网络错误）。
    startup.reject(new TypeError("Failed to fetch"));
    await mountedPromise;

    assert.deepEqual(host.modules, custom.modules, "内存中仍是导入的模块");
    assert.deepEqual(host.searchEngines, custom.searchEngines, "内存中仍是导入的搜索引擎");
    assert.equal(host.selectedSearchEngineId, 21);
    assert.equal(host.bgColor, "#ABCDEF");
    const persisted = JSON.parse(localStorage.__storage.get("naviConfig"));
    assert.deepEqual(persisted.modules, custom.modules, "持久化内容仍为导入的配置");
    assert.deepEqual(persisted.searchEngines, custom.searchEngines);
  } finally {
    restoreConsole();
    restore();
  }
});

test("等待启动请求期间用户选择预设但取消确认时，仍采用启动结果", async () => {
  const options = vueOptions;
  const startup = createDeferred();
  const { fetchImpl } = createDeferredStartupFetch(startup);
  const restore = stubGlobals({ fetchImpl, confirmImpl: () => false, alertImpl: () => {} });
  try {
    const host = createHost(options);
    const mountedPromise = startMounted(host);
    await Promise.resolve();

    await host.loadPreset("life");
    startup.resolve({
      ok: true,
      status: 200,
      json: async () => loadPresetFixture("default"),
    });
    await mountedPromise;

    const dev = await loadPresetFixture("default");
    assert.deepEqual(host.modules, dev.modules, "用户取消后应采用开发预设");
  } finally {
    restore();
  }
});

test("临时内置回退未被修改时，下次启动重新请求默认配置并成功加载", async () => {
  const options = vueOptions;
  const storage = new Map();
  const restore = stubGlobals({
    storage,
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    },
  });
  const restoreConsole = silenceConsoleError();
  try {
    // 第一次启动：请求失败，页面使用内置回退。
    const first = createHost(options);
    await startMounted(first);

    assert.equal(typeof storage.get("naviConfig"), "string", "回退配置应写入本地以便页面可用");
    const savedFirst = JSON.parse(storage.get("naviConfig"));
    assert.deepEqual(savedFirst.modules, first.getDefaultModules());

    // 第二次启动：请求成功，应加载开发预设而不是沿用固化的回退。
    const requests = [];
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: async (url) => {
        requests.push(url);
        return { ok: true, status: 200, json: async () => loadPresetFixture("default") };
      },
    });
    const second = createHost(options);
    await startMounted(second);

    const dev = await loadPresetFixture("default");
    assert.equal(requests.length, 1, "第二次启动应重新请求默认配置");
    assert.deepEqual(second.modules, dev.modules, "第二次启动应加载开发预设");
    assert.notDeepEqual(second.modules, first.getDefaultModules());
  } finally {
    restoreConsole();
    restore();
  }
});

test("用户在临时回退上主动编辑后，后续启动保留其修改而不再重试默认配置", async () => {
  const options = vueOptions;
  const storage = new Map();
  const fetchCalls = [];
  const restore = stubGlobals({
    storage,
    fetchImpl: async (url) => {
      fetchCalls.push(url);
      throw new TypeError("Failed to fetch");
    },
  });
  const restoreConsole = silenceConsoleError();
  try {
    // 第一次启动失败 → 内置回退。
    const first = createHost(options);
    await startMounted(first);

    // 用户主动编辑回退配置（添加一个模块）。
    first.modules.push({ id: 99, title: "我的模块", links: [], collapsed: false });
    first.saveConfig();

    // 第二次启动：请求仍会失败；但本地已有用户修改的配置，不应再请求默认配置。
    fetchCalls.length = 0;
    const second = createHost(options);
    await startMounted(second);

    assert.equal(fetchCalls.length, 0, "本地已有用户修改的配置时不应请求默认配置");
    const modified = JSON.parse(storage.get("naviConfig"));
    assert.ok(modified.modules.some((m) => m.title === "我的模块"), "用户修改应保留");
    assert.deepEqual(second.modules, modified.modules);
  } finally {
    restore();
    restoreConsole();
  }
});

test("本地配置的集合字段不是数组时回退到内置数据而不抛出", async () => {
  const options = vueOptions;
  const restore = stubGlobals({
    storage: new Map([
      ["naviConfig", JSON.stringify({ searchEngines: {}, modules: [] })],
    ]),
    fetchImpl: async () => {
      throw new Error("结构错误的本地配置不应触发默认请求");
    },
  });
  const restoreConsole = silenceConsoleError();
  try {
    const host = createHost(options);
    await host.loadConfig();

    assert.deepEqual(
      host.searchEngines,
      host.getDefaultSearchEngines(),
      "非数组 searchEngines 应回退到内置数组"
    );
    // 合法空数组按既有的 `config.x || 内置` 规则回退（缺省字段维持旧回退行为），不进入状态。
    assert.deepEqual(host.modules, host.getDefaultModules(), "空数组 modules 维持旧的内置回退行为");
    assert.equal(host.selectedSearchEngineId, 1, "回退后选中首个内置引擎");
    assert.doesNotThrow(
      () => vueOptions.computed.selectedSearchEngine.call(host),
      "回退后计算属性不得因非数组而抛出"
    );
  } finally {
    restoreConsole();
    restore();
  }
});

test("默认响应的集合字段不是数组时回退到内置数据而不抛出", async () => {
  const options = vueOptions;
  const restore = stubGlobals({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ searchEngines: {}, modules: [] }),
    }),
  });
  const restoreConsole = silenceConsoleError();
  try {
    const host = createHost(options);
    await host.loadConfig();

    assert.deepEqual(
      host.searchEngines,
      host.getDefaultSearchEngines(),
      "非数组 searchEngines 应回退到内置数组"
    );
    assert.deepEqual(host.modules, host.getDefaultModules(), "空数组 modules 维持旧的内置回退行为");
    assert.equal(host.selectedSearchEngineId, 1, "回退后选中首个内置引擎");
    assert.doesNotThrow(
      () => vueOptions.computed.selectedSearchEngine.call(host),
      "回退后计算属性不得因非数组而抛出"
    );
  } finally {
    restoreConsole();
    restore();
  }
});

test("localStorage.getItem 抛 SecurityError 时仍继续加载默认配置", async () => {
  const options = vueOptions;
  const requests = [];
  const restore = stubGlobals({
    storageOverrides: {
      getItem() {
        throw new DOMException("Access is denied for this document.", "SecurityError");
      },
    },
    fetchImpl: async (url) => {
      requests.push(url);
      return { ok: true, status: 200, json: async () => loadPresetFixture("default") };
    },
  });
  try {
    const host = createHost(options);
    await startMounted(host);

    assert.equal(requests.length, 1, "读取被拒绝时应继续请求默认配置");
    const dev = await loadPresetFixture("default");
    assert.deepEqual(host.modules, dev.modules, "读取失败不应影响默认配置进入内存");
    assert.deepEqual(host.searchEngines, dev.searchEngines);
  } finally {
    restore();
  }
});

test("localStorage.setItem 抛异常时保留内存导航且不影响交互", async () => {
  const options = vueOptions;
  const restore = stubGlobals({
    storageOverrides: {
      setItem() {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      },
    },
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => loadPresetFixture("default"),
    }),
  });
  const restoreConsole = silenceConsoleError();
  try {
    const host = createHost(options);
    await startMounted(host);

    const dev = await loadPresetFixture("default");
    assert.deepEqual(host.modules, dev.modules, "写入失败时内存中仍应有导航数据");
    assert.ok(host.exportedConfig.length > 0, "写入失败不应阻止导出快照生成");
    assert.match(host.unsaved, /空间不足/);
    assert.match(searchUrl(host.selectedSearchEngine, "kernel"), /^https:\/\/www\.google\.com\/search\?q=kernel$/);
  } finally {
    restoreConsole();
    restore();
  }
});

test("临时回退标记与内部状态不会泄漏到导出配置中", async () => {
  const options = vueOptions;
  const restore = stubGlobals({
    fetchImpl: async () => {
      throw new TypeError("Failed to fetch");
    },
  });
  const restoreConsole = silenceConsoleError();
  try {
    const host = createHost(options);
    await startMounted(host);

    // 持久化内容带临时标记（用于下次启动重试）……
    const persisted = JSON.parse(localStorage.__storage.get("naviConfig"));
    assert.equal(persisted.isFallback, true, "未修改的回退应在本地保留临时标记");

    // ……但导出快照是面向用户的配置文件，不得包含内部字段。
    const exported = JSON.parse(host.exportedConfig);
    assert.equal(Object.hasOwn(exported, "isFallback"), false, "导出不应包含 isFallback");
    assert.equal(Object.hasOwn(exported, "startupToken"), false, "导出不应包含 startupToken");
    assert.equal(Object.hasOwn(exported, "configIsFallback"), false, "导出不应包含 configIsFallback");
    assert.deepEqual(
      Object.keys(exported).sort(),
      ["bgBlur", "bgColor", "bgFollowTheme", "bgImageData", "bgImageUrl", "bgOpacity", "bgOverlayColor", "bgOverlayOpacity", "compactMode", "exportDate", "modules", "schemaVersion", "searchEngines", "selectedSearchEngineId", "theme", "version"],
      "导出只包含格式 2 规定的公开字段",
    );
  } finally {
    restoreConsole();
    restore();
  }
});
