// 设置内的书签合并预览组件；解析、比较键和合并计划分别位于
// ./bookmark-parser.mjs 与 ./bookmark-merge.mjs，本文件保留原导出接口。
import {
  BOOKMARK_FAILURE_MESSAGES,
  MAX_BOOKMARK_BYTES,
  entriesFromLinks,
  parseBookmarks,
} from "./bookmark-parser.mjs";
import { DEFAULT_ROOT_MODULE_TITLE, planMerge } from "./bookmark-merge.mjs";

export {
  BOOKMARK_FAILURE_MESSAGES,
  MAX_BOOKMARK_BYTES,
  MAX_BOOKMARK_FOLDER_DEPTH,
  MAX_BOOKMARK_FOLDERS,
  MAX_BOOKMARK_LINKS,
  entriesFromLinks,
  parseBookmarks,
  urlKey,
} from "./bookmark-parser.mjs";
export { DEFAULT_ROOT_MODULE_TITLE, planMerge } from "./bookmark-merge.mjs";

function activeIndexes(map) {
  if (!map || typeof map !== "object") return [];
  const out = [];
  for (const key of Object.keys(map)) {
    if (!map[key]) continue;
    const number = Number(key);
    if (Number.isInteger(number) && number >= 0) out.push(number);
  }
  return out;
}

