import { sessionMethods, sessionState, VERSION, exportJSON } from "./session.mjs";
import { editorMethods, editorState, duplicateLink } from "./editor.mjs";
import { dragMethods } from "./drag.mjs";
import { LocalSearch } from "./search.mjs";
import { IconPicker } from "./icons.mjs";
import { BookmarkImport } from "./bookmarks.mjs";
import {
  BackgroundLayer, BackgroundEditor, backgroundFields, resolveAppearance, watchSystemTheme,
} from "./appearance.mjs";

const dropEvents = {
  dragstart: "onPageDragStart", dragend: "onPageDragEnd", dragover: "onPageDragOver",
  dragleave: "onPageDragLeave", drop: "onPageDrop",
};

export const appOptions = {
  components: { LocalSearch, BackgroundLayer, BackgroundEditor, BookmarkImport, IconPicker },
  data() {
    return {
      ...sessionState(), ...editorState(),
      version: VERSION, year: new Date().getFullYear(),
      editMode: false, dragging: false, dropTarget: null, fabMenuOpen: false,
      sortables: Vue.markRaw([]), linkRowRefs: Vue.markRaw({}),
      systemDark: false, previewBackground: null,
      modal: "", settingsTab: "appearance", message: "", pendingAction: null,
      presets: [
        { name: "开发", key: "default" },
        { name: "二次元与游戏", key: "life" },
        { name: "默认配置_old", key: "default_old" },
        { name: "极简配置_old", key: "minimal_old" },
        { name: "完整配置_old", key: "full_old" },
      ],
      tabs: { appearance: "外观", background: "背景", transfer: "导入/导出", presets: "预设配置" },
    };
  },
  computed: {
    duplicateLink,
    modalOpen() { return Boolean(this.modal); },
    selectedSearchEngine() { return this.searchEngines.find(e => e.id === this.selectedSearchEngineId) || null; },
    moduleIds() { return this.modules.map(m => m.id); },
    exportedConfig() { return exportJSON(this); },
    backgroundSettings() { return backgroundFields(this); },
    activeTheme() { return resolveAppearance({ theme: this.theme }, this.systemDark).theme; },
    modalTitle() {
      switch (this.modal) {
        case "module": return this.currentModule.id ? "编辑模块" : "添加模块";
        case "link": return this.currentLink.id ? "编辑链接" : "添加链接";
        case "engine": return this.currentSearchEngine.id ? "编辑搜索引擎" : "添加搜索引擎";
        default: return "设置";
      }
    },
  },
  watch: {
    activeTheme: {
      immediate: true,
      flush: "sync",
      handler(theme) { document.documentElement.dataset.theme = theme; },
    },
    pending: { flush: "post", handler() { this.focusPrompt(); } },
    pendingAction: { flush: "post", handler() { this.focusPrompt(); } },
    moduleIds: { flush: "post", handler() { if (this.editMode) this.initSortable(); } },
    editMode: { flush: "post", handler() { this.initSortable(); } },
    dragging(value) { if (value) this.$refs.search?.close(); },
  },
  async mounted() {
    this.stopTheme = watchSystemTheme(value => { this.systemDark = value; });
    for (const [event, method] of Object.entries(dropEvents)) window.addEventListener(event, this[method], true);
    await this.loadConfig();
    this.ready = true;
    this.initSortable();
  },
  beforeUnmount() {
    this.requestId++;
    this.startupToken++;
    clearTimeout(this.messageTimer);
    this.stopTheme?.();
    this.destroySortables();
    for (const [event, method] of Object.entries(dropEvents)) window.removeEventListener(event, this[method], true);
  },
  methods: {
    ...sessionMethods, ...editorMethods, ...dragMethods,
    notify(message) {
      this.message = message;
      clearTimeout(this.messageTimer);
      this.messageTimer = setTimeout(() => { this.message = ""; }, 5000);
    },
    focusPrompt() {
      if (!this.modalOpen) return;
      const dialog = this.$refs.dialog;
      if (this.pending || this.pendingAction) dialog?.querySelector(".notice button")?.focus();
      else if (!dialog?.contains(document.activeElement)) this.$refs.dialogTitle?.focus();
    },
    toggleEditMode() {
      this.editMode = !this.editMode;
      this.fabMenuOpen = false;
      this.$refs.search?.close();
    },
    setRow(id, el) {
      if (el) this.linkRowRefs[id] = el;
      else delete this.linkRowRefs[id];
    },
    openModal(name) {
      this.message = "";
      this.returnFocus = this.fabMenuOpen ? this.$refs.fab : document.activeElement;
      this.$refs.search?.close();
      this.fabMenuOpen = false;
      this.formError = "";
      this.modal = name;
      this.$nextTick(() => {
        const dialog = this.$refs.dialog;
        const control = name === "settings" ? this.$refs.dialogTitle : dialog?.querySelector("input");
        control?.focus();
      });
    },
    openSettings(tab = "appearance") {
      this.settingsTab = tab === "bookmarks" ? "transfer" : tab;
      this.openModal("settings");
    },
    resolveDraft() {
      if (!this.$refs?.backgroundEditor?.dirty) return true;
      this.pendingAction = "discard";
      return false;
    },
    requestClose() {
      if (this.pendingAction) { this.pendingAction = null; return; }
      if (this.pending) { this.pending = null; return; }
      if (this.resolveDraft()) this.finishModal();
      else this.pendingAction = "close";
    },
    finishModal() {
      this.requestId++;
      this.busy = false;
      this.problems = [];
      this.pendingAction = null;
      this.pending = null;
      this.previewBackground = null;
      this.modal = "";
      this.$nextTick?.(() => {
        const target = this.returnFocus?.isConnected ? this.returnFocus : this.$refs.fab;
        target?.focus({ preventScroll: true });
        this.returnFocus = null;
      });
    },
    settleDraft(apply) {
      const close = this.pendingAction === "close";
      this.pendingAction = null;
      if (apply) {
        if (!this.$refs.backgroundEditor.apply() || this.pending) {
          this.settingsTab = "background";
          return;
        }
      } else {
        this.previewBackground = null;
        this.$refs.backgroundEditor.reset();
      }
      if (close) this.finishModal();
      else this.notify("背景草稿已处理，请再次选择要执行的操作。");
    },
    changeTab(tab) {
      if (this.busy) { this.requestId++; this.busy = false; }
      this.message = "";
      this.problems = [];
      this.formError = "";
      this.settingsTab = tab;
    },
    applyBackgroundDraft(fields) {
      const candidate = this.checkEdit(fields);
      if (candidate) this.commitCandidate(candidate, "background");
    },
    handleDialogKey(event) {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === "Escape") { event.preventDefault(); this.requestClose(); return; }
      if (event.key !== "Tab") return;
      const inputs = [...this.$refs.dialog.querySelectorAll("button, input, select, textarea, a[href], [tabindex]")]
        .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length && !el.closest("[inert]"));
      const start = inputs[0], end = inputs.at(-1);
      if (event.shiftKey && (document.activeElement === start || !inputs.includes(document.activeElement))) {
        event.preventDefault(); end?.focus();
      } else if (!event.shiftKey && document.activeElement === end) {
        event.preventDefault(); start?.focus();
      }
    },
    startExpand(el) { el.style.height = "0px"; },
    expand(el) { void el.offsetHeight; el.style.height = `${el.scrollHeight}px`; },
    shrink(el) { el.style.height = `${el.scrollHeight}px`; void el.offsetHeight; el.style.height = "0px"; },
    clearHeight(el) { el.style.removeProperty("height"); },
    imageFailed(event) {
      event.target.hidden = true;
      event.target.nextElementSibling.hidden = false;
    },
  },
};
