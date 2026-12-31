// 配置纯函数：默认值、旧版迁移、深层校验、搜索引擎选择与导出字段。
// 本模块不访问 DOM、存储或网络，可在浏览器与 Node 测试中直接导入。
import { iconNames } from "./icon-names.mjs";
import { getDefaultModules, getDefaultSearchEngines } from "./defaults.mjs";

import { isWebUrl, normalizeAliases, isImageDataUrl, idAllocator } from "./fields.mjs";
export { isWebUrl, normalizeAliases, detectImageMime, getImageDataUrlMime, isImageDataUrl, nextId } from "./fields.mjs";

export { getDefaultModules, getDefaultSearchEngines } from "./defaults.mjs";

const SCHEMA_VERSION = 2;
const SOURCES = new Set(["local", "import", "preset", "default", "edit"]);
const ICON_NAME_SET = new Set(iconNames);

const ROOT_FIELDS = new Set([
  "schemaVersion",
  "version",
  "exportDate",
  "name",
  "searchEngines",
  "selectedSearchEngineId",
  "modules",
  "theme",
  "compactMode",
  "bgFollowTheme",
  "bgColor",
  "bgImageUrl",
  "bgImageData",
  "bgOpacity",
  "bgBlur",
  "bgOverlayColor",
  "bgOverlayOpacity",
]);
const MODULE_FIELDS = new Set(["id", "title", "collapsed", "links"]);
const LINK_FIELDS = new Set(["id", "title", "url", "aliases", "iconType", "icon"]);
const ENGINE_FIELDS = new Set([
  "id",
  "name",
  "searchUrl",
  "homeUrl",
  "queryParam",
  "icon",
  "iconType",
]);

const THEMES = new Set(["light", "dark", "system"]);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const hasOwn = (object, key) =>
  Object.prototype.hasOwnProperty.call(object, key);

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * §3.4 搜索引擎选中规则：当前 ID 有效就保持，否则选第一个；列表为空返回 null。
 */
export function resolveEngineId(engines, selectedId) {
  if (!Array.isArray(engines) || engines.length === 0) return null;
  if (
    Number.isSafeInteger(selectedId) &&
    selectedId > 0 &&
    engines.some((engine) => engine && engine.id === selectedId)
  ) {
    return selectedId;
  }
  const first = engines.find(
    (engine) =>
      engine && Number.isSafeInteger(engine.id) && engine.id > 0,
  );
  return first ? first.id : null;
}

/**
 * 纯配置字段投影：固定 schemaVersion: 2，不包含 version/exportDate、预设展示名
 * 或任何运行期内部状态。
 */
export function userConfig(state = {}) {
  const source = state && typeof state === "object" ? state : {};
  return {
    schemaVersion: SCHEMA_VERSION,
    searchEngines: source.searchEngines,
    selectedSearchEngineId: source.selectedSearchEngineId,
    modules: source.modules,
    theme: source.theme,
    compactMode: source.compactMode,
    bgFollowTheme: source.bgFollowTheme ?? false,
    bgColor: source.bgColor,
    bgImageUrl: source.bgImageUrl,
    bgImageData: source.bgImageData,
    bgOpacity: source.bgOpacity,
    bgBlur: source.bgBlur,
    bgOverlayColor: source.bgOverlayColor,
    bgOverlayOpacity: source.bgOverlayOpacity,
  };
}

// ---------------------------------------------------------------------------
// 校验辅助函数
// ---------------------------------------------------------------------------

function warnUnknownFields(object, knownFields, base, warn) {
  for (const key of Object.keys(object)) {
    if (knownFields.has(key)) continue;
    warn(`${base}.${key}`, "unknown-field", `未知字段 ${key} 已忽略`);
  }
}

function warnUnknownRootFields(raw, warn) {
  for (const key of Object.keys(raw)) {
    if (ROOT_FIELDS.has(key)) continue;
    if (key === "isFallback") {
      warn(
        key,
        "ignored-internal-field",
        "内部字段 isFallback 不会从配置中接受，也不会写入导出",
      );
    } else {
      warn(key, "unknown-field", `未知字段 ${key} 已忽略`);
    }
  }
}

function readNonEmptyText(value, path, code, message, fail) {
  if (typeof value !== "string" || value.trim() === "") {
    fail(path, code, message);
    return "";
  }
  return value;
}