const TEMPLATE = `
<section class="bm-root" aria-label="合并浏览器书签">
  <div class="bm-intro">
    <div class="bm-intro-text">
      <h4 class="bm-title">合并浏览器书签</h4>
      <p class="bm-desc">从 Chrome、Edge 或 Firefox 导出的书签 HTML（.html / .htm）中读取链接，只合并模块和链接，不改动其他配置。文件只在本机解析，不会加载其中的图片、图标或链接。</p>
    </div>
    <div class="bm-head-actions">
      <input ref="fileInput" class="bm-file-input" type="file" accept=".html,.htm,text/html" tabindex="-1" aria-hidden="true" @change="onFileInput" />
      <button type="button" class="bm-btn bm-btn-primary" @click="chooseFile">
        <i class="fa fa-folder-open-o" aria-hidden="true"></i>
        选择书签文件
      </button>
    </div>
  </div>
  <p class="bm-hint">也可以把书签 HTML 文件或网页链接直接拖入页面。确认前只显示预览，不会修改现有收藏。</p>
  <div v-if="loading" class="bm-alert bm-alert-info" role="status">正在读取书签文件…</div>
  <div v-if="localError" class="bm-alert bm-alert-error" role="alert">{{ localError }}</div>
  <div v-if="hasPreview && plan" class="bm-preview">
    <div class="bm-source">
      <span class="bm-source-name">{{ sourceLabel }}</span>
      <span v-if="entries.length" class="bm-source-count">共 {{ entries.length }} 条链接 · {{ plan.groups.length }} 个目录分组</span>
      <span v-else class="bm-source-count">未找到链接</span>
    </div>
    <div class="bm-controls">
      <fieldset class="bm-fieldset">
        <legend class="bm-legend">导入方式</legend>
        <div class="bm-choices">
          <label class="bm-choice" :class="{ 'is-active': mode === 'folders' }">
            <input type="radio" value="folders" v-model="mode" />
            <span>按文件夹分组</span>
          </label>
          <label class="bm-choice" :class="{ 'is-active': mode === 'single' }">
            <input type="radio" value="single" v-model="mode" />
            <span>全部追加到一个模块</span>
          </label>
        </div>
      </fieldset>
      <div v-if="mode === 'single'" class="bm-field">
        <label class="bm-label" for="bm-single-target">目标模块</label>
        <select id="bm-single-target" class="bm-select" :value="singleValue" @change="onSingleTargetChange($event)">
          <option value="new">新建模块「{{ singleNewTitle }}」</option>
          <option v-for="mod in modules" :key="mod.id" :value="'existing:' + mod.id">追加到「{{ moduleLabel(mod) }}」</option>
        </select>
      </div>
    </div>
    <div class="bm-summary" role="status" aria-live="polite">
      <span class="bm-chip bm-chip-add">待新增 <strong>{{ plan.summary.add }}</strong></span>
      <span class="bm-chip bm-chip-existing">已存在 <strong>{{ plan.summary.existing }}</strong></span>
      <span class="bm-chip bm-chip-duplicate">本批重复 <strong>{{ plan.summary.duplicate }}</strong></span>
      <span class="bm-chip bm-chip-invalid">无效 <strong>{{ plan.summary.invalid }}</strong></span>
      <span class="bm-chip bm-chip-excluded">已取消 <strong>{{ plan.summary.excluded }}</strong></span>
      <span v-if="plan.summary.forced" class="bm-chip bm-chip-forced">其中保留重复 <strong>{{ plan.summary.forced }}</strong></span>
    </div>
    <div v-if="needsReconfirm" class="bm-alert bm-alert-warning" role="alert">
      <span class="bm-alert-text">配置在预览后发生了变化，统计和冲突已按最新配置重新计算。请核对后再次确认。</span>
      <button type="button" class="bm-btn bm-btn-small" @click="acknowledgeReconfirm">重新确认预览</button>
    </div>
    <div v-if="mode === 'folders' && plan.groups.length" class="bm-panel">
      <button type="button" class="bm-disclosure" :aria-expanded="showGroupTargets ? 'true' : 'false'" @click="showGroupTargets = !showGroupTargets">
        <i class="fa" :class="showGroupTargets ? 'fa-angle-down' : 'fa-angle-right'" aria-hidden="true"></i>
        <span>目标模块设置</span>
        <span class="bm-muted">（{{ plan.groups.length }} 个分组）</span>
      </button>
      <div v-show="showGroupTargets" class="bm-groups">
        <p class="bm-hint">默认按完整目录路径新建模块。与现有模块同名时会新建并加后缀，不会自动合并到同名模块；也可以在这里改为追加到某个现有模块。</p>
        <ul class="bm-group-list">
          <li v-for="group in visibleGroups" :key="group.order" class="bm-group-row">
            <div class="bm-group-info">
              <span class="bm-group-name">{{ group.baseTitle }}</span>
              <span v-if="group.sameNameCount > 1" class="bm-tag">同名路径 #{{ group.duplicateIndex }}</span>
              <span v-if="group.existingSameName" class="bm-tag bm-tag-warn">已有同名模块，将新建</span>
              <span class="bm-group-count">{{ group.counts.add }} 条待新增</span>
            </div>
            <select class="bm-select bm-select-sm" :value="groupSelectValue(group)" @change="onGroupTargetChange(group, $event)" :aria-label="'目标模块：' + group.baseTitle">
              <option value="new">新建模块「{{ group.proposedTitle }}」</option>
              <option v-for="mod in modules" :key="mod.id" :value="'existing:' + mod.id">追加到「{{ moduleLabel(mod) }}」</option>
            </select>
          </li>
        </ul>
        <button v-if="plan.groups.length > groupLimit" type="button" class="bm-btn bm-btn-small bm-more" @click="groupLimit += 40">显示更多分组（剩余 {{ plan.groups.length - groupLimit }} 个）</button>
      </div>
    </div>
    <div class="bm-toolbar">
      <div class="bm-filters" role="group" aria-label="筛选预览">
        <button v-for="option in filterOptions" :key="option.key" type="button" class="bm-filter" :class="{ 'is-active': filter === option.key }" :aria-pressed="filter === option.key ? 'true' : 'false'" @click="filter = option.key">
          {{ option.label }} <span class="bm-filter-count">{{ option.count }}</span>
        </button>
      </div>
    </div>
    <ul v-if="visibleEntries.length" class="bm-list">
      <li v-for="item in visibleEntries" :key="item.index" class="bm-item" :class="['is-' + item.status, item.forced ? 'is-forced' : '']">
        <label class="bm-check">
          <input type="checkbox" :checked="isChecked(item)" :disabled="!item.valid" :aria-label="(isChecked(item) ? '不导入：' : '导入：') + item.title" @change="toggleEntry(item)" />
        </label>
        <div class="bm-item-body">
          <div class="bm-item-title">
            <span class="bm-item-name">{{ item.title }}</span>
            <span class="bm-badge" :class="'bm-badge-' + item.status">{{ statusLabel(item) }}</span>
          </div>
          <p class="bm-item-url" :title="item.url">{{ item.url || "（无地址）" }}</p>
          <div class="bm-item-meta">
            <span class="bm-meta">原路径：{{ displayPath(item) }}</span>
            <span v-if="item.valid" class="bm-meta">目标：{{ item.target.moduleTitle }}</span>
            <span v-if="item.status === 'existing' && item.conflict" class="bm-reason">已收藏于「{{ item.conflict.moduleTitle }}」› {{ item.conflict.linkTitle }}</span>
            <span v-else-if="item.status === 'duplicate' && item.conflict" class="bm-reason">与本批第 {{ item.conflict.index + 1 }} 条重复（{{ item.conflict.title }}）</span>
            <span v-else-if="item.status === 'invalid'" class="bm-reason bm-reason-error">{{ item.reasonText }}</span>
            <span v-else-if="item.status === 'excluded'" class="bm-reason bm-reason-muted">未勾选，不会导入</span>
            <span v-else-if="item.forced" class="bm-reason">已明确保留重复项，将分配新编号</span>
          </div>
        </div>
        <div v-if="canForce(item)" class="bm-item-actions">
          <button type="button" class="bm-btn bm-btn-small" :class="item.forced ? 'bm-btn-ghost' : 'bm-btn-soft'" @click="toggleForce(item)">
            {{ item.forced ? "撤销保留" : "仍然添加" }}
          </button>
        </div>
      </li>
    </ul>
    <p v-else class="bm-empty">{{ entries.length === 0 ? "文件中没有可识别的书签链接。" : "当前筛选条件下没有记录。" }}</p>
    <button v-if="filteredEntries.length > visibleLimit" type="button" class="bm-btn bm-btn-block bm-more" @click="visibleLimit += 80">
      显示更多记录（剩余 {{ filteredEntries.length - visibleLimit }} 条）
    </button>
    <div class="bm-footer">
      <p class="bm-footer-note">现有模块和链接的顺序保持不变；确认后只追加新模块和新链接。确认前不会写入配置。</p>
      <div class="bm-footer-actions">
        <button type="button" class="bm-btn" @click="closePreview">取消</button>
        <button type="button" class="bm-btn bm-btn-primary" :disabled="!canConfirm" @click="confirmMerge">{{ confirmLabel }}</button>
      </div>
    </div>
  </div>
  <p v-else-if="!loading && !localError" class="bm-empty">还没有待合并的书签。选择文件后在这里预览。</p>
</section>
`;

