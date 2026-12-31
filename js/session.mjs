import { getDefaultModules, getDefaultSearchEngines, prepareConfig, resolveEngineId, userConfig } from "./config.mjs";
import { backgroundFields, validateImageData } from "./appearance.mjs";
import { readConfig, writeConfig, downloadText } from "./storage.mjs";

export const VERSION = "2.2.0";

export function exportJSON(config) {
  return JSON.stringify({ ...userConfig(config), version: VERSION, exportDate: new Date().toISOString() }, null, 2);
}

export function sessionState() {
  return {
    ...prepareConfig({ modules: [], searchEngines: [] }, "default").value,
    revision: 0, startupToken: 0, requestId: 0, ready: false,
    storedRaw: null, originalRaw: null, protection: "", sessionOnly: false, unsaved: "",
    pending: null, problems: [], importedConfig: "", busy: false,
  };
}

function fallback(theme = "system") {
  return prepareConfig({ searchEngines: getDefaultSearchEngines(), modules: getDefaultModules(), theme }, "default").value;
}

function summary(data) {
  const count = data.modules.reduce((total, mod) => total + mod.links.length, 0);
  const theme = { light: "浅色", dark: "深色", system: "跟随系统" }[data.theme];
  const background = data.bgImageUrl || data.bgImageData ? "图片" : data.bgFollowTheme ? "黑白背景随主题" : data.bgColor;
  return `${data.modules.length} 个模块，${count} 条链接，${data.searchEngines.length} 个引擎\n${theme} · ${data.compactMode ? "紧凑" : "普通"} · ${background}`;
}

// 旧版只保存展开后的配置，没有预设标识。按原始配色和代表模块识别，
// 仅升级默认背景。保留链接、排序、用户指定的主题和自定义图片。
function upgradePresetBackground(raw, value) {
  if (Object.hasOwn(raw, "bgFollowTheme") || value.bgImageUrl || value.bgImageData ||
      value.bgBlur || value.bgOverlayOpacity) return;
  const color = value.bgColor.toUpperCase();
  const titles = new Set(value.modules.map(m => m.title));
  const development = color === "#E8EEF7" && value.bgOpacity === 0.6 &&
    titles.has("高频工作台") && titles.has("代码托管与 CI/CD");
  const life = color === "#1A103C" && value.bgOpacity === 0.85 &&
    titles.has("番剧与正版观看") && titles.has("动画数据库与资讯");
  if (development || life) {
    Object.assign(value, { bgFollowTheme: true, bgColor: "#FFFFFF", bgOpacity: 1 });
  }
}

function problemsText(items) {
  return items.slice(0, 20).map(item => `${item.path} ${item.message}`).join("\n");
}

function parseLocal(raw) {
  try {
    const data = JSON.parse(raw);
    const result = prepareConfig(data, "local");
    if (result.errors.length) return { error: problemsText(result.errors) };
    upgradePresetBackground(data, result.value);
    const temporary = data.isFallback === true && JSON.stringify(result.value) ===
      JSON.stringify(fallback(data.schemaVersion === 2 ? "system" : "light"));
    return { ...result, temporary, legacy: data.schemaVersion !== 2 };
  } catch {
    return { error: "本地配置无法解析，原文已保留。" };
  }
}

