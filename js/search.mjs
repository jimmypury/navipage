import { buildIndex, matchLinks, searchUrl } from "./search-index.mjs";
import { isWebUrl } from "./fields.mjs";
export { buildIndex, matchLinks, searchUrl };

function resultKey(result) {
  return `${result.moduleId}:${result.linkId}`;
}

// 统一搜索框：本地收藏索引/匹配/排序、网络搜索 URL 与 Vue 3 组件。
// 纯函数与组件定义都不访问 DOM 或网络，可在 Node 中直接导入测试。
// 组件使用内联模板，要求页面加载带编译器的 Vue 全局完整版。

// 设计文档 §4.1：默认先显示前 8 项及总数，方向键到达已展示末项时追加下一批。
const BATCH_SIZE = 8;

// 每个组件实例一个稳定的 ARIA ID 前缀（listbox / option 的 id 需要唯一）。
let instanceSeed = 0;

const TEMPLATE = `
<form class="unified-search-form" role="search" @submit.prevent="onSubmit">
  <div class="input-group input-lg">
    <span class="input-group-addon search-addon" aria-hidden="true">
      <i class="fa fa-search search-icon"></i>
    </span>
    <input
      ref="input"
      v-model="query"
      type="text"
      class="form-control input-lg search-input"
      role="combobox"
      aria-label="搜索网络或本地收藏"
      aria-autocomplete="list"
      aria-haspopup="listbox"
      :aria-expanded="showPanel ? 'true' : 'false'"
      :aria-controls="showPanel && matches.length ? listboxId : null"
      :aria-activedescendant="activeOptionId || null"
      :placeholder="placeholder"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      @focus="onFocus"
      @input="onInput"
      @keydown="onKeydown"
      @compositionstart="onCompositionStart"
      @compositionend="onCompositionEnd"
    />
  </div>

  <div v-if="showPanel" class="search-results-panel" @mousedown.prevent>
    <template v-if="showResults">
      <div v-if="matches.length" class="search-results-header">
        <span>本地收藏 · {{ matches.length }} 项</span>
        <span v-if="matches.length > visibleCount" class="search-results-count">已显示 {{ visibleMatches.length }} 项</span>
      </div>
      <p v-if="!matches.length" class="search-empty">{{ emptyText }}</p>
      <ul
        v-if="matches.length"
        :id="listboxId"
        ref="listbox"
        class="search-results-list"
        role="listbox"
        aria-label="本地收藏搜索结果"
      >
        <li
          v-for="(result, index) in visibleMatches"
          :id="optionId(index)"
          :key="result.order"
          class="search-result"
          :class="{ 'is-active': activeIndex === index }"
          role="option"
          :aria-selected="activeIndex === index ? 'true' : 'false'"
          :data-result-index="index"
          @click="onResultClick(index)"
        >
          <span class="search-result-main">
            <span class="search-result-title">{{ result.title || result.host }}</span>
            <span class="search-result-host">{{ result.host }}</span>
          </span>
          <span class="search-result-meta">
            <span class="search-result-module">{{ result.moduleTitle || '未命名模块' }}</span>
            <span v-if="result.aliases.length" class="search-result-aliases">别名 {{ result.aliases.join('、') }}</span>
          </span>
        </li>
      </ul>
      <button v-if="visibleCount < matches.length" type="button" class="search-more" @click="showMore">
        显示更多（还有 {{ matches.length - visibleCount }} 项）
      </button>
    </template>

    <div v-if="notice" class="search-notice">{{ notice }}</div>

    <div class="search-results-footer">
      <span class="search-hints">
        <span v-if="activeResult">Enter 打开所选收藏</span>
        <span v-else-if="engine && engine.name">Enter 用 {{ engine.name }} 搜索</span>
        <span v-else>尚未配置搜索引擎</span>
        <span v-if="matches.length" class="search-hint-extra">↑↓ 选择收藏 · Esc 收起</span>
      </span>
      <button v-if="!engine" type="button" class="search-add-engine" @click="onAddEngine">添加搜索引擎</button>
    </div>
  </div>

  <div class="search-sr-only" role="status" aria-live="polite">{{ liveMessage }}</div>
</form>`;