function readModuleTitle(module, base, index, legacy, fail, warn) {
  if (typeof module.title !== "string") {
    fail(`${base}.title`, "invalid-module-title", "模块标题必须为字符串且不能为空");
    return "";
  }
  if (module.title.trim() !== "") return module.title;
  if (legacy) {
    const title = `未命名模块 ${index + 1}`;
    warn(
      `${base}.title`,
      "unnamed-module",
      `旧版配置中的空模块标题已迁移为“${title}”`,
    );
    return title;
  }
  fail(`${base}.title`, "invalid-module-title", "模块标题不能为空");
  return "";
}

function readColor(raw, key, fallback, fail) {
  if (!hasOwn(raw, key) || raw[key] === undefined) return fallback;
  const value = raw[key];
  if (typeof value === "string" && HEX_COLOR_RE.test(value)) return value;
  fail(key, "invalid-color", `${key} 必须为 #RRGGBB 格式的六位十六进制颜色`);
  return fallback;
}

function readBoundedNumber(raw, key, fallback, fail, options) {
  if (!hasOwn(raw, key) || raw[key] === undefined) return fallback;
  const value = raw[key];
  const isNumber = typeof value === "number" && Number.isFinite(value);
  if (
    !isNumber ||
    value < options.min ||
    value > options.max ||
    (options.integer && !Number.isInteger(value))
  ) {
    fail(key, options.code, options.message);
    return fallback;
  }
  return value;
}

/** 格式版本：无格式号或 1 走旧版迁移；2 为现行格式；更高或非法版本拒绝。 */
function readSchemaVersion(raw, fail) {
  const rawVersion = raw.schemaVersion;
  if (rawVersion === undefined || rawVersion === 1) {
    return { ok: true, legacy: true };
  }
  if (rawVersion === 2) return { ok: true, legacy: false };
  if (
    typeof rawVersion === "number" &&
    Number.isInteger(rawVersion) &&
    rawVersion > 2
  ) {
    fail(
      "schemaVersion",
      "unsupported-schema-version",
      `配置格式版本 ${rawVersion} 高于当前支持的版本 ${SCHEMA_VERSION}，已拒绝并保留原文`,
    );
  } else {
    fail(
      "schemaVersion",
      "invalid-schema-version",
      "schemaVersion 必须为 1 或 2 的整数",
    );
  }
  return { ok: false, legacy: false };
}

/**
 * 集合字段：手动导入与预设必须同时提供两个数组；旧本地配置仅缺一个时
 * 用内置默认值补齐并提示，两个都缺进入恢复状态。
 * 返回 null 表示本地配置两个集合都缺失，调用方应立即进入恢复状态。
 */
function readCollections(raw, origin, legacy, fail, warn) {
  const keys = ["searchEngines", "modules"];
  const missing = keys.filter(
    (key) => raw[key] === undefined || raw[key] === null,
  );
  if (origin === "local" && missing.length === 2) {
    fail(
      "",
      "missing-collections",
      "本地配置缺少 searchEngines 与 modules 两个数组，无法安全应用，已进入恢复流程",
    );
    return null;
  }

  const inputs = { searchEngines: undefined, modules: undefined };
  for (const key of keys) {
    const value = raw[key];
    if (value === undefined || value === null) {
      if (origin === "local" && legacy) {
        inputs[key] =
          key === "searchEngines"
            ? getDefaultSearchEngines()
            : getDefaultModules();
        warn(
          key,
          "missing-collection",
          `旧本地配置缺少 ${key}，已使用内置默认值补齐`,
        );
      } else {
        fail(key, "missing-collection", `配置缺少 ${key} 数组`);
      }
    } else if (!Array.isArray(value)) {
      fail(key, "invalid-collection", `${key} 必须是数组`);
    } else {
      inputs[key] = value;
    }
  }
  return inputs;
}