/**
 * 设置弹窗“导入/导出”里的合并预览组件。使用 Vue 3 Options API + 内联模板，
 * 无需构建步骤；父组件通过 ref 调用 openFile/openEntries，并监听 merge 事件。
 */
export const BookmarkImport = {
  name: "BookmarkImport",
  emits: ["merge"],
  props: {
    modules: { type: Array, default: () => [] },
    revision: { type: [Number, String], default: 0 },
  },
  data() {
    return {
      entries: null,
      sourceLabel: "",
      mode: "folders",
      targetModuleId: null,
      groupTargets: {},
      excluded: {},
      forced: {},
      filter: "all",
      visibleLimit: 80,
      groupLimit: 40,
      showGroupTargets: true,
      needsReconfirm: false,
      loading: false,
      localError: "",
      requestSeq: 0,
    };
  },
  computed: {
    hasPreview() {
      return this.entries !== null;
    },
    excludedList() {
      return activeIndexes(this.excluded);
    },
    forcedList() {
      return activeIndexes(this.forced);
    },
    plan() {
      if (!this.hasPreview) return null;
      return planMerge(this.modules, this.entries, {
        mode: this.mode,
        targetModuleId: this.mode === "single" ? this.targetModuleId : null,
        groupTargets: this.groupTargets,
        excluded: this.excludedList,
        keepDuplicates: this.forcedList,
      });
    },
    filterOptions() {
      const summary = this.plan
        ? this.plan.summary
        : { total: 0, add: 0, existing: 0, duplicate: 0, invalid: 0, excluded: 0 };
      return [
        { key: "all", label: "全部", count: summary.total },
        { key: "add", label: "待新增", count: summary.add },
        { key: "existing", label: "已存在", count: summary.existing },
        { key: "duplicate", label: "本批重复", count: summary.duplicate },
        { key: "invalid", label: "无效", count: summary.invalid },
        { key: "excluded", label: "已取消", count: summary.excluded },
      ];
    },
    filteredEntries() {
      if (!this.plan) return [];
      if (this.filter === "all") return this.plan.entries;
      return this.plan.entries.filter((item) => item.status === this.filter);
    },
    visibleEntries() {
      return this.filteredEntries.slice(0, this.visibleLimit);
    },
    visibleGroups() {
      return this.plan ? this.plan.groups.slice(0, this.groupLimit) : [];
    },
    moduleLabels() {
      const counts = new Map();
      for (const mod of this.modules) {
        const title = String(mod && mod.title != null ? mod.title : "");
        counts.set(title, (counts.get(title) || 0) + 1);
      }
      const labels = new Map();
      for (const mod of this.modules) {
        if (!mod) continue;
        const rawTitle = String(mod.title != null ? mod.title : "");
        const title = rawTitle || "未命名模块";
        labels.set(mod.id, counts.get(rawTitle) > 1 ? `${title}（#${mod.id}）` : title);
      }
      return labels;
    },
    singleValue() {
      if (this.mode !== "single") return "new";
      const valid = this.modules.some((mod) => mod && mod.id === this.targetModuleId);
      return valid ? `existing:${this.targetModuleId}` : "new";
    },
    singleNewTitle() {
      const group = this.plan && this.plan.groups && this.plan.groups[0];
      if (group) return group.proposedTitle || group.target.moduleTitle || DEFAULT_ROOT_MODULE_TITLE;
      return DEFAULT_ROOT_MODULE_TITLE;
    },
    canConfirm() {
      return Boolean(this.plan && this.plan.canConfirm && !this.needsReconfirm && !this.loading);
    },
    confirmLabel() {
      if (!this.plan || !this.plan.canConfirm) return "没有可新增的链接";
      if (this.needsReconfirm) return "请先重新确认预览";
      return `确认合并 ${this.plan.summary.add} 条链接`;
    },
  },
  watch: {
    revision() {
      if (this.hasPreview) this.needsReconfirm = true;
    },
    modules() {
      if (this.hasPreview) this.needsReconfirm = true;
    },
    filter() {
      this.visibleLimit = 80;
    },
    mode() {
      this.visibleLimit = 80;
    },
  },
  methods: {
    chooseFile() {
      const input = this.$refs && this.$refs.fileInput;
      if (input && typeof input.click === "function") input.click();
    },
    onFileInput(event) {
      const target = event && event.target;
      const file = target && target.files ? target.files[0] : null;
      if (target) target.value = "";
      if (file) return this.openFile(file);
      return Promise.resolve(false);
    },
    async openFile(file) {
      const request = ++this.requestSeq;
      this.localError = "";
      if (!file || typeof file !== "object") {
        this.entries = null;
        this.sourceLabel = "";
        this.localError = "请选择书签 HTML 文件。";
        return false;
      }
      const name = typeof file.name === "string" && file.name ? file.name : "未命名文件";
      const size = typeof file.size === "number" ? file.size : null;
      if (size !== null && size > MAX_BOOKMARK_BYTES) {
        this.entries = null;
        this.loading = false;
        this.sourceLabel = name;
        this.localError = BOOKMARK_FAILURE_MESSAGES.TOO_LARGE;
        return false;
      }
      this.loading = true;
      this.entries = null;
      this.needsReconfirm = false;
      let text;
      try {
        if (typeof file.arrayBuffer === "function") {
          const buffer = await file.arrayBuffer();
          if (request !== this.requestSeq) return false;
          text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
        } else if (typeof file.text === "function") {
          text = await file.text();
          if (request !== this.requestSeq) return false;
        } else {
          throw new Error("unsupported");
        }
      } catch (error) {
        if (request !== this.requestSeq) return false;
        this.loading = false;
        this.entries = null;
        this.sourceLabel = name;
        this.localError = "无法按 UTF-8 解码书签文件。请从浏览器重新导出书签 HTML 后再试。";
        return false;
      }
      if (request !== this.requestSeq) return false;
      this.loading = false;
      const parsed = parseBookmarks(text);
      if (!parsed.ok) {
        this.entries = null;
        this.sourceLabel = name;
        this.localError = parsed.error.message;
        return false;
      }
      this.loadEntries(parsed.entries, name, "folders", null);
      return true;
    },
    openEntries(list, moduleId) {
      this.requestSeq += 1;
      this.loading = false;
      this.localError = "";
      const parsed = entriesFromLinks(list);
      if (!parsed.ok) {
        this.entries = null;
        this.sourceLabel = "";
        this.localError = parsed.error.message;
        return false;
      }
      if (parsed.entries.length === 0) {
        this.entries = null;
        this.sourceLabel = "";
        this.localError = "没有可导入的链接。";
        return false;
      }
      const target =
        Number.isSafeInteger(moduleId) && this.modules.some((mod) => mod && mod.id === moduleId) ? moduleId : null;
      this.loadEntries(parsed.entries, "拖入的链接", "single", target);
      return true;
    },
    loadEntries(entries, sourceLabel, mode, targetModuleId) {
      this.entries = entries;
      this.sourceLabel = sourceLabel;
      this.mode = mode;
      this.targetModuleId = mode === "single" ? targetModuleId : null;
      this.groupTargets = {};
      this.excluded = {};
      this.forced = {};
      this.filter = "all";
      this.visibleLimit = 80;
      this.groupLimit = 40;
      this.showGroupTargets = true;
      this.needsReconfirm = false;
      this.loading = false;
      this.localError = "";
    },
    closePreview() {
      this.requestSeq += 1;
      this.entries = null;
      this.sourceLabel = "";
      this.loading = false;
      this.localError = "";
      this.needsReconfirm = false;
      this.groupTargets = {};
      this.excluded = {};
      this.forced = {};
      this.targetModuleId = null;
      this.filter = "all";
    },
    acknowledgeReconfirm() {
      const validIds = new Set(
        this.modules.filter((mod) => mod && Number.isSafeInteger(mod.id)).map((mod) => mod.id),
      );
      if (this.targetModuleId != null && !validIds.has(this.targetModuleId)) this.targetModuleId = null;
      const next = {};
      for (const key of Object.keys(this.groupTargets)) {
        const choice = this.groupTargets[key];
        if (choice && choice.type === "existing" && validIds.has(choice.moduleId)) next[key] = { ...choice };
      }
      this.groupTargets = next;
      this.needsReconfirm = false;
    },
    confirmMerge() {
      if (!this.canConfirm || !this.plan) return false;
      this.$emit("merge", { modules: this.plan.modules, revision: this.revision });
      return true;
    },
    onSingleTargetChange(event) {
      const value = event && event.target ? event.target.value : "new";
      if (typeof value === "string" && value.startsWith("existing:")) {
        const id = Number(value.slice("existing:".length));
        this.targetModuleId =
          Number.isSafeInteger(id) && this.modules.some((mod) => mod && mod.id === id) ? id : null;
      } else {
        this.targetModuleId = null;
      }
    },
    moduleLabel(mod) {
      return this.moduleLabels.get(mod.id) || String(mod.title || "") || "未命名模块";
    },
    groupSelectValue(group) {
      return group.target.type === "existing" ? `existing:${group.target.moduleId}` : "new";
    },
    onGroupTargetChange(group, event) {
      const value = event && event.target ? event.target.value : "new";
      const next = { ...this.groupTargets };
      if (typeof value === "string" && value.startsWith("existing:")) {
        const id = Number(value.slice("existing:".length));
        if (Number.isSafeInteger(id) && this.modules.some((mod) => mod && mod.id === id)) {
          next[group.key] = { type: "existing", moduleId: id };
        } else {
          delete next[group.key];
        }
      } else {
        delete next[group.key];
      }
      this.groupTargets = next;
    },
    isChecked(item) {
      // 复选框只表示“最终会新增”：未强制保留的已存在/本批重复项不勾选。
      return item.valid && item.status === "add";
    },
    toggleEntry(item) {
      if (!item.valid) return;
      if (item.status === "add") {
        if (item.forced) {
          // 勾选中的“保留重复”行：取消勾选等于撤销保留，回到冲突行。
          const nextForced = { ...this.forced };
          delete nextForced[item.index];
          this.forced = nextForced;
        } else {
          const nextExcluded = { ...this.excluded, [item.index]: true };
          this.excluded = nextExcluded;
          if (this.forced[item.index]) {
            const nextForced = { ...this.forced };
            delete nextForced[item.index];
            this.forced = nextForced;
          }
        }
        return;
      }
      if (item.status === "existing" || item.status === "duplicate") {
        // 未勾选的冲突行：勾选就是明确“仍然添加”。
        this.forced = { ...this.forced, [item.index]: true };
        return;
      }
      if (item.status === "excluded") {
        const nextExcluded = { ...this.excluded };
        delete nextExcluded[item.index];
        this.excluded = nextExcluded;
        // 重新勾选时如果仍与更早的记录冲突，这一次勾选本身即明确保留。
        this.forced = { ...this.forced, [item.index]: true };
      }
    },
    canForce(item) {
      if (!item.valid || item.status === "excluded") return false;
      if (item.status === "existing" || item.status === "duplicate") return true;
      return item.status === "add" && item.forced;
    },
    toggleForce(item) {
      if (!this.canForce(item)) return;
      const next = { ...this.forced };
      if (next[item.index]) delete next[item.index];
      else next[item.index] = true;
      this.forced = next;
    },
    statusLabel(item) {
      switch (item.status) {
        case "existing":
          return "已存在";
        case "duplicate":
          return "本批重复";
        case "invalid":
          return "无效";
        case "excluded":
          return "已取消";
        default:
          return item.forced ? "待新增·保留重复" : "待新增";
      }
    },
    displayPath(item) {
      return item.folderLabel ? item.folderLabel : "根目录（导入的书签）";
    },
  },
  template: TEMPLATE,
};

export default BookmarkImport;