export const LocalSearch = {
  name: "LocalSearch",
  props: {
    modules: { type: Array, default: () => [] },
    engine: { type: Object, default: null },
    disabled: { type: Boolean, default: false },
  },
  emits: ["add-engine"],
  template: TEMPLATE,

  data() {
    instanceSeed += 1;
    return {
      instanceId: instanceSeed,
      query: "",
      committedQuery: "",
      composing: false,
      // 组合输入确认回车后可能触发一次 form submit：只吞掉这一次，
      // 下一次独立回车（keydown 先清除标记）仍正常处理。
      pendingSubmitGuard: false,
      isOpen: false,
      notice: "",
      activeIndex: -1,
      activeKey: "",
      visibleCount: BATCH_SIZE,
    };
  },

  computed: {
    index() {
      return buildIndex(this.modules);
    },
    engineId() {
      return this.engine && this.engine.id != null ? this.engine.id : null;
    },
    matches() {
      return matchLinks(this.index, this.committedQuery);
    },
    visibleMatches() {
      return this.matches.slice(0, this.visibleCount);
    },
    listboxId() {
      return `local-search-${this.instanceId}-listbox`;
    },
    activeOptionId() {
      if (this.activeIndex < 0 || this.activeIndex >= this.visibleMatches.length) return "";
      return this.optionId(this.activeIndex);
    },
    activeResult() {
      if (this.activeIndex < 0) return null;
      const result = this.matches[this.activeIndex];
      if (!result) return null;
      // 用复合 ID 再核实，避免列表变更后误开旧选择。
      if (resultKey(result) !== this.activeKey) return null;
      if (this.activeIndex >= this.visibleCount) return null;
      return result;
    },
    showPanel() {
      if (this.disabled) return false;
      if (this.notice) return true;
      return this.isOpen && this.committedQuery.trim() !== "";
    },
    showResults() {
      return this.committedQuery.trim() !== "";
    },
    placeholder() {
      if (this.engine && this.engine.name) {
        return `搜索网络或本地收藏，Enter 用 ${this.engine.name} 搜索`;
      }
      return "搜索网络或本地收藏";
    },
    emptyText() {
      if (this.engine && this.engine.name) {
        return `没有匹配的本地收藏，按 Enter 用 ${this.engine.name} 搜索`;
      }
      return "没有匹配的本地收藏，尚未配置搜索引擎";
    },
    liveMessage() {
      if (this.disabled) return "";
      if (this.notice) return this.notice;
      if (!this.showPanel) return "";
      if (!this.matches.length) return "没有匹配的本地收藏";
      return `本地收藏 ${this.matches.length} 项`;
    },
  },

  watch: {
    // 链接、别名、模块标题或顺序变化后重建了索引：主动取消旧选择并恢复首批。
    index() {
      this.resetActiveAndBatch();
    },
    engineId() {
      this.close();
    },
    disabled(value) {
      if (value) this.close();
    },
  },

  mounted() {
    // 窗口冒泡阶段监听，便于其它控件先用 preventDefault 表示“不转交按键”。
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("keydown", this.onGlobalKeydown);
    }
    // 点击外部关闭建议。不监听输入框失焦，避免移动端点击结果时建议先消失。
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("mousedown", this.onDocumentPointerDown, true);
      document.addEventListener("touchstart", this.onDocumentPointerDown, true);
    }
  },

  beforeUnmount() {
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("keydown", this.onGlobalKeydown);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("mousedown", this.onDocumentPointerDown, true);
      document.removeEventListener("touchstart", this.onDocumentPointerDown, true);
    }
  },

  methods: {
    optionId(index) {
      return `${this.listboxId}-option-${index}`;
    },

    // ---------- 输入与组合输入 ----------

    onFocus(event) {
      this.pendingSubmitGuard = false;
      if (event && event.target && typeof event.target.select === "function") {
        event.target.select();
      }
      if (this.disabled) return;
      if (this.committedQuery.trim() === "") return;
      this.notice = "";
      this.resetActiveAndBatch();
      this.isOpen = true;
    },

    onInput(event) {
      // Vue 的 v-model 在组合输入期间不会提交文本，这里同样等待 compositionend。
      if (this.composing) return;
      const value = event && event.target ? event.target.value : this.query;
      this.applyQuery(value);
    },

    applyQuery(value) {
      this.query = value;
      this.committedQuery = value;
      this.notice = "";
      this.activeIndex = -1;
      this.activeKey = "";
      this.visibleCount = BATCH_SIZE;
      this.isOpen = !this.disabled && value.trim() !== "";
      this.resetListScroll();
    },

    onCompositionStart() {
      this.composing = true;
    },

    onCompositionEnd(event) {
      this.composing = false;
      // 确认键（回车）可能让浏览器在 compositionend 之后补发一次 submit。
      // 这里先设防；下一次独立回车会先触发 keydown 并清除该标记。
      this.pendingSubmitGuard = true;
      const value = event && event.target ? event.target.value : this.query;
      this.applyQuery(value);
    },

    // ---------- 键盘 ----------

    onKeydown(event) {
      const key = event.key;
      if (this.composing || event.isComposing || event.keyCode === 229) {
        // 不接管组合输入期间的按键。若确认键是回车，记录一次提交保护，
        // 即使浏览器在 compositionend 之后补发 submit，也只上屏不导航。
        if (key === "Enter") this.pendingSubmitGuard = true;
        return;
      }
      this.pendingSubmitGuard = false;

      if (key === "ArrowDown" || key === "ArrowUp") {
        if (this.disabled) return;
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (this.committedQuery.trim() === "" || !this.matches.length) return;
        event.preventDefault();
        if (!this.isOpen) {
          this.isOpen = true;
          this.resetListScroll();
        }
        this.moveActive(key === "ArrowDown" ? 1 : -1);
        return;
      }

      if (key === "Escape") {
        if (this.showPanel || this.activeIndex >= 0) {
          event.preventDefault();
          this.close();
        }
        return;
      }

      if (key === "Tab") {
        // 不阻止焦点移动，只收起建议。
        this.close();
      }
      // Enter 交给表单唯一的 submit 入口处理。
    },

    onSubmit() {
      if (this.composing) return;
      if (this.pendingSubmitGuard) {
        this.pendingSubmitGuard = false;
        return;
      }

      if (!this.disabled) {
        const active = this.activeResult;
        if (active) {
          this.activateResult(active);
          return;
        }
      }

      const query = this.query.trim();
      if (!this.engine) {
        // 没有引擎时本地搜索仍可用，但直接回车只给出提示与添加入口。
        if (!this.disabled) this.notice = "尚未配置搜索引擎";
        return;
      }

      const url = searchUrl(this.engine, query);
      if (url) {
        this.close();
        this.navigate(url);
        return;
      }
      if (query && !this.disabled) {
        this.notice = "搜索引擎配置无效，请检查设置";
      }
    },

    onGlobalKeydown(event) {
      if (this.disabled) return;
      if (event.defaultPrevented) return;
      if (this.composing || event.isComposing || event.keyCode === 229) return;
      if (typeof event.key !== "string") return;

      const input = this.$refs && this.$refs.input;
      const target = event.target;
      const selectAll = (event.ctrlKey || event.metaKey) && !event.altKey
        && event.key.toLowerCase() === "k";

      if (input && target === input) {
        // 搜索框内 "/" 按字面输入；Ctrl/⌘+K 选中已有文字。
        if (selectAll) {
          event.preventDefault();
          this.focusAndSelect();
        }
        return;
      }

      if (isEditableTarget(target)) return;
      if (isInsideModal(target)) return;

      if (selectAll) {
        event.preventDefault();
        this.focusAndSelect();
        return;
      }
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        this.focusAndSelect();
      }
    },

    focusAndSelect() {
      const input = this.$refs && this.$refs.input;
      if (!input) return;
      if (typeof input.focus === "function") input.focus();
      if (typeof input.select === "function") input.select();
      this.pendingSubmitGuard = false;
      this.close();
      if (!this.disabled && this.committedQuery.trim() !== "") {
        this.isOpen = true;
        this.resetListScroll();
      }
    },

    onDocumentPointerDown(event) {
      if (this.disabled) return;
      if (this.activeIndex < 0 && !this.showPanel) return;
      const root = this.$el;
      const target = event && event.target;
      if (root && typeof root.contains === "function" && target && root.contains(target)) return;
      this.close();
    },

    // ---------- 选择与批次 ----------

    moveActive(direction) {
      const total = this.matches.length;
      if (!total) return;
      if (this.activeIndex < 0 || this.activeIndex >= total) {
        this.setActive(direction > 0 ? 0 : total - 1);
        return;
      }
      this.setActive((this.activeIndex + direction + total) % total);
    },

    setActive(index) {
      const result = this.matches[index];
      if (!result) return;
      this.activeIndex = index;
      this.activeKey = resultKey(result);
      this.growBatch(index);
      this.$nextTick(() => this.scrollActiveIntoView());
    },

    growBatch(index) {
      const total = this.matches.length;
      if (index + 1 > this.visibleCount) {
        this.visibleCount = Math.min(total, Math.ceil((index + 1) / BATCH_SIZE) * BATCH_SIZE);
      }
      // 到达已展示末项时自动追加下一批。
      if (index >= this.visibleCount - 1 && this.visibleCount < total) {
        this.visibleCount = Math.min(total, this.visibleCount + BATCH_SIZE);
      }
    },

    scrollActiveIntoView() {
      const list = this.$refs && this.$refs.listbox;
      if (!list || typeof list.querySelector !== "function") return;
      const option = list.querySelector(`[data-result-index="${this.activeIndex}"]`);
      if (option && typeof option.scrollIntoView === "function") {
        option.scrollIntoView({ block: "nearest" });
      }
    },

    resetActiveAndBatch() {
      this.activeIndex = -1;
      this.activeKey = "";
      this.visibleCount = BATCH_SIZE;
      this.resetListScroll();
    },

    resetListScroll() {
      this.$nextTick(() => {
        const list = this.$refs && this.$refs.listbox;
        if (list) list.scrollTop = 0;
      });
    },

    showMore() {
      if (this.disabled) return;
      this.visibleCount = Math.min(this.matches.length, this.visibleCount + BATCH_SIZE);
    },

    onResultClick(index) {
      if (this.disabled || this.composing || !this.showPanel) return;
      const result = this.matches[index];
      if (!result) return;
      this.activateResult(result);
    },

    activateResult(result) {
      if (!result || !result.url) return;
      this.close();
      this.openBookmark(result.url);
    },

    // ---------- 关闭与外部动作 ----------

    close() {
      this.isOpen = false;
      this.notice = "";
      this.activeIndex = -1;
      this.activeKey = "";
      this.visibleCount = BATCH_SIZE;
      this.resetListScroll();
    },

    onAddEngine() {
      this.close();
      this.$emit("add-engine");
    },

    openBookmark(url) {
      if (!isWebUrl(url)) return;
      if (typeof window === "undefined" || typeof window.open !== "function") return;
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (opened) {
        try {
          opened.opener = null;
        } catch {
          // 跨来源窗口可能不允许改写 opener；noopener 已声明。
        }
      }
    },

    navigate(url) {
      if (!isWebUrl(url)) return;
      if (typeof window === "undefined" || !window.location) return;
      if (typeof window.location.assign === "function") {
        window.location.assign(url);
      } else {
        window.location.href = url;
      }
    },
  },
};

function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  if (target.isContentEditable) return true;
  const tag = typeof target.tagName === "string" ? target.tagName.toLowerCase() : "";
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (typeof target.closest === "function") {
    if (target.closest("input, textarea, select")) return true;
    if (target.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]')) {
      return true;
    }
  }
  return false;
}

function isInsideModal(target) {
  if (!target || typeof target.closest !== "function") return false;
  return Boolean(target.closest('.modal, [role="dialog"], [aria-modal="true"], dialog[open]'));
}