function validateAppearance(raw, origin, legacy, fail) {
  let theme;
  if (hasOwn(raw, "theme") && raw.theme !== undefined) {
    if (THEMES.has(raw.theme)) {
      theme = raw.theme;
    } else {
      fail("theme", "invalid-theme", "theme 必须为 light、dark 或 system");
    }
  } else if (origin === "preset") {
    // 预设缺主题时省略该键，由应用层沿用当前偏好。
    theme = undefined;
  } else if (origin === "default") {
    theme = "system";
  } else if ((origin === "local" || origin === "import") && legacy) {
    // 旧用户升级时默认浅色，避免升级当天改变页面配色。
    theme = "light";
  } else {
    theme = "system";
  }

  let compactMode;
  if (hasOwn(raw, "compactMode") && raw.compactMode !== undefined) {
    if (typeof raw.compactMode === "boolean") {
      compactMode = raw.compactMode;
    } else {
      fail("compactMode", "invalid-compact-mode", "compactMode 必须为布尔值");
    }
  } else if (origin === "preset") {
    // 预设缺紧凑度时省略该键，由应用层沿用当前偏好。
    compactMode = undefined;
  } else {
    compactMode = false;
  }

  if (hasOwn(raw, "bgFollowTheme") && typeof raw.bgFollowTheme !== "boolean") {
    fail("bgFollowTheme", "invalid-bg-follow-theme", "bgFollowTheme 必须为布尔值");
  }
  return {
    theme,
    compactMode,
    bgFollowTheme: raw.bgFollowTheme ?? false,
    // 缺纯色与原透明度沿用 v2.1.1 默认值；其余新字段按设计默认值补齐。
    bgColor: readColor(raw, "bgColor", "#46a3ff", fail),
    bgOpacity: readBoundedNumber(raw, "bgOpacity", 0.5, fail, {
      min: 0,
      max: 1,
      code: "invalid-bg-opacity",
      message: "bgOpacity 必须为 0 到 1 之间的有限数值",
    }),
    bgBlur: readBoundedNumber(raw, "bgBlur", 0, fail, {
      min: 0,
      max: 24,
      integer: true,
      code: "invalid-bg-blur",
      message: "bgBlur 必须为 0 到 24 之间的整数像素值",
    }),
    bgOverlayColor: readColor(raw, "bgOverlayColor", "#000000", fail),
    bgOverlayOpacity: readBoundedNumber(raw, "bgOverlayOpacity", 0, fail, {
      min: 0,
      max: 1,
      code: "invalid-bg-overlay-opacity",
      message: "bgOverlayOpacity 必须为 0 到 1 之间的有限数值",
    }),
  };
}

/** 背景来源：远程 URL 与本地 Base64 图片数据分别校验，空字符串表示无来源。 */
function validateBackgroundSources(raw, legacy, fail, warn) {
  let bgImageUrl = "";
  let bgImageUrlValid = true;
  if (hasOwn(raw, "bgImageUrl") && raw.bgImageUrl !== undefined) {
    if (raw.bgImageUrl === "") {
      bgImageUrl = "";
    } else if (
      typeof raw.bgImageUrl !== "string" ||
      !isWebUrl(raw.bgImageUrl)
    ) {
      fail(
        "bgImageUrl",
        "invalid-bg-image-url",
        "bgImageUrl 必须为空字符串或以 https:// 或 http:// 开头的有效图片地址",
      );
      bgImageUrlValid = false;
    } else {
      bgImageUrl = raw.bgImageUrl;
    }
  }

  let bgImageData = "";
  let bgImageDataValid = true;
  if (hasOwn(raw, "bgImageData") && raw.bgImageData !== undefined) {
    if (raw.bgImageData === "") {
      bgImageData = "";
    } else if (
      typeof raw.bgImageData !== "string" ||
      !isImageDataUrl(raw.bgImageData)
    ) {
      fail(
        "bgImageData",
        "invalid-bg-image-data",
        "bgImageData 必须为空字符串或 PNG、JPEG、WebP 的 Base64 图片数据地址",
      );
      bgImageDataValid = false;
    } else {
      bgImageData = raw.bgImageData;
    }
  }

  if (bgImageUrl && bgImageData && bgImageUrlValid && bgImageDataValid) {
    if (legacy) {
      // 旧版渲染优先本地图片：保留 bgImageData，清空 bgImageUrl 并提示。
      warn(
        "bgImageUrl",
        "legacy-image-source-conflict",
        "旧版配置同时包含远程背景与本地图片，已保留本地图片并清空远程背景地址",
      );
      bgImageUrl = "";
    } else {
      fail(
        "bgImageUrl",
        "conflicting-image-sources",
        "bgImageUrl 与 bgImageData 不能同时非空，请先移除其中一个背景来源",
      );
    }
  }

  return { bgImageUrl, bgImageData };
}