export const sessionMethods = {
  getDefaultModules, getDefaultSearchEngines,

  applyConfig(config) {
    Object.assign(this, config);
    this.revision++;
    this.$refs?.search?.close();
  },

  async loadConfig() {
    const token = ++this.startupToken;
    const stored = readConfig();
    if (!stored.ok) this.protection = stored.error;
    else this.storedRaw = stored.raw;
    if (stored.ok && stored.raw !== null) {
      const local = parseLocal(stored.raw);
      if (local.error) {
        this.protection = local.error;
        this.originalRaw = stored.raw;
      } else if (!local.temporary) {
        if (local.legacy) this.originalRaw = stored.raw;
        try {
          if (local.value.bgImageData) await validateImageData(local.value.bgImageData);
          if (token !== this.startupToken) return;
          this.applyConfig(local.value);
          if (local.warnings.length) this.notify(problemsText(local.warnings));
          return;
        } catch {
          if (token !== this.startupToken) return;
          this.originalRaw = stored.raw;
          this.protection = "保存的背景图片无法解码，已临时移除图片。";
          this.applyConfig({ ...local.value, bgImageData: "" });
          return;
        }
      }
    }
    let value;
    let temporary = false;
    try {
      const response = await fetch("configs/default.json", { cache: "no-cache" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = prepareConfig(await response.json(), "default");
      if (result.errors.length) throw new Error("预设格式错误");
      value = result.value;
      if (value.bgImageData) await validateImageData(value.bgImageData);
    } catch {
      if (token !== this.startupToken) return;
      console.error("加载开发预设失败，使用临时内置配置");
      value = fallback();
      temporary = true;
      this.notify("无法读取开发预设，已加载内置导航。未编辑时下次打开会重试。");
    }
    if (token !== this.startupToken) return;
    this.applyConfig(value);
    this.persist(temporary ? { ...value, isFallback: true } : value);
  },

  persist(value) {
    if (this.protection || this.sessionOnly) return false;
    const result = writeConfig(value, this.storedRaw);
    if (!result.ok) {
      if (result.protected) this.protection = result.error;
      else this.unsaved = result.error;
      return false;
    }
    this.storedRaw = result.raw;
    this.unsaved = "";
    return true;
  },

  // Only explicit edits call this path. No deep watcher can persist a draft or
  // overwrite the original while it is being validated or recovered.
  saveConfig() {
    this.startupToken++;
    this.selectedSearchEngineId = resolveEngineId(this.searchEngines, this.selectedSearchEngineId);
    this.revision++;
    this.persist(userConfig(this));
  },

  async recover(usePage = false) {
    const read = readConfig();
    if (!read.ok) {
      this.protection = read.error;
      return;
    }
    const local = read.raw === null ? null : parseLocal(read.raw);
    const revision = this.revision;
    const info = !local ? "无本地记录" : local.error || summary(local.value);
    if (read.raw !== this.storedRaw) this.originalRaw = read.raw;
    const comparison = `浏览器存储\n${info}\n\n本页\n${summary(this)}`;
    if (!usePage && local?.value) {
      try {
        if (local.value.bgImageData) await validateImageData(local.value.bgImageData);
      } catch {
        this.protection = "原配置包含无法解码的背景图，请先下载原文再修复。";
        this.originalRaw = read.raw;
        return;
      }
      if (this.revision !== revision || !confirm(`${comparison}\n\n恢复浏览器中的配置并放弃本页未保存的修改？`)) return;
      this.applyConfig(local.value);
      this.storedRaw = read.raw;
      this.originalRaw = local.legacy ? read.raw : null;
    } else {
      if (!usePage && local?.error) {
        this.originalRaw = read.raw;
        this.protection = local.error;
        this.notify("仍无法恢复。可下载原文，导入修复后的配置，再选择保存到本机。");
        return;
      }
      const checked = prepareConfig(userConfig(this), "edit");
      if (checked.errors.length) return this.notify(problemsText(checked.errors));
      if (!confirm(`${comparison}\n\n确认用本页配置替换浏览器记录？请先下载需要保留的原文。`)) return;
      const result = writeConfig(checked.value, read.raw);
      if (!result.ok) {
        if (result.protected) this.protection = result.error;
        else this.unsaved = result.error;
        this.notify(result.error);
        return;
      }
      this.storedRaw = result.raw;
    }
    this.startupToken++;
    this.protection = this.unsaved = "";
    this.sessionOnly = false;
    this.notify("本页和本机配置已同步。");
  },

  downloadConfig() { downloadText(this.exportedConfig, "navi-config"); },
  downloadOriginal() { downloadText(this.originalRaw, "navi-original"); },
  downloadPending() { downloadText(exportJSON(this.pending.value), "navi-unsaved"); },

  commitCandidate(value, kind, memoryOnly = false) {
    if (memoryOnly) this.sessionOnly = true;
    if (!this.sessionOnly && !this.protection && !this.persist(value)) {
      this.pending = { value, kind, revision: this.revision };
      return false;
    }
    this.startupToken++;
    this.pending = null;
    if (kind === "background") {
      Object.assign(this, backgroundFields(value));
      this.previewBackground = null;
      this.revision++;
      this.$nextTick(() => this.$refs.backgroundEditor?.reset());
    } else {
      this.applyConfig(value);
      this.importedConfig = "";
      this.finishModal();
    }
    this.notify(this.sessionOnly || this.protection ? "只应用到本页，尚未保存到本机。" :
      ({ background: "背景已保存", preset: "预设已加载", import: "配置已恢复", bookmarks: "已合并书签" })[kind]);
    return true;
  },

  retryCandidate(memoryOnly) {
    const { value, kind, revision } = this.pending;
    if (revision !== this.revision) {
      this.pending = null;
      return this.notify("配置已变化，请重新确认。");
    }
    return this.commitCandidate(value, kind, memoryOnly);
  },

  async prepareReplacement(loader, source) {
    if (!this.resolveDraft()) return;
    const request = ++this.requestId;
    this.busy = true;
    this.problems = [];
    try {
      const data = await loader(request);
      if (request !== this.requestId) return;
      const result = prepareConfig(data, source);
      if (result.errors.length) {
        this.problems = result.errors;
        return;
      }
      const { value, warnings } = result;
      if (value.bgImageData) {
        try { await validateImageData(value.bgImageData); }
        catch {
          if (request === this.requestId) this.problems = [{ path: "bgImageData", message: "本地背景无法解码，请更换图片或移除图片数据。" }];
          return;
        }
      }
      if (request !== this.requestId) return;
      if (source === "preset") {
        if (data.theme === undefined) value.theme = this.theme;
        if (data.compactMode === undefined) value.compactMode = this.compactMode;
      }
      const message = `当前\n${summary(this)}\n\n将替换为\n${summary(value)}\n` +
        `${warnings.length ? `\n${warnings.length} 项提示\n${problemsText(warnings)}\n` : ""}\n确认替换当前配置？`;
      if (confirm(message)) this.commitCandidate(value, source);
    } catch (error) {
      if (request === this.requestId) this.problems = [{ path: "配置", message: error instanceof SyntaxError ? "JSON 解析失败，请检查格式。" : error.message }];
    } finally {
      if (request === this.requestId) this.busy = false;
    }
  },

  loadPreset(key) {
    if (!this.presets.some(p => p.key === key)) return;
    return this.prepareReplacement(async () => {
      const response = await fetch(`configs/${key}.json`, { cache: "no-cache" });
      if (!response.ok) throw new Error(`预设加载失败 (HTTP ${response.status})`);
      return response.json();
    }, "preset");
  },

  importFromJSON() {
    return this.prepareReplacement(() => JSON.parse(this.importedConfig), "import");
  },

  handleConfigUpload(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    return this.prepareReplacement(async request => {
      const text = await file.text();
      if (request === this.requestId) this.importedConfig = text;
      return JSON.parse(text);
    }, "import");
  },
};
