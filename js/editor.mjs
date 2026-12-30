import { nextId, normalizeAliases, prepareConfig, userConfig, isWebUrl } from "./config.mjs";
import { urlKey } from "./bookmarks.mjs";
import { readEntries } from "./drag.mjs";

export function editorState() {
  return {
    currentModule: {}, currentLink: {}, currentSearchEngine: {}, targetId: null,
    aliasInput: "", newModuleTitle: "", iconDrafts: {}, formError: "",
  };
}

export const editorMethods = {
  selectSearchEngine(id) {
    if (id === this.selectedSearchEngineId) return;
    this.selectedSearchEngineId = id;
    this.saveConfig();
  },
  openAddSearchEngine() {
    this.currentSearchEngine = { name: "", searchUrl: "", homeUrl: "", queryParam: "q", icon: "fa-search" };
    this.openModal("engine");
  },
  editSearchEngine(engine) {
    this.currentSearchEngine = { ...engine };
    this.openModal("engine");
  },
  saveSearchEngine() {
    const engine = this.currentSearchEngine;
    const next = this.searchEngines.slice();
    if (engine.id) next[next.findIndex(e => e.id === engine.id)] = engine;
    else next.push({ ...engine, id: nextId(next) });
    const candidate = this.checkEdit({ searchEngines: next });
    if (!candidate) return;
    this.searchEngines = candidate.searchEngines;
    this.selectedSearchEngineId = candidate.selectedSearchEngineId;
    this.saveConfig();
    this.finishModal();
  },
  deleteSearchEngine(id) {
    if (!confirm("删除此搜索引擎？")) return;
    this.searchEngines = this.searchEngines.filter(e => e.id !== id);
    this.saveConfig();
  },
  editModule(module) {
    this.currentModule = module ? { ...module } : { title: "" };
    this.openModal("module");
  },
  saveModule() {
    const title = this.currentModule.title.trim();
    if (!title) { this.formError = "请填写模块标题。"; return; }
    const existing = this.modules.find(m => m.id === this.currentModule.id);
    if (existing) existing.title = title;
    else this.modules.push({ id: nextId(this.modules), title, links: [], collapsed: false });
    this.saveConfig();
    this.finishModal();
  },
  deleteModule(id) {
    if (!confirm("删除整个模块和其中的所有链接？")) return;
    this.modules = this.modules.filter(m => m.id !== id);
    this.saveConfig();
  },
  toggleModule(module) {
    if (this.editMode || this.dragging) return;
    module.collapsed = !module.collapsed;
    this.saveConfig();
  },
  editLink(module, link = {}) {
    this.targetId = module?.id ?? null;
    this.newModuleTitle = "";
    this.aliasInput = "";
    this.currentLink = { title: "", url: "", iconType: "fa", icon: "fa-link", ...link, aliases: [...(link.aliases || [])] };
    this.iconDrafts = { fa: "fa-link", image: "", [this.currentLink.iconType]: this.currentLink.icon };
    this.openModal("link");
  },
  quickAddLink() {
    this.editLink(this.modules[0]);
    this.$nextTick(() => this.$refs.linkUrl?.focus());
  },
  pasteLink(event) {
    // 只在新增表单的空网址栏接管整条链接，保留正常的文本选区编辑行为。
    if (this.currentLink.id || this.currentLink.url || !event.clipboardData) return;
    const entries = readEntries(event.clipboardData, this.modules);
    if (entries.length !== 1) return;
    event.preventDefault();
    this.currentLink.url = entries[0].url;
    if (!this.currentLink.title) this.currentLink.title = entries[0].title;
  },
  switchIcon(type) {
    const link = this.currentLink;
    this.iconDrafts[link.iconType] = link.icon;
    link.iconType = type;
    link.icon = this.iconDrafts[type];
  },
  addAliases(event) {
    if (event?.isComposing) return;
    event?.preventDefault();
    this.currentLink.aliases = normalizeAliases([...this.currentLink.aliases, ...this.aliasInput.split(/[,，\n]/)]);
    this.aliasInput = "";
  },
  checkEdit(changes) {
    const checked = prepareConfig({ ...userConfig(this), ...changes }, "edit");
    if (checked.errors.length) {
      const { path, message } = checked.errors[0];
      this.formError = `${path} ${message}`;
      return null;
    }
    return checked.value;
  },
  saveLink() {
    this.addAliases();
    const link = { ...this.currentLink };
    const target = this.modules.find(m => m.id === this.targetId);
    if (!target && !this.newModuleTitle.trim()) {
      this.formError = "请指定目标模块或输入新模块名称。";
      return;
    }
    if (!isWebUrl(link.url)) { this.formError = "请输入完整的 HTTP 或 HTTPS 链接。"; return; }
    if (this.duplicateLink && !confirm(`“${this.duplicateLink}”中已有该地址。仍然保留这条链接？`)) return;
    if (link.iconType === "image" && !link.icon.trim()) link.icon = new URL(link.url).origin + "/favicon.ico";
    const candidate = target ? { ...target, links: target.links.slice() } : {
      id: nextId(this.modules), title: this.newModuleTitle.trim(), links: [], collapsed: false,
    };
    if (link.id) candidate.links[candidate.links.findIndex(l => l.id === link.id)] = link;
    else candidate.links.push({ ...link, id: nextId(candidate.links) });
    const checked = this.checkEdit({ modules: [candidate] });
    if (!checked) return;
    if (target) target.links = checked.modules[0].links;
    else this.modules.push(checked.modules[0]);
    this.saveConfig();
    this.finishModal();
  },
  deleteLink(module, linkId) {
    if (!confirm("删除此链接？")) return;
    module.links = module.links.filter(link => link.id !== linkId);
    this.saveConfig();
  },
  acceptDrop({ file, entries, moduleId }) {
    if (this.modalOpen || !this.ready) return;
    if (!file && entries.length === 1) {
      const { url, title } = entries[0];
      if (!isWebUrl(url)) return this.notify("请拖入有效的 HTTP 或 HTTPS 链接。");
      const target = this.modules.find(m => m.id === moduleId) ?? this.modules[0];
      this.editLink(target, { title: title || new URL(url).hostname, url });
      return;
    }
    this.openSettings("bookmarks");
    this.$nextTick(() => {
      const preview = this.$refs.bookmarks;
      if (file) preview.openFile(file);
      else preview.openEntries(entries, moduleId);
    });
  },
  mergeBookmarks({ modules, revision }) {
    if (!this.resolveDraft()) return;
    if (this.revision !== revision) return this.notify("配置有变化，请重新确认。");
    const candidate = this.checkEdit({ modules });
    if (!candidate) return;
    const count = list => list.reduce((n, m) => n + m.links.length, 0);
    const added = count(modules) - count(this.modules);
    if (this.commitCandidate(candidate, "bookmarks") && !this.sessionOnly && !this.protection) {
      this.notify(`已添加 ${added} 条书签。`);
    }
  },
};

export function duplicateLink() {
  const key = urlKey(this.currentLink.url || "");
  if (!key || this.modal !== "link") return "";
  return this.modules.find(m => m.links.some(link =>
    !(this.targetId === m.id && this.currentLink.id === link.id) && urlKey(link.url) === key
  ))?.title || "";
}