function validateEngines(input, fail, warn) {
  const engines = [];
  if (!Array.isArray(input)) return engines;
  const seenIds = new Set();

  input.forEach((engine, index) => {
    const base = `searchEngines[${index}]`;
    if (!isPlainObject(engine)) {
      fail(base, "invalid-engine", "搜索引擎记录必须为对象");
      return;
    }

    warnUnknownFields(engine, ENGINE_FIELDS, base, warn);

    const id = engine.id;
    if (!Number.isSafeInteger(id) || id <= 0) {
      fail(`${base}.id`, "invalid-id", "搜索引擎 ID 必须为正的安全整数");
    } else if (seenIds.has(id)) {
      fail(
        `${base}.id`,
        "duplicate-engine-id",
        `搜索引擎 ID ${id} 与前面的引擎重复，无法建立唯一关联`,
      );
    } else {
      seenIds.add(id);
    }

    const name = readNonEmptyText(
      engine.name,
      `${base}.name`,
      "invalid-engine-name",
      "搜索引擎名称不能为空",
      fail,
    );

    let searchUrl = "";
    if (typeof engine.searchUrl === "string" && isWebUrl(engine.searchUrl)) {
      searchUrl = engine.searchUrl;
    } else {
      fail(
        `${base}.searchUrl`,
        "invalid-search-url",
        "searchUrl 必须为以 https:// 或 http:// 开头的有效地址",
      );
    }

    let homeUrl = "";
    if (hasOwn(engine, "homeUrl") && engine.homeUrl !== undefined) {
      if (engine.homeUrl === "") {
        homeUrl = "";
      } else if (
        typeof engine.homeUrl !== "string" ||
        !isWebUrl(engine.homeUrl)
      ) {
        fail(
          `${base}.homeUrl`,
          "invalid-home-url",
          "homeUrl 必须为空字符串或以 https:// 或 http:// 开头的有效地址",
        );
      } else {
        homeUrl = engine.homeUrl;
      }
    }

    let queryParam = "";
    if (typeof engine.queryParam !== "string") {
      fail(
        `${base}.queryParam`,
        "invalid-query-param",
        "queryParam 不能为空，且不能包含 ?、&、= 或 #",
      );
    } else {
      queryParam = engine.queryParam.trim();
      if (!queryParam || /[?&=#]/.test(queryParam)) {
        fail(
          `${base}.queryParam`,
          "invalid-query-param",
          "queryParam 不能为空，且不能包含 ?、&、= 或 #",
        );
      }
    }

    if (
      hasOwn(engine, "iconType") &&
      engine.iconType !== undefined &&
      engine.iconType !== "fa"
    ) {
      fail(
        `${base}.iconType`,
        "invalid-icon-type",
        "搜索引擎图标仅支持 fa 类型",
      );
    }

    let icon = "fa-search";
    if (typeof engine.icon === "string" && ICON_NAME_SET.has(engine.icon)) {
      icon = engine.icon;
    } else {
      warn(
        `${base}.icon`,
        "icon-fallback",
        "搜索引擎图标为空或不在 Font Awesome 4.7.0 目录中，已改用 fa-search",
      );
    }

    engines.push({ id, name, searchUrl, homeUrl, queryParam, icon });
  });

  return engines;
}

function validateLinkIconType(link, linkBase, fail) {
  if (!hasOwn(link, "iconType") || link.iconType === undefined) {
    // 缺类型按 fa 处理。
    return "fa";
  }
  if (link.iconType === "fa" || link.iconType === "image") {
    return link.iconType;
  }
  fail(
    `${linkBase}.iconType`,
    "invalid-icon-type",
    "iconType 必须为 fa 或 image",
  );
  return "fa";
}

function validateLinkAliases(link, linkBase, fail) {
  if (!hasOwn(link, "aliases") || link.aliases === undefined) return [];
  if (!Array.isArray(link.aliases)) {
    fail(
      `${linkBase}.aliases`,
      "invalid-aliases",
      "aliases 必须为字符串数组",
    );
    return [];
  }
  let valid = true;
  link.aliases.forEach((alias, aliasIndex) => {
    if (typeof alias !== "string") {
      valid = false;
      fail(
        `${linkBase}.aliases[${aliasIndex}]`,
        "invalid-alias",
        "搜索别名必须为字符串",
      );
    }
  });
  return valid ? normalizeAliases(link.aliases) : [];
}

function validateLinkUrl(link, linkBase, seenUrls, fail, warn) {
  if (typeof link.url !== "string" || !isWebUrl(link.url)) {
    fail(
      `${linkBase}.url`,
      "invalid-url",
      "链接地址缺少协议或无效，请填写以 https:// 或 http:// 开头的完整地址",
    );
    return "";
  }

  let href = null;
  try {
    href = new URL(link.url).href;
  } catch {
    href = null;
  }
  if (href) {
    if (seenUrls.has(href)) {
      warn(
        `${linkBase}.url`,
        "duplicate-link-url",
        `地址与 ${seenUrls.get(href)} 重复，已保留该收藏`,
      );
    } else {
      seenUrls.set(href, `${linkBase}.url`);
    }
  }
  return link.url;
}

function validateLinkIcon(link, linkBase, iconType, fail, warn) {
  if (iconType === "image") {
    if (
      !hasOwn(link, "icon") ||
      link.icon === undefined ||
      link.icon === ""
    ) {
      // 旧 image 空值保留，渲染层使用通用图标。
      return "";
    }
    if (typeof link.icon !== "string" || !isWebUrl(link.icon)) {
      fail(
        `${linkBase}.icon`,
        "invalid-image-url",
        "图片图标的 icon 必须为空字符串或以 https:// 或 http:// 开头的有效地址",
      );
      return "";
    }
    return link.icon;
  }

  if (typeof link.icon === "string" && ICON_NAME_SET.has(link.icon)) {
    return link.icon;
  }
  warn(
    `${linkBase}.icon`,
    "icon-fallback",
    "链接图标为空或不在 Font Awesome 4.7.0 目录中，已改用 fa-link",
  );
  return "fa-link";
}

function validateLinks(input, base, seenUrls, fail, warn) {
  if (!Array.isArray(input)) {
    fail(`${base}.links`, "invalid-links", "模块的 links 必须为数组");
    return [];
  }

  const links = [];
  const seenIds = new Set();
  const allocateId = idAllocator(input);

  input.forEach((link, linkIndex) => {
    const linkBase = `${base}.links[${linkIndex}]`;
    if (!isPlainObject(link)) {
      fail(linkBase, "invalid-link", "链接记录必须为对象");
      return;
    }

    warnUnknownFields(link, LINK_FIELDS, linkBase, warn);

    let id = link.id;
    if (!Number.isSafeInteger(id) || id <= 0) {
      fail(`${linkBase}.id`, "invalid-id", "链接 ID 必须为正的安全整数");
    } else if (seenIds.has(id)) {
      // 保持 v2.1.1 行为：保留首个，后续分配未占用编号。
      const assigned = allocateId();
      warn(
        `${linkBase}.id`,
        "duplicate-link-id",
        `链接 ID ${id} 在所属模块内重复，已保留首个并重新分配为 ${assigned}`,
      );
      id = assigned;
    }
    if (Number.isSafeInteger(id) && id > 0) seenIds.add(id);

    const title = readNonEmptyText(
      link.title,
      `${linkBase}.title`,
      "invalid-link-title",
      "链接标题必须为非空字符串",
      fail,
    );
    const url = validateLinkUrl(link, linkBase, seenUrls, fail, warn);
    const aliases = validateLinkAliases(link, linkBase, fail);
    const iconType = validateLinkIconType(link, linkBase, fail);
    const icon = validateLinkIcon(link, linkBase, iconType, fail, warn);

    links.push({ id, title, url, aliases, iconType, icon });
  });

  return links;
}

function validateModules(input, legacy, fail, warn) {
  const modules = [];
  if (!Array.isArray(input)) return modules;
  const seenIds = new Set();
  const seenUrls = new Map();

  input.forEach((module, index) => {
    const base = `modules[${index}]`;
    if (!isPlainObject(module)) {
      fail(base, "invalid-module", "模块记录必须为对象");
      return;
    }

    warnUnknownFields(module, MODULE_FIELDS, base, warn);

    const id = module.id;
    if (!Number.isSafeInteger(id) || id <= 0) {
      fail(`${base}.id`, "invalid-id", "模块 ID 必须为正的安全整数");
    } else if (seenIds.has(id)) {
      fail(
        `${base}.id`,
        "duplicate-module-id",
        `模块 ID ${id} 与前面的模块重复，无法建立唯一关联`,
      );
    } else {
      seenIds.add(id);
    }

    const title = readModuleTitle(module, base, index, legacy, fail, warn);

    let collapsed = false;
    if (hasOwn(module, "collapsed") && module.collapsed !== undefined) {
      if (typeof module.collapsed === "boolean") {
        collapsed = module.collapsed;
      } else {
        fail(`${base}.collapsed`, "invalid-collapsed", "collapsed 必须为布尔值");
      }
    }

    const links = validateLinks(module.links, base, seenUrls, fail, warn);
    modules.push({ id, title, collapsed, links });
  });

  return modules;
}

/** 失效的显式选择按 §3.4 修复并提示；未指定或 null 时静默修复。 */
function warnInvalidSelection(raw, engines, resolved, warn) {
  if (!hasOwn(raw, "selectedSearchEngineId")) return;
  const requested = raw.selectedSearchEngineId;
  if (requested === undefined || requested === null) return;
  const matched =
    Number.isSafeInteger(requested) &&
    requested > 0 &&
    engines.some((engine) => engine.id === requested);
  if (matched) return;

  warn(
    "selectedSearchEngineId",
    "engine-selection-repaired",
    engines.length > 0
      ? `所选搜索引擎不存在或无效，已改为第一个可用引擎 ${resolved}`
      : "当前没有可用引擎，已设为 null",
  );
}

/**
 * 校验并迁移一份配置。同步、纯函数：不修改入参，失败时不返回可提交的 value。
 *
 * @param {unknown} raw 原始配置对象
 * @param {"local"|"import"|"preset"|"default"|"edit"} [source] 配置来源
 * @returns {{ value: object|null, errors: Array<{path:string, code:string, message:string}>, warnings: Array<{path:string, code:string, message:string}> }}
 */
export function prepareConfig(raw, source = "import") {
  const errors = [];
  const warnings = [];
  const origin = SOURCES.has(source) ? source : "import";
  const fail = (path, code, message) => errors.push({ path, code, message });
  const warn = (path, code, message) => warnings.push({ path, code, message });

  if (!isPlainObject(raw)) {
    fail("", "invalid-root", "配置必须是一个普通对象");
    return { value: null, errors, warnings };
  }

  const version = readSchemaVersion(raw, fail);
  if (!version.ok) return { value: null, errors, warnings };
  const { legacy } = version;

  const collections = readCollections(raw, origin, legacy, fail, warn);
  if (!collections) return { value: null, errors, warnings };

  // 未知字段列为警告并丢弃；name/version/exportDate 是已知展示/导出元数据，忽略即可。
  warnUnknownRootFields(raw, warn);

  const appearance = validateAppearance(raw, origin, legacy, fail);
  const background = validateBackgroundSources(raw, legacy, fail, warn);
  const engines = validateEngines(collections.searchEngines, fail, warn);
  const modules = validateModules(collections.modules, legacy, fail, warn);

  // 搜索引擎选中规则：失效选择按 §3.4 修复并提示（未指定或 null 时静默修复）。
  const selectedSearchEngineId = resolveEngineId(
    engines,
    raw.selectedSearchEngineId,
  );
  warnInvalidSelection(raw, engines, selectedSearchEngineId, warn);

  if (errors.length > 0) {
    return { value: null, errors, warnings };
  }

  const value = {
    schemaVersion: SCHEMA_VERSION,
    searchEngines: engines,
    selectedSearchEngineId,
    modules,
  };
  // 预设缺主题/紧凑度时省略键，交由应用层沿用当前偏好。
  if (appearance.theme !== undefined) value.theme = appearance.theme;
  if (appearance.compactMode !== undefined) {
    value.compactMode = appearance.compactMode;
  }
  value.bgFollowTheme = appearance.bgFollowTheme;
  value.bgColor = appearance.bgColor;
  value.bgImageUrl = background.bgImageUrl;
  value.bgImageData = background.bgImageData;
  value.bgOpacity = appearance.bgOpacity;
  value.bgBlur = appearance.bgBlur;
  value.bgOverlayColor = appearance.bgOverlayColor;
  value.bgOverlayOpacity = appearance.bgOverlayOpacity;

  return { value, errors, warnings };
}
