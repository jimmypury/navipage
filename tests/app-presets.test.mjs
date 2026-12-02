import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// 捕获 Vue.createApp 收到的 options。app.js 在模块顶层直接调用 createApp，
// 且 Node 会缓存 ESM 模块，因此整个文件只导入一次；每个测试通过
// options.data() 生成全新状态并重新绑定 methods，彼此互不干扰。
let vueOptions = null;
global.Vue = {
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
  host.calls = [];
  return host;
}

// 替换全局 stub，返回恢复函数。
function stubGlobals({ storage = new Map(), fetchImpl } = {}) {
  const originals = {
    localStorage: global.localStorage,
    fetch: global.fetch,
    document: global.document,
  };

  global.localStorage = {
    getItem(key) {
      return storage.has(key) ? storage.get(key) : null;
    },
    setItem(key, value) {
      storage.set(key, String(value));
    },
    removeItem(key) {
      storage.delete(key);
    },
  };
  if (fetchImpl) global.fetch = fetchImpl;

  // applyBackground() 写 document.body.style；用普通对象即可。
  const style = {};
  global.document = { body: { style } };

  return function restore() {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) {
        delete global[key];
      } else {
        global[key] = value;
      }
    }
  };
}

// 读取真实开发预设作为“测试 fixture”，避免在测试中复制大 JSON。
async function loadDefaultFixture() {
  return JSON.parse(
    await readFile(new URL("../configs/default.json", import.meta.url), "utf8")
  );
}

// 使用内置回退时应得到的搜索引擎 id 序列。
const BUILTIN_ENGINE_IDS = [1, 2, 3];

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
  const fixture = await loadDefaultFixture();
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
  const fixture = await loadDefaultFixture();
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
    const originalError = console.error;
    console.error = () => {};
    try {
      await host.loadConfig();
    } finally {
      console.error = originalError;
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
    const originalError = console.error;
    console.error = () => {};
    try {
      await host.loadConfig();
    } finally {
      console.error = originalError;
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
    const originalError = console.error;
    console.error = () => {};
    try {
      await host.loadConfig();
    } finally {
      console.error = originalError;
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
    assert.equal(logged.length, 1, "解析失败应记录一次错误");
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
    assert.deepEqual(host.modules, saved.modules);
    assert.equal(host.selectedSearchEngineId, 12, "应保留保存的选中引擎（第二项）");
    assert.equal(host.bgColor, "#123456");
    assert.equal(host.bgOpacity, 0.8);
  } finally {
    restore();
  }
});

test("mounted() 在 loadConfig 完成后才执行 initSortable、updateExportedConfig、applyBackground", async () => {
  const options = vueOptions;
  const fixture = await loadDefaultFixture();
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

    // 将三个初始化调用替换为仅记录的 stub；initSortable 原实现依赖
    // this.$refs 与 Sortable，在宿主中无法运行，记录顺序才是本测试的关注点。
    host.initSortable = () => host.calls.push("initSortable");
    host.updateExportedConfig = () => host.calls.push("updateExportedConfig");
    host.applyBackground = () => host.calls.push("applyBackground");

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
      "updateExportedConfig",
      "applyBackground",
    ]);
    assert.deepEqual(host.modules, fixture.modules, "mounted 结束时配置已就位");
  } finally {
    restore();
  }
});
