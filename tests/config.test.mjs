import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  prepareConfig,
  getDefaultSearchEngines,
  getDefaultModules,
  resolveEngineId,
  nextId,
  isWebUrl,
  normalizeAliases,
  userConfig,
  isImageDataUrl,
  getImageDataUrlMime,
  detectImageMime,
} from "../js/config.mjs";
import { iconNames } from "../js/icon-names.mjs";

const ICON_SET = new Set(iconNames);

const readPreset = (key) =>
  JSON.parse(
    readFileSync(new URL(`../configs/${key}.json`, import.meta.url), "utf8"),
  );

const userConfigKeys = [
  "bgBlur",
  "bgColor",
  "bgFollowTheme",
  "bgImageData",
  "bgImageUrl",
  "bgOpacity",
  "bgOverlayColor",
  "bgOverlayOpacity",
  "compactMode",
  "modules",
  "schemaVersion",
  "searchEngines",
  "selectedSearchEngineId",
  "theme",
];

const baseConfig = (overrides = {}) => ({
  schemaVersion: 2,
  searchEngines: getDefaultSearchEngines(),
  selectedSearchEngineId: 1,
  modules: getDefaultModules(),
  theme: "system",
  compactMode: false,
  bgFollowTheme: false,
  bgColor: "#E8EEF7",
  bgImageUrl: "",
  bgImageData: "",
  bgOpacity: 0.6,
  bgBlur: 0,
  bgOverlayColor: "#000000",
  bgOverlayOpacity: 0,
  ...overrides,
});

const minimalLink = (overrides = {}) => ({
  id: 1,
  title: "链接",
  url: "https://example.com/",
  aliases: [],
  iconType: "fa",
  icon: "fa-link",
  ...overrides,
});

const minimalModule = (overrides = {}) => ({
  id: 1,
  title: "模块",
  collapsed: false,
  links: [minimalLink()],
  ...overrides,
});

const minimalEngine = (overrides = {}) => ({
  id: 1,
  name: "引擎",
  searchUrl: "https://search.example.com/",
  homeUrl: "https://search.example.com/",
  queryParam: "q",
  icon: "fa-search",
  ...overrides,
});

const configWith = ({ searchEngines = [], modules = [], ...rest } = {}) => ({
  schemaVersion: 2,
  searchEngines,
  modules,
  ...rest,
});

const findAt = (list, path) => list.find((item) => item.path === path);
const hasCode = (list, path, code) =>
  list.some((item) => item.path === path && item.code === code);

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
]);
const WEBP_BYTES = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP"),
  Buffer.from("VP8 "),
]);
const imageDataUrl = (mime, bytes) =>
  `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
const PNG_URL = imageDataUrl("image/png", PNG_BYTES);
const JPEG_URL = imageDataUrl("image/jpeg", JPEG_BYTES);
const WEBP_URL = imageDataUrl("image/webp", WEBP_BYTES);

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

test("默认搜索引擎与模块迁移自 v2.1.1 并补齐 v2 字段", () => {
  const engines = getDefaultSearchEngines();
  assert.equal(engines.length, 3);
  assert.deepEqual(
    engines.map((engine) => engine.id),
    [1, 2, 3],
  );
  assert.deepEqual(
    engines.map((engine) => engine.name),
    ["Google", "Bing", "Baidu"],
  );
  assert.deepEqual(
    engines.map((engine) => engine.queryParam),
    ["q", "q", "wd"],
  );
  for (const engine of engines) {
    assert.ok(isWebUrl(engine.searchUrl), `searchUrl 应有效: ${engine.searchUrl}`);
    assert.ok(isWebUrl(engine.homeUrl), `homeUrl 应有效: ${engine.homeUrl}`);
    assert.ok(ICON_SET.has(engine.icon), `图标应在目录中: ${engine.icon}`);
  }

  const modules = getDefaultModules();
  assert.equal(modules.length, 3);
  assert.deepEqual(
    modules.map((module) => module.title),
    ["常用 - 国内", "常用 - 国外", "开发与工具"],
  );
  for (const module of modules) {
    assert.equal(module.collapsed, false);
    assert.ok(Array.isArray(module.links) && module.links.length > 0);
    for (const link of module.links) {
      assert.deepEqual(link.aliases, []);
      assert.equal(link.iconType, "fa");
      assert.ok(ICON_SET.has(link.icon), `图标应在目录中: ${link.icon}`);
      assert.ok(isWebUrl(link.url), `链接应有效: ${link.url}`);
    }
  }
});

test("默认数据每次返回独立副本", () => {
  const engines = getDefaultSearchEngines();
  engines[0].name = "Changed";
  assert.equal(getDefaultSearchEngines()[0].name, "Google");

  const modules = getDefaultModules();
  modules[0].links[0].url = "https://changed.example/";
  modules[0].title = "Changed";
  assert.equal(getDefaultModules()[0].links[0].url, "https://www.zhihu.com/");
  assert.equal(getDefaultModules()[0].title, "常用 - 国内");
});

test("内置默认数据可按 default 来源通过校验并采用跟随系统的新用户默认外观", () => {
  const raw = {
    searchEngines: getDefaultSearchEngines(),
    modules: getDefaultModules(),
  };
  const result = prepareConfig(raw, "default");
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.value.schemaVersion, 2);
  assert.equal(result.value.theme, "system");
  assert.equal(result.value.compactMode, false);
  assert.equal(result.value.selectedSearchEngineId, 1);
  assert.equal(result.value.bgColor, "#46a3ff");
  assert.equal(result.value.bgOpacity, 0.5);
  assert.equal(result.value.bgImageUrl, "");
  assert.equal(result.value.bgImageData, "");
  assert.equal(result.value.bgBlur, 0);
  assert.equal(result.value.bgOverlayColor, "#000000");
  assert.equal(result.value.bgOverlayOpacity, 0);
  assert.deepEqual(
    Object.keys(result.value).sort(),
    ["schemaVersion", ...userConfigKeys.filter((key) => key !== "schemaVersion")].sort(),
  );
});

test("空数组在 default/import 来源下有效且不被内置数据替换", () => {
  const raw = { searchEngines: [], modules: [] };
  for (const source of ["default", "import"]) {
    const result = prepareConfig(raw, source);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.value.searchEngines, []);
    assert.deepEqual(result.value.modules, []);
    assert.equal(result.value.selectedSearchEngineId, null);
  }
  assert.equal(prepareConfig(raw, "default").value.theme, "system");
  assert.equal(prepareConfig(raw, "import").value.theme, "light");
});

test("userConfig 只投影纯配置字段并固定 schemaVersion: 2", () => {
  const state = {
    ...baseConfig(),
    name: "开发",
    version: "2.2.0",
    exportDate: "2026-12-29T08:00:00.000Z",
    isFallback: true,
    startupToken: 3,
    configIsFallback: true,
    editMode: true,
    presets: [],
    theme: "dark",
    compactMode: true,
  };
  const result = userConfig(state);
  assert.deepEqual(Object.keys(result).sort(), userConfigKeys);
  assert.equal(result.schemaVersion, 2);
  assert.equal(result.theme, "dark");
  assert.equal(result.compactMode, true);
  assert.equal(Object.hasOwn(result, "version"), false);
  assert.equal(Object.hasOwn(result, "exportDate"), false);
  assert.equal(Object.hasOwn(result, "name"), false);
  assert.equal(Object.hasOwn(result, "isFallback"), false);
  assert.equal(Object.hasOwn(result, "startupToken"), false);
  assert.equal(Object.hasOwn(result, "editMode"), false);
  assert.equal(result.searchEngines, state.searchEngines);
  assert.equal(result.modules, state.modules);
});

test("resolveEngineId 保持有效选择，否则选第一个，空列表返回 null", () => {
  const engines = [{ id: 3 }, { id: 5 }];
  assert.equal(resolveEngineId(engines, 5), 5);
  assert.equal(resolveEngineId(engines, 3), 3);
  assert.equal(resolveEngineId(engines, 9), 3);
  assert.equal(resolveEngineId(engines, null), 3);
  assert.equal(resolveEngineId(engines, "5"), 3);
  assert.equal(resolveEngineId([], 5), null);
  assert.equal(resolveEngineId([], null), null);
  assert.equal(resolveEngineId(null, 1), null);

  // 删除非选中项不改变选择，删除选中项与最后一项后分别回退与置空。
  const afterRemovingOther = engines.filter((engine) => engine.id !== 3);
  assert.equal(resolveEngineId(afterRemovingOther, 5), 5);
  const afterRemovingSelected = engines.filter((engine) => engine.id !== 5);
  assert.equal(resolveEngineId(afterRemovingSelected, 5), 3);
  const cleared = [];
  assert.equal(resolveEngineId(cleared, 5), null);
  // 删除最后一项后再新增，选中新引擎（即使 ID 与已删除的不同）。
  const reAdded = [{ id: 7 }];
  const selection = resolveEngineId(reAdded, resolveEngineId(cleared, 5));
  assert.equal(selection, 7);
});

test("nextId 返回最大安全正整数 ID 加一，忽略无效成员", () => {
  assert.equal(nextId([]), 1);
  assert.equal(nextId(null), 1);
  assert.equal(nextId([{ id: 1 }, { id: 2 }, { id: 3 }]), 4);
  assert.equal(nextId([{ id: 2 }, { id: 7 }]), 8);
  assert.equal(nextId([null, {}, { id: 0 }, { id: -4 }, { id: 1.5 }, { id: "5" }]), 1);
  assert.equal(nextId([{ id: 3 }, null, { id: 1 }, { id: 3 }]), 4);
});

test("nextId 在达到最大安全整数时回收最小可用编号", () => {
  assert.equal(nextId([{ id: Number.MAX_SAFE_INTEGER }]), 1);
  assert.equal(nextId([{ id: Number.MAX_SAFE_INTEGER }, { id: 1 }]), 2);
  assert.equal(
    nextId([
      { id: Number.MAX_SAFE_INTEGER },
      { id: 1 },
      { id: 2 },
      { id: 3 },
    ]),
    4,
  );
  assert.equal(
    nextId([{ id: Number.MAX_SAFE_INTEGER - 1 }]),
    Number.MAX_SAFE_INTEGER,
  );
});

test("isWebUrl 只接受显式 HTTP(S) 绝对地址", () => {
  const valid = [
    "https://example.com",
    "https://example.com/",
    "http://example.com/path?q=1#frag",
    "https://sub.example.com:8443/a",
    "https://例子.测试/路径?q=1",
  ];
  for (const value of valid) {
    assert.equal(isWebUrl(value), true, `应接受: ${value}`);
  }

  const invalid = [
    "",
    "example.com",
    "/relative/path",
    "//example.com",
    "ftp://example.com/file",
    "javascript:alert(1)",
    "mailto:someone@example.com",
    "file:///etc/passwd",
    "data:image/png;base64,AAAA",
    "https://",
    "http://",
    "https://user:secret@example.com/",
    "https://user@example.com/",
    "https://@example.com/",
    " https://example.com",
    "https://example.com ",
    "https://example.com/\n",
    "https://example.com/\u0000",
    "https://exa mple.com/",
    "https://example.com:99999/",
    null,
    undefined,
    123,
    ["https://example.com"],
  ];
  for (const value of invalid) {
    assert.equal(isWebUrl(value), false, `应拒绝: ${String(value)}`);
  }
});

test("normalizeAliases 去空白、丢弃空项、按 NFKC/大小写/空白折叠去重并保留首次展示值", () => {
  const input = [
    " gh ",
    "GH",
    "",
    "   ",
    "代码仓库",
    " 代码仓库 ",
    "ＧＨ",
    "Code   Repo",
    "code repo",
    "GitHub",
    "ＧｉｔＨｕｂ",
  ];
  const snapshot = [...input];
  assert.deepEqual(normalizeAliases(input), ["gh", "代码仓库", "Code   Repo", "GitHub"]);
  assert.deepEqual(input, snapshot, "不应修改输入数组");

  assert.deepEqual(normalizeAliases(["gh", 42, null, "GH"]), ["gh"]);
  assert.deepEqual(normalizeAliases([]), []);
  assert.deepEqual(normalizeAliases(null), []);
  assert.deepEqual(normalizeAliases("gh"), []);
});

test("图片 Data URL 同步校验 PNG/JPEG/WebP 头部、Base64 与声明 MIME", () => {
  assert.equal(getImageDataUrlMime(PNG_URL), "image/png");
  assert.equal(getImageDataUrlMime(JPEG_URL), "image/jpeg");
  assert.equal(getImageDataUrlMime(WEBP_URL), "image/webp");
  assert.equal(isImageDataUrl(PNG_URL), true);
  assert.equal(isImageDataUrl(JPEG_URL), true);
  assert.equal(isImageDataUrl(WEBP_URL), true);

  // 同一图片头不能冒充其他 MIME。
  assert.equal(isImageDataUrl(imageDataUrl("image/png", JPEG_BYTES)), false);
  assert.equal(isImageDataUrl(imageDataUrl("image/jpeg", PNG_BYTES)), false);
  assert.equal(getImageDataUrlMime(imageDataUrl("image/webp", PNG_BYTES)), null);
  // 图片头后必须还有 PNG 的完整 8 字节签名等；截断签名无效。
  assert.equal(isImageDataUrl("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(isImageDataUrl("data:image/png;base64,iVBORw0KGgo"), false);
  assert.equal(isImageDataUrl("data:image/png;base64,AAAA"), false);

  const invalid = [
    "",
    null,
    undefined,
    42,
    "data:image/svg+xml;base64,AAAA",
    "data:image/gif;base64,AAAA",
    "data:image/jpg;base64,AAAA",
    `data:text/plain;base64,${PNG_BYTES.toString("base64")}`,
    `${PNG_URL}\n`,
    `${PNG_URL} `,
    `${PNG_URL.slice(0, -1)}!`,
    `data:image/png;base64,${Buffer.from(PNG_BYTES).toString("base64").slice(0, -1)}`,
    `data:image/png;base64,${Buffer.from(PNG_BYTES).toString("base64").replace(/.$/, "A")}A`,
  ];
  for (const value of invalid) {
    assert.equal(isImageDataUrl(value), false, `应拒绝: ${String(value)}`);
  }
});

test("detectImageMime 识别多种字节输入并拒绝未知格式", () => {
  assert.equal(detectImageMime(PNG_BYTES), "image/png");
  assert.equal(detectImageMime(new Uint8Array(JPEG_BYTES)), "image/jpeg");
  assert.equal(detectImageMime(WEBP_BYTES), "image/webp");
  assert.equal(detectImageMime([...PNG_BYTES]), "image/png");
  assert.equal(detectImageMime(new Uint8Array(WEBP_BYTES).buffer), "image/webp");
  assert.equal(detectImageMime(Buffer.from("GIF89a")), null);
  assert.equal(detectImageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46])), null);
  assert.equal(detectImageMime(PNG_BYTES.subarray(0, 7)), null);
  assert.equal(detectImageMime(null), null);
  assert.equal(detectImageMime("RIFF"), null);
});

test("非普通对象根立即失败且不返回 value", () => {
  for (const raw of [null, undefined, [], "x", 42, true, new Date()]) {
    const result = prepareConfig(raw);
    assert.equal(result.value, null);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].path, "");
    assert.equal(result.errors[0].code, "invalid-root");
    assert.equal(typeof result.errors[0].message, "string");
    assert.ok(result.errors[0].message.length > 0);
  }
});

test("格式版本迁移：缺省或 1 走旧版，2 现行，更高或非法版本拒绝", () => {
  const legacy = prepareConfig(
    { searchEngines: [], modules: [] },
    "import",
  );
  assert.deepEqual(legacy.errors, []);
  assert.equal(legacy.value.schemaVersion, 2);
  assert.equal(legacy.value.theme, "light");

  const withV1 = prepareConfig(
    { schemaVersion: 1, searchEngines: [], modules: [] },
    "import",
  );
  assert.deepEqual(withV1.errors, []);
  assert.equal(withV1.value.schemaVersion, 2);
  assert.equal(withV1.value.theme, "light");

  const withV2 = prepareConfig(
    { schemaVersion: 2, searchEngines: [], modules: [] },
    "import",
  );
  assert.deepEqual(withV2.errors, []);
  assert.equal(withV2.value.theme, "system");

  for (const version of [3, 99]) {
    const result = prepareConfig(
      { schemaVersion: version, searchEngines: [], modules: [] },
      "local",
    );
    assert.equal(result.value, null);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].path, "schemaVersion");
    assert.equal(result.errors[0].code, "unsupported-schema-version");
  }
  for (const version of [0, -1, 1.5, "2", null, true, {}, []]) {
    const result = prepareConfig(
      { schemaVersion: version, searchEngines: [], modules: [] },
      "import",
    );
    assert.equal(result.value, null, `版本应非法: ${String(version)}`);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].path, "schemaVersion");
    assert.equal(result.errors[0].code, "invalid-schema-version");
  }
});

test("导入/预设要求两个集合数组；旧本地缺一个补齐并提示，缺两个进入恢复", () => {
  for (const source of ["import", "preset", "default", "edit"]) {
    const result = prepareConfig({}, source);
    assert.equal(result.value, null);
    assert.ok(hasCode(result.errors, "searchEngines", "missing-collection"));
    assert.ok(hasCode(result.errors, "modules", "missing-collection"));
  }
  for (const raw of [
    { searchEngines: {}, modules: [] },
    { searchEngines: [], modules: {} },
    { searchEngines: null, modules: [] },
    { searchEngines: [], modules: null },
  ]) {
    const result = prepareConfig(raw, "import");
    assert.equal(result.value, null);
    assert.equal(result.errors.length, 1);
  }
  const wrongType = prepareConfig({ searchEngines: {}, modules: [] }, "local");
  assert.equal(wrongType.value, null);
  assert.equal(wrongType.errors[0].path, "searchEngines");
  assert.equal(wrongType.errors[0].code, "invalid-collection");

  const fillEngines = prepareConfig({ modules: [] }, "local");
  assert.deepEqual(fillEngines.errors, []);
  assert.deepEqual(fillEngines.value.searchEngines, getDefaultSearchEngines());
  assert.deepEqual(fillEngines.value.modules, []);
  assert.ok(hasCode(fillEngines.warnings, "searchEngines", "missing-collection"));
  assert.equal(fillEngines.value.theme, "light");

  const fillModules = prepareConfig({ searchEngines: [] }, "local");
  assert.deepEqual(fillModules.errors, []);
  assert.deepEqual(fillModules.value.modules, getDefaultModules());
  assert.deepEqual(fillModules.value.searchEngines, []);
  assert.ok(hasCode(fillModules.warnings, "modules", "missing-collection"));

  const bothMissing = prepareConfig({}, "local");
  assert.equal(bothMissing.value, null);
  assert.equal(bothMissing.errors.length, 1);
  assert.equal(bothMissing.errors[0].path, "");
  assert.equal(bothMissing.errors[0].code, "missing-collections");

  // 现行格式的本地配置缺集合不再静默补齐。
  const currentMissing = prepareConfig({ schemaVersion: 2, modules: [] }, "local");
  assert.equal(currentMissing.value, null);
  assert.ok(hasCode(currentMissing.errors, "searchEngines", "missing-collection"));
});

test("主题缺失按来源取值：default=system、旧 local/import=light、preset 省略，显式值保留", () => {
  const legacy = { searchEngines: [], modules: [] };
  assert.equal(prepareConfig(legacy, "local").value.theme, "light");
  assert.equal(prepareConfig(legacy, "import").value.theme, "light");
  assert.equal(prepareConfig(legacy, "default").value.theme, "system");
  assert.equal(prepareConfig(legacy, "edit").value.theme, "system");
  assert.equal(prepareConfig(legacy, "preset").value.theme, undefined);
  assert.equal(Object.hasOwn(prepareConfig(legacy, "preset").value, "theme"), false);
  assert.equal(Object.hasOwn(prepareConfig(legacy, "preset").value, "compactMode"), false);

  const current = { schemaVersion: 2, searchEngines: [], modules: [] };
  for (const source of ["local", "import", "default", "edit"]) {
    assert.equal(prepareConfig(current, source).value.theme, "system", source);
    assert.equal(prepareConfig(current, source).value.compactMode, false, source);
  }
  assert.equal(Object.hasOwn(prepareConfig(current, "preset").value, "theme"), false);

  const explicit = prepareConfig(
    { ...current, theme: "dark", compactMode: true },
    "preset",
  );
  assert.equal(explicit.value.theme, "dark");
  assert.equal(explicit.value.compactMode, true);

  for (const theme of ["light", "dark", "system"]) {
    assert.equal(
      prepareConfig({ ...current, theme }, "import").value.theme,
      theme,
    );
  }
  for (const theme of ["blue", "", null, 1, true]) {
    const result = prepareConfig({ ...current, theme }, "import");
    assert.equal(result.value, null);
    assert.ok(hasCode(result.errors, "theme", "invalid-theme"));
  }
  for (const compactMode of ["yes", 1, null, {}]) {
    const result = prepareConfig(
      { ...current, compactMode },
      "import",
    );
    assert.equal(result.value, null);
    assert.ok(hasCode(result.errors, "compactMode", "invalid-compact-mode"));
  }
});

test("外观字段缺失按默认值补齐，显式 0 保留，越界与错型拒绝", () => {
  const defaults = prepareConfig(
    { schemaVersion: 2, searchEngines: [], modules: [] },
    "import",
  );
  assert.deepEqual(defaults.errors, []);
  assert.equal(defaults.value.bgColor, "#46a3ff");
  assert.equal(defaults.value.bgOpacity, 0.5);
  assert.equal(defaults.value.bgBlur, 0);
  assert.equal(defaults.value.bgOverlayColor, "#000000");
  assert.equal(defaults.value.bgOverlayOpacity, 0);
  assert.equal(defaults.value.bgImageUrl, "");
  assert.equal(defaults.value.bgImageData, "");

  const explicitZero = prepareConfig(
    {
      schemaVersion: 2,
      searchEngines: [],
      modules: [],
      bgOpacity: 0,
      bgBlur: 0,
      bgOverlayOpacity: 0,
      bgColor: "#000000",
      bgOverlayColor: "#FFFFFF",
    },
    "import",
  );
  assert.deepEqual(explicitZero.errors, []);
  assert.equal(explicitZero.value.bgOpacity, 0);
  assert.equal(explicitZero.value.bgBlur, 0);
  assert.equal(explicitZero.value.bgOverlayOpacity, 0);
  assert.equal(explicitZero.value.bgColor, "#000000");
  assert.equal(explicitZero.value.bgOverlayColor, "#FFFFFF");

  const boundaries = prepareConfig(
    {
      schemaVersion: 2,
      searchEngines: [],
      modules: [],
      bgOpacity: 1,
      bgBlur: 24,
      bgOverlayOpacity: 1,
    },
    "import",
  );
  assert.deepEqual(boundaries.errors, []);
  assert.equal(boundaries.value.bgOpacity, 1);
  assert.equal(boundaries.value.bgBlur, 24);
  assert.equal(boundaries.value.bgOverlayOpacity, 1);

  const invalidCases = [
    { bgFollowTheme: "false", path: "bgFollowTheme", code: "invalid-bg-follow-theme" },
    { bgColor: "#fff", path: "bgColor", code: "invalid-color" },
    { bgColor: "red", path: "bgColor", code: "invalid-color" },
    { bgColor: null, path: "bgColor", code: "invalid-color" },
    { bgColor: 123, path: "bgColor", code: "invalid-color" },
    { bgOverlayColor: "#12345G", path: "bgOverlayColor", code: "invalid-color" },
    { bgOverlayColor: null, path: "bgOverlayColor", code: "invalid-color" },
    { bgOpacity: -0.1, path: "bgOpacity", code: "invalid-bg-opacity" },
    { bgOpacity: 1.1, path: "bgOpacity", code: "invalid-bg-opacity" },
    { bgOpacity: Number.NaN, path: "bgOpacity", code: "invalid-bg-opacity" },
    { bgOpacity: Number.POSITIVE_INFINITY, path: "bgOpacity", code: "invalid-bg-opacity" },
    { bgOpacity: "0.5", path: "bgOpacity", code: "invalid-bg-opacity" },
    { bgOpacity: null, path: "bgOpacity", code: "invalid-bg-opacity" },
    { bgBlur: -1, path: "bgBlur", code: "invalid-bg-blur" },
    { bgBlur: 25, path: "bgBlur", code: "invalid-bg-blur" },
    { bgBlur: 1.5, path: "bgBlur", code: "invalid-bg-blur" },
    { bgBlur: "2", path: "bgBlur", code: "invalid-bg-blur" },
    { bgBlur: null, path: "bgBlur", code: "invalid-bg-blur" },
    { bgOverlayOpacity: -0.01, path: "bgOverlayOpacity", code: "invalid-bg-overlay-opacity" },
    { bgOverlayOpacity: 1.01, path: "bgOverlayOpacity", code: "invalid-bg-overlay-opacity" },
    { bgOverlayOpacity: "0", path: "bgOverlayOpacity", code: "invalid-bg-overlay-opacity" },
    { bgOverlayOpacity: null, path: "bgOverlayOpacity", code: "invalid-bg-overlay-opacity" },
  ];
  for (const { path, code, ...fields } of invalidCases) {
    const result = prepareConfig(
      { schemaVersion: 2, searchEngines: [], modules: [], ...fields },
      "import",
    );
    assert.equal(result.value, null, `应拒绝: ${JSON.stringify(fields)}`);
    assert.ok(
      hasCode(result.errors, path, code),
      `应报告 ${path}/${code}，实际: ${JSON.stringify(result.errors)}`,
    );
  }
});

test("背景来源校验：远程 URL、本地图片 Data URL 与空值", () => {
  const valid = prepareConfig(
    {
      schemaVersion: 2,
      searchEngines: [],
      modules: [],
      bgImageUrl: "https://images.example.com/bg.png",
      bgImageData: "",
    },
    "import",
  );
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.value.bgImageUrl, "https://images.example.com/bg.png");

  for (const [url, mime] of [
    [PNG_URL, "image/png"],
    [JPEG_URL, "image/jpeg"],
    [WEBP_URL, "image/webp"],
  ]) {
    const result = prepareConfig(
      { schemaVersion: 2, searchEngines: [], modules: [], bgImageData: url },
      "import",
    );
    assert.deepEqual(result.errors, [], mime);
    assert.equal(result.value.bgImageData, url);
    assert.equal(result.value.bgImageUrl, "");
  }

  for (const bgImageUrl of [
    "images.example.com/bg.png",
    "ftp://images.example.com/bg.png",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    " https://images.example.com/bg.png",
    42,
    null,
  ]) {
    const result = prepareConfig(
      { schemaVersion: 2, searchEngines: [], modules: [], bgImageUrl },
      "import",
    );
    assert.equal(result.value, null, `应拒绝 bgImageUrl: ${String(bgImageUrl)}`);
    assert.ok(hasCode(result.errors, "bgImageUrl", "invalid-bg-image-url"));
  }

  for (const bgImageData of [
    "data:image/svg+xml;base64,AAAA",
    "data:image/gif;base64,AAAA",
    "data:image/png;base64,AAAA",
    "https://images.example.com/bg.png",
    42,
    null,
  ]) {
    const result = prepareConfig(
      { schemaVersion: 2, searchEngines: [], modules: [], bgImageData },
      "import",
    );
    assert.equal(result.value, null, `应拒绝 bgImageData: ${String(bgImageData)}`);
    assert.ok(hasCode(result.errors, "bgImageData", "invalid-bg-image-data"));
  }
});

test("旧版两个背景来源同时非空保留本地图片并提示；现行格式拒绝", () => {
  const legacyRaw = {
    bgImageUrl: "https://images.example.com/bg.png",
    bgImageData: PNG_URL,
    searchEngines: [],
    modules: [],
  };
  for (const source of ["local", "import", "preset"]) {
    const result = prepareConfig(legacyRaw, source);
    assert.deepEqual(result.errors, [], source);
    assert.equal(result.value.bgImageData, PNG_URL);
    assert.equal(result.value.bgImageUrl, "");
    assert.ok(
      hasCode(result.warnings, "bgImageUrl", "legacy-image-source-conflict"),
      source,
    );
  }

  const current = prepareConfig(
    {
      schemaVersion: 2,
      searchEngines: [],
      modules: [],
      bgImageUrl: "https://images.example.com/bg.png",
      bgImageData: PNG_URL,
    },
    "local",
  );
  assert.equal(current.value, null);
  assert.ok(hasCode(current.errors, "bgImageUrl", "conflicting-image-sources"));
});

test("搜索引擎校验：必填字段、queryParam 清理、图标回退与非法记录", () => {
  const ok = prepareConfig(
    configWith({
      searchEngines: [minimalEngine({ queryParam: "  q  ", iconType: "fa" })],
    }),
    "import",
  );
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.warnings, []);
  assert.equal(ok.value.searchEngines[0].queryParam, "q");
  assert.equal(Object.hasOwn(ok.value.searchEngines[0], "iconType"), false);

  const missingHome = prepareConfig(
    configWith({
      searchEngines: [
        { id: 1, name: "E", searchUrl: "https://e.example/", queryParam: "q", icon: "fa-search" },
      ],
    }),
    "import",
  );
  assert.deepEqual(missingHome.errors, []);
  assert.equal(missingHome.value.searchEngines[0].homeUrl, "");

  const cases = [
    [{ name: " " }, "searchEngines[0].name", "invalid-engine-name"],
    [{ name: 5 }, "searchEngines[0].name", "invalid-engine-name"],
    [{ searchUrl: "e.example/search" }, "searchEngines[0].searchUrl", "invalid-search-url"],
    [{ searchUrl: "ftp://e.example/" }, "searchEngines[0].searchUrl", "invalid-search-url"],
    [{ searchUrl: 5 }, "searchEngines[0].searchUrl", "invalid-search-url"],
    [{ homeUrl: "e.example" }, "searchEngines[0].homeUrl", "invalid-home-url"],
    [{ homeUrl: 5 }, "searchEngines[0].homeUrl", "invalid-home-url"],
    [{ queryParam: "" }, "searchEngines[0].queryParam", "invalid-query-param"],
    [{ queryParam: "   " }, "searchEngines[0].queryParam", "invalid-query-param"],
    [{ queryParam: "a?b" }, "searchEngines[0].queryParam", "invalid-query-param"],
    [{ queryParam: "a&b" }, "searchEngines[0].queryParam", "invalid-query-param"],
    [{ queryParam: "a=b" }, "searchEngines[0].queryParam", "invalid-query-param"],
    [{ queryParam: "a#b" }, "searchEngines[0].queryParam", "invalid-query-param"],
    [{ queryParam: 5 }, "searchEngines[0].queryParam", "invalid-query-param"],
    [{ id: 0 }, "searchEngines[0].id", "invalid-id"],
    [{ id: "1" }, "searchEngines[0].id", "invalid-id"],
    [{ id: 1.5 }, "searchEngines[0].id", "invalid-id"],
    [{ iconType: "image" }, "searchEngines[0].iconType", "invalid-icon-type"],
    [{ iconType: null }, "searchEngines[0].iconType", "invalid-icon-type"],
  ];
  for (const [overrides, path, code] of cases) {
    const result = prepareConfig(
      configWith({ searchEngines: [minimalEngine(overrides)] }),
      "import",
    );
    assert.equal(result.value, null, `应拒绝: ${JSON.stringify(overrides)}`);
    assert.ok(
      hasCode(result.errors, path, code),
      `应报告 ${path}/${code}，实际: ${JSON.stringify(result.errors)}`,
    );
  }

  for (const engine of [null, "x", []]) {
    const result = prepareConfig(
      configWith({ searchEngines: [engine] }),
      "import",
    );
    assert.equal(result.value, null);
    assert.ok(hasCode(result.errors, "searchEngines[0]", "invalid-engine"));
  }

  for (const icon of [undefined, "", "fa-not-exists", 5]) {
    const engine = minimalEngine();
    if (icon === undefined) delete engine.icon;
    else engine.icon = icon;
    const result = prepareConfig(
      configWith({ searchEngines: [engine] }),
      "import",
    );
    assert.deepEqual(result.errors, [], String(icon));
    assert.equal(result.value.searchEngines[0].icon, "fa-search");
    assert.ok(hasCode(result.warnings, "searchEngines[0].icon", "icon-fallback"));
  }

  const duplicate = prepareConfig(
    configWith({ searchEngines: [minimalEngine(), minimalEngine()] }),
    "import",
  );
  assert.equal(duplicate.value, null);
  assert.ok(hasCode(duplicate.errors, "searchEngines[1].id", "duplicate-engine-id"));

  const unknown = prepareConfig(
    configWith({ searchEngines: [{ ...minimalEngine(), extra: 1 }] }),
    "import",
  );
  assert.deepEqual(unknown.errors, []);
  assert.ok(hasCode(unknown.warnings, "searchEngines[0].extra", "unknown-field"));
  assert.equal(Object.hasOwn(unknown.value.searchEngines[0], "extra"), false);
});

test("链接校验：标题、地址、别名、图标与非法记录不可绕过", () => {
  const cases = [
    [{ link: null, path: "modules[0].links[0]", code: "invalid-link" }],
    [{ link: "x", path: "modules[0].links[0]", code: "invalid-link" }],
    [{ link: { title: "" }, path: "modules[0].links[0].title", code: "invalid-link-title" }],
    [{ link: { title: "   " }, path: "modules[0].links[0].title", code: "invalid-link-title" }],
    [{ link: { title: 5 }, path: "modules[0].links[0].title", code: "invalid-link-title" }],
    [{ link: { url: "example.com" }, path: "modules[0].links[0].url", code: "invalid-url" }],
    [{ link: { url: "ftp://example.com/" }, path: "modules[0].links[0].url", code: "invalid-url" }],
    [{ link: { url: "javascript:alert(1)" }, path: "modules[0].links[0].url", code: "invalid-url" }],
    [{ link: { url: "data:image/png;base64,AAAA" }, path: "modules[0].links[0].url", code: "invalid-url" }],
    [{ link: { url: "https://user:secret@example.com/" }, path: "modules[0].links[0].url", code: "invalid-url" }],
    [{ link: { url: " https://example.com/" }, path: "modules[0].links[0].url", code: "invalid-url" }],
    [{ link: { id: 0 }, path: "modules[0].links[0].id", code: "invalid-id" }],
    [{ link: { aliases: "gh" }, path: "modules[0].links[0].aliases", code: "invalid-aliases" }],
    [{ link: { aliases: null }, path: "modules[0].links[0].aliases", code: "invalid-aliases" }],
    [{ link: { aliases: ["gh", 2] }, path: "modules[0].links[0].aliases[1]", code: "invalid-alias" }],
    [{ link: { iconType: "png" }, path: "modules[0].links[0].iconType", code: "invalid-icon-type" }],
    [{ link: { iconType: null }, path: "modules[0].links[0].iconType", code: "invalid-icon-type" }],
    [{ link: { iconType: "image", icon: "data:image/png;base64,AAAA" }, path: "modules[0].links[0].icon", code: "invalid-image-url" }],
    [{ link: { iconType: "image", icon: 5 }, path: "modules[0].links[0].icon", code: "invalid-image-url" }],
    [{ link: { iconType: "image", icon: null }, path: "modules[0].links[0].icon", code: "invalid-image-url" }],
  ];
  for (const [item] of cases) {
    const link =
      item.link === null || item.link === "x"
        ? item.link
        : { ...minimalLink(), ...item.link };
    const result = prepareConfig(
      configWith({ modules: [minimalModule({ links: [link] })] }),
      "import",
    );
    assert.equal(result.value, null, `应拒绝: ${JSON.stringify(item.link)}`);
    assert.ok(
      hasCode(result.errors, item.path, item.code),
      `应报告 ${item.path}/${item.code}，实际: ${JSON.stringify(result.errors)}`,
    );
  }

  // 别名可空；缺失补 []；空项丢弃；按规则去重。
  const aliasesConfig = prepareConfig(
    configWith({
      modules: [
        minimalModule({
          links: [
            minimalLink({ id: 1, aliases: [] }),
            { ...minimalLink({ id: 2, url: "https://b.example/" }), aliases: undefined },
            minimalLink({ id: 3, url: "https://c.example/", aliases: [" gh ", "GH", "", "代码"] }),
            minimalLink({ id: 4, url: "https://d.example/", aliases: ["  "] }),
          ],
        }),
      ],
    }),
    "import",
  );
  assert.deepEqual(aliasesConfig.errors, []);
  assert.deepEqual(aliasesConfig.warnings, []);
  assert.deepEqual(
    aliasesConfig.value.modules[0].links.map((link) => link.aliases),
    [[], [], ["gh", "代码"], []],
  );

  // 缺 iconType 按 fa；FA 空/未知回退 fa-link 并提示；image 空值保留。
  const missingType = prepareConfig(
    configWith({
      modules: [
        minimalModule({
          links: [
            {
              id: 1,
              title: "A",
              url: "https://a.example/",
              icon: "fa-github",
            },
          ],
        }),
      ],
    }),
    "import",
  );
  assert.deepEqual(missingType.errors, []);
  assert.deepEqual(missingType.warnings, []);
  assert.equal(missingType.value.modules[0].links[0].iconType, "fa");
  assert.equal(missingType.value.modules[0].links[0].icon, "fa-github");

  for (const icon of [undefined, "", "fa-not-exists", 5]) {
    const link = minimalLink();
    if (icon === undefined) delete link.icon;
    else link.icon = icon;
    const result = prepareConfig(
      configWith({ modules: [minimalModule({ links: [link] })] }),
      "import",
    );
    assert.deepEqual(result.errors, [], String(icon));
    assert.equal(result.value.modules[0].links[0].icon, "fa-link");
    assert.ok(
      hasCode(result.warnings, "modules[0].links[0].icon", "icon-fallback"),
    );
  }

  const imageIcons = prepareConfig(
    configWith({
      modules: [
        minimalModule({
          links: [
            minimalLink({ id: 1, iconType: "image", icon: "" }),
            { ...minimalLink({ id: 2, url: "https://b.example/", iconType: "image" }), icon: undefined },
            minimalLink({ id: 3, url: "https://c.example/", iconType: "image", icon: "https://cdn.example/i.png" }),
          ],
        }),
      ],
    }),
    "import",
  );
  assert.deepEqual(imageIcons.errors, []);
  assert.deepEqual(imageIcons.warnings, []);
  assert.deepEqual(
    imageIcons.value.modules[0].links.map((link) => [link.iconType, link.icon]),
    [
      ["image", ""],
      ["image", ""],
      ["image", "https://cdn.example/i.png"],
    ],
  );

  const unknown = prepareConfig(
    configWith({
      modules: [
        minimalModule({
          links: [{ ...minimalLink(), extra: 1 }],
        }),
      ],
    }),
    "import",
  );
  assert.deepEqual(unknown.errors, []);
  assert.ok(hasCode(unknown.warnings, "modules[0].links[0].extra", "unknown-field"));
  assert.equal(Object.hasOwn(unknown.value.modules[0].links[0], "extra"), false);
});

test("模块校验：空标题旧版迁移、collapsed、links 数组与成员错误", () => {
  const currentEmptyTitle = prepareConfig(
    configWith({ modules: [minimalModule({ title: "   " })] }),
    "import",
  );
  assert.equal(currentEmptyTitle.value, null);
  assert.ok(hasCode(currentEmptyTitle.errors, "modules[0].title", "invalid-module-title"));

  const legacyEmptyTitle = prepareConfig(
    {
      searchEngines: [],
      modules: [
        minimalModule({ id: 1, title: "正常模块" }),
        minimalModule({ id: 2, title: "", links: [minimalLink()] }),
      ],
    },
    "import",
  );
  assert.deepEqual(legacyEmptyTitle.errors, []);
  assert.equal(legacyEmptyTitle.value.modules[1].title, "未命名模块 2");
  assert.equal(legacyEmptyTitle.value.modules[1].links.length, 1);
  assert.ok(hasCode(legacyEmptyTitle.warnings, "modules[1].title", "unnamed-module"));

  const nonStringTitle = prepareConfig(
    { searchEngines: [], modules: [{ id: 1, title: null, links: [] }] },
    "import",
  );
  assert.equal(nonStringTitle.value, null);
  assert.ok(hasCode(nonStringTitle.errors, "modules[0].title", "invalid-module-title"));

  for (const module of [null, "x", []]) {
    const result = prepareConfig(
      configWith({ modules: [module] }),
      "import",
    );
    assert.equal(result.value, null);
    assert.ok(hasCode(result.errors, "modules[0]", "invalid-module"));
  }

  const missingLinks = prepareConfig(
    configWith({ modules: [{ id: 1, title: "M" }] }),
    "import",
  );
  assert.equal(missingLinks.value, null);
  assert.ok(hasCode(missingLinks.errors, "modules[0].links", "invalid-links"));

  const linksNull = prepareConfig(
    configWith({ modules: [minimalModule({ links: null })] }),
    "import",
  );
  assert.equal(linksNull.value, null);
  assert.ok(hasCode(linksNull.errors, "modules[0].links", "invalid-links"));

  const nullMember = prepareConfig(
    configWith({ modules: [minimalModule({ links: [null] })] }),
    "import",
  );
  assert.equal(nullMember.value, null);
  assert.ok(hasCode(nullMember.errors, "modules[0].links[0]", "invalid-link"));

  const collapsedMissing = prepareConfig(
    configWith({
      modules: [{ id: 1, title: "M", links: [minimalLink()] }],
    }),
    "import",
  );
  assert.deepEqual(collapsedMissing.errors, []);
  assert.equal(collapsedMissing.value.modules[0].collapsed, false);

  const collapsedTrue = prepareConfig(
    configWith({ modules: [minimalModule({ collapsed: true })] }),
    "import",
  );
  assert.equal(collapsedTrue.value.modules[0].collapsed, true);

  for (const collapsed of ["yes", 1, null, {}]) {
    const result = prepareConfig(
      configWith({ modules: [minimalModule({ collapsed })] }),
      "import",
    );
    assert.equal(result.value, null);
    assert.ok(hasCode(result.errors, "modules[0].collapsed", "invalid-collapsed"));
  }

  for (const id of [0, -1, 1.5, "1", null]) {
    const result = prepareConfig(
      configWith({ modules: [minimalModule({ id })] }),
      "import",
    );
    assert.equal(result.value, null);
    assert.ok(hasCode(result.errors, "modules[0].id", "invalid-id"));
    assert.ok(hasCode(result.errors, "modules[0]".replace("modules[0]", "modules[0].id"), "invalid-id"));
  }

  const duplicate = prepareConfig(
    configWith({ modules: [minimalModule({ id: 1 }), minimalModule({ id: 1 })] }),
    "import",
  );
  assert.equal(duplicate.value, null);
  assert.ok(hasCode(duplicate.errors, "modules[1].id", "duplicate-module-id"));

  const unknown = prepareConfig(
    configWith({ modules: [{ ...minimalModule(), extra: 1 }] }),
    "import",
  );
  assert.deepEqual(unknown.errors, []);
  assert.ok(hasCode(unknown.warnings, "modules[0].extra", "unknown-field"));
  assert.equal(Object.hasOwn(unknown.value.modules[0], "extra"), false);
});

test("链接重复 ID 保留首个并分配未占用编号，链接 ID 作用域为所属模块", () => {
  const raw = {
    schemaVersion: 2,
    searchEngines: [],
    modules: [
      minimalModule({
        id: 1,
        links: [
          minimalLink({ id: 1, title: "A", url: "https://a.example/" }),
          minimalLink({ id: 1, title: "B", url: "https://b.example/" }),
          minimalLink({ id: 3, title: "C", url: "https://c.example/" }),
        ],
      }),
      minimalModule({
        id: 2,
        links: [minimalLink({ id: 1, title: "D", url: "https://d.example/" })],
      }),
    ],
  };
  const snapshot = structuredClone(raw);
  const result = prepareConfig(raw, "import");
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.value.modules[0].links.map((link) => link.id),
    [1, 4, 3],
  );
  assert.equal(result.value.modules[0].links[0].id, 1);
  assert.equal(result.value.modules[0].links[1].title, "B");
  assert.equal(result.value.modules[0].links[2].id, 3);
  assert.equal(result.value.modules[1].links[0].id, 1, "跨模块相同链接 ID 合法");
  assert.ok(hasCode(result.warnings, "modules[0].links[1].id", "duplicate-link-id"));
  assert.equal(
    result.warnings.filter((item) => item.code === "duplicate-link-id").length,
    1,
  );
  assert.deepEqual(raw, snapshot, "修复不得修改入参");
});

test("重复链接 ID 在最大安全整数时回收最小可用编号，不返回超出安全整数的 ID", () => {
  const raw = configWith({
    modules: [
      minimalModule({
        links: [
          minimalLink({
            id: Number.MAX_SAFE_INTEGER,
            title: "A",
            url: "https://a.example/",
          }),
          minimalLink({
            id: Number.MAX_SAFE_INTEGER,
            title: "B",
            url: "https://b.example/",
          }),
        ],
      }),
    ],
  });
  const result = prepareConfig(raw, "import");
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.value.modules[0].links.map((link) => link.id),
    [Number.MAX_SAFE_INTEGER, 1],
  );
  assert.ok(
    result.value.modules[0].links.every(
      (link) => Number.isSafeInteger(link.id) && link.id > 0,
    ),
  );
  assert.ok(hasCode(result.warnings, "modules[0].links[1].id", "duplicate-link-id"));
});

test("重复地址按标准 URL 比较并报告，不删除收藏", () => {
  const links = [
    minimalLink({ id: 1, title: "A", url: "https://example.com/" }),
    minimalLink({ id: 2, title: "B", url: "https://EXAMPLE.com:443" }),
    minimalLink({ id: 3, title: "C", url: "https://example.com/docs" }),
    minimalLink({ id: 4, title: "D", url: "https://example.com/docs/" }),
    minimalLink({ id: 5, title: "E", url: "https://example.com/docs#a" }),
    minimalLink({ id: 6, title: "F", url: "https://example.com/docs#b" }),
    minimalLink({ id: 7, title: "G", url: "https://example.com/?q=a" }),
    minimalLink({ id: 8, title: "H", url: "https://example.com/?q=b" }),
  ];
  const raw = configWith({
    modules: [
      minimalModule({ id: 1, links }),
      minimalModule({
        id: 2,
        links: [minimalLink({ id: 1, title: "I", url: "https://example.com/" })],
      }),
    ],
  });
  const result = prepareConfig(raw, "import");
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.modules[0].links.length, 8);
  assert.equal(result.value.modules[1].links.length, 1);
  assert.equal(result.value.modules[0].links[1].url, "https://EXAMPLE.com:443");
  assert.deepEqual(
    result.warnings.map((item) => item.path),
    ["modules[0].links[1].url", "modules[1].links[0].url"],
  );
  assert.ok(
    result.warnings.every((item) => item.code === "duplicate-link-url"),
  );
});

test("搜索引擎选中状态按 §3.4 修复并区分显式失效选择", () => {
  const engines = getDefaultSearchEngines();

  const valid = prepareConfig(
    baseConfig({ selectedSearchEngineId: 2, modules: [] }),
    "import",
  );
  assert.equal(valid.value.selectedSearchEngineId, 2);
  assert.equal(
    valid.warnings.some((item) => item.code === "engine-selection-repaired"),
    false,
  );

  for (const selected of [99, "1", 0, 1.5]) {
    const result = prepareConfig(
      baseConfig({ selectedSearchEngineId: selected, modules: [] }),
      "import",
    );
    assert.deepEqual(result.errors, []);
    assert.equal(result.value.selectedSearchEngineId, engines[0].id);
    assert.ok(
      hasCode(result.warnings, "selectedSearchEngineId", "engine-selection-repaired"),
      `应修复选择: ${String(selected)}`,
    );
  }

  for (const selected of [null, undefined]) {
    const raw = baseConfig({ modules: [] });
    if (selected === undefined) delete raw.selectedSearchEngineId;
    else raw.selectedSearchEngineId = selected;
    const result = prepareConfig(raw, "import");
    assert.deepEqual(result.errors, []);
    assert.equal(result.value.selectedSearchEngineId, engines[0].id);
    assert.equal(
      result.warnings.some((item) => item.code === "engine-selection-repaired"),
      false,
    );
  }

  const emptyWithSelected = prepareConfig(
    baseConfig({ searchEngines: [], selectedSearchEngineId: 1, modules: [] }),
    "import",
  );
  assert.equal(emptyWithSelected.value.selectedSearchEngineId, null);
  assert.ok(
    hasCode(emptyWithSelected.warnings, "selectedSearchEngineId", "engine-selection-repaired"),
  );

  for (const selected of [undefined, null]) {
    const raw = baseConfig({ searchEngines: [], modules: [] });
    if (selected === undefined) delete raw.selectedSearchEngineId;
    else raw.selectedSearchEngineId = selected;
    const result = prepareConfig(raw, "import");
    assert.deepEqual(result.errors, []);
    assert.equal(result.value.selectedSearchEngineId, null);
    assert.equal(
      result.warnings.some((item) => item.code === "engine-selection-repaired"),
      false,
    );
  }
});

test("未知字段、展示/导出元数据与 isFallback 处理", () => {
  const engines = getDefaultSearchEngines();
  engines[0].engineExtra = true;
  const modules = getDefaultModules();
  modules[0].moduleExtra = true;
  modules[0].links[0].linkExtra = true;
  const raw = {
    ...baseConfig({ searchEngines: engines, modules }),
    name: "开发",
    version: "2.2.0",
    exportDate: "2026-12-29T08:00:00.000Z",
    foo: 1,
    isFallback: true,
  };
  const result = prepareConfig(raw, "import");
  assert.deepEqual(result.errors, []);
  assert.deepEqual(
    result.warnings.map((item) => [item.path, item.code]).sort(),
    [
      ["foo", "unknown-field"],
      ["isFallback", "ignored-internal-field"],
      ["modules[0].links[0].linkExtra", "unknown-field"],
      ["modules[0].moduleExtra", "unknown-field"],
      ["searchEngines[0].engineExtra", "unknown-field"],
    ],
  );
  assert.equal(
    result.warnings.some((item) =>
      ["name", "version", "exportDate"].includes(item.path),
    ),
    false,
  );
  const value = result.value;
  for (const key of ["name", "version", "exportDate", "foo", "isFallback"]) {
    assert.equal(Object.hasOwn(value, key), false, key);
  }
  assert.equal(Object.hasOwn(value.searchEngines[0], "engineExtra"), false);
  assert.equal(Object.hasOwn(value.modules[0], "moduleExtra"), false);
  assert.equal(Object.hasOwn(value.modules[0].links[0], "linkExtra"), false);
  assert.deepEqual(Object.keys(value).sort(), userConfigKeys);
  assert.deepEqual(Object.keys(userConfig(value)).sort(), userConfigKeys);
});

test("收集多处错误并保留原始数组下标路径", () => {
  const raw = {
    schemaVersion: 2,
    theme: "neon",
    searchEngines: [
      minimalEngine({ id: 1, searchUrl: "not-a-url" }),
      null,
    ],
    modules: [
      minimalModule({ id: 1 }),
      null,
      minimalModule({
        id: 3,
        links: [
          minimalLink({ id: 1 }),
          minimalLink({ id: 2, url: "https://b.example/" }),
          minimalLink({ id: 3, url: "https://c.example/" }),
          minimalLink({ id: 4, url: "https://d.example/" }),
          minimalLink({ id: 5, url: "missing-protocol.example" }),
        ],
      }),
    ],
  };
  const result = prepareConfig(raw, "import");
  assert.equal(result.value, null);
  const paths = result.errors.map((item) => item.path);
  assert.ok(paths.includes("theme"));
  assert.ok(paths.includes("searchEngines[0].searchUrl"));
  assert.ok(paths.includes("searchEngines[1]"));
  assert.ok(paths.includes("modules[1]"));
  assert.ok(paths.includes("modules[2].links[4].url"));
  for (const item of [...result.errors, ...result.warnings]) {
    assert.deepEqual(Object.keys(item).sort(), ["code", "message", "path"]);
    assert.equal(typeof item.path, "string");
    assert.equal(typeof item.code, "string");
    assert.equal(typeof item.message, "string");
    assert.ok(item.code.length > 0 && item.message.length > 0);
  }
});

test("prepareConfig 不修改入参且可往返导出", () => {
  const raw = deepFreeze(
    configWith({
      modules: [
        minimalModule({
          links: [
            minimalLink({ id: 1, title: "A", url: "https://a.example/" }),
            minimalLink({ id: 1, title: "B", url: "https://b.example/" }),
          ],
        }),
      ],
    }),
  );
  const snapshot = structuredClone(raw);
  const result = prepareConfig(raw, "import");
  assert.deepEqual(result.errors, []);
  assert.deepEqual(raw, snapshot);
  assert.ok(hasCode(result.warnings, "modules[0].links[1].id", "duplicate-link-id"));
  assert.deepEqual(
    result.value.modules[0].links.map((link) => link.id),
    [1, 2],
  );

  const base = baseConfig();
  const first = prepareConfig(base, "import");
  assert.deepEqual(first.errors, []);
  assert.deepEqual(first.warnings, []);
  assert.deepEqual(first.value, base);
  assert.deepEqual(userConfig(first.value), base);

  const exported = {
    ...userConfig(first.value),
    version: "2.2.0",
    exportDate: "2026-12-29T08:00:00.000Z",
    name: "开发",
  };
  const imported = prepareConfig(exported, "import");
  assert.deepEqual(imported.errors, []);
  assert.deepEqual(imported.warnings, []);
  assert.deepEqual(imported.value, base);

  const edited = prepareConfig(first.value, "edit");
  assert.deepEqual(edited.errors, []);
  assert.deepEqual(edited.warnings, []);
  assert.deepEqual(edited.value, base);
});

test("五份预设按 preset/local/default 载入后链接不丢失且旧 image 空值保留", () => {
  const keys = ["default", "life", "default_old", "minimal_old", "full_old"];
  const countLinks = (config) =>
    config.modules.reduce((sum, module) => sum + module.links.length, 0);
  let checkedOldImageLinks = 0;

  for (const key of keys) {
    const raw = readPreset(key);

    const preset = prepareConfig(raw, "preset");
    assert.deepEqual(preset.errors, [], `${key} preset errors`);
    assert.deepEqual(preset.warnings, [], `${key} preset warnings`);
    assert.equal(preset.value.schemaVersion, 2, key);
    assert.equal(preset.value.modules.length, raw.modules.length, key);
    assert.equal(countLinks(preset.value), countLinks(raw), key);
    assert.equal(preset.value.selectedSearchEngineId, 1, key);
    assert.equal(Object.hasOwn(preset.value, "theme"), false, key);
    assert.equal(Object.hasOwn(preset.value, "compactMode"), false, key);
    assert.equal(preset.value.bgColor, raw.bgColor, key);
    assert.equal(preset.value.bgFollowTheme, key === "default" || key === "life", key);
    assert.equal(preset.value.bgImageUrl, raw.bgImageUrl, key);
    assert.equal(preset.value.bgImageData, "", key);
    assert.equal(preset.value.bgOpacity, raw.bgOpacity, key);
    assert.equal(preset.value.bgBlur, 0, key);
    assert.equal(preset.value.bgOverlayColor, "#000000", key);
    assert.equal(preset.value.bgOverlayOpacity, 0, key);

    raw.modules.forEach((rawModule, moduleIndex) => {
      const module = preset.value.modules[moduleIndex];
      assert.equal(module.id, rawModule.id, key);
      assert.equal(module.title, rawModule.title, key);
      assert.equal(module.collapsed, false, key);
      rawModule.links.forEach((rawLink, linkIndex) => {
        const link = module.links[linkIndex];
        assert.equal(link.id, rawLink.id, key);
        assert.equal(link.title, rawLink.title, key);
        assert.equal(link.url, rawLink.url, key);
        assert.deepEqual(link.aliases, [], key);
        assert.equal(link.iconType, rawLink.iconType, key);
        assert.equal(link.icon, rawLink.icon, key);
        if (rawLink.iconType === "image" && rawLink.icon === "") {
          checkedOldImageLinks += 1;
          assert.equal(link.icon, "", "旧 image 空值应保留");
        }
      });
    });

    const local = prepareConfig(raw, "local");
    assert.deepEqual(local.errors, [], `${key} local errors`);
    assert.deepEqual(local.warnings, [], `${key} local warnings`);
    assert.equal(local.value.theme, "light", `${key} 旧本地应默认浅色`);
    assert.equal(local.value.compactMode, false, key);
    assert.equal(local.value.modules.length, raw.modules.length, key);
    assert.equal(countLinks(local.value), countLinks(raw), key);
    assert.equal(local.value.selectedSearchEngineId, 1, key);

    const fallback = prepareConfig(raw, "default");
    assert.deepEqual(fallback.errors, [], `${key} default errors`);
    assert.equal(fallback.value.theme, "system", `${key} 首次默认跟随系统`);
    assert.equal(fallback.value.compactMode, false, key);
  }

  assert.equal(checkedOldImageLinks, 6, "两份旧预设各有 3 条空 image 链接");

  // 新格式预设在往返后保持等价。
  const dev = prepareConfig(readPreset("default"), "preset").value;
  const again = prepareConfig(dev, "preset");
  assert.deepEqual(again.errors, []);
  assert.deepEqual(again.warnings, []);
  assert.deepEqual(again.value, dev);
});

test("默认模块与预设中的 FA 图标均在提供的白名单目录中", () => {
  assert.ok(Array.isArray(iconNames));
  assert.ok(iconNames.length > 0);
  assert.ok(iconNames.every((name) => typeof name === "string" && name.length > 0));
  assert.ok(ICON_SET.has("fa-github"));
  assert.ok(ICON_SET.has("fa-search"));

  for (const module of getDefaultModules()) {
    for (const link of module.links) {
      assert.ok(ICON_SET.has(link.icon), `默认链接图标缺失: ${link.icon}`);
    }
  }
  for (const engine of getDefaultSearchEngines()) {
    assert.ok(ICON_SET.has(engine.icon), `默认引擎图标缺失: ${engine.icon}`);
  }
});
