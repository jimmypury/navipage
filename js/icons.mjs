import { iconNames } from "./icon-names.mjs";

const validNames = new Set(iconNames);
const commonIcons = [
  "fa-link", "fa-search", "fa-home", "fa-star", "fa-bookmark", "fa-globe",
  "fa-github", "fa-google", "fa-code", "fa-terminal", "fa-database", "fa-cloud",
  "fa-folder", "fa-book", "fa-newspaper-o", "fa-envelope", "fa-comments", "fa-user",
  "fa-picture-o", "fa-music", "fa-youtube-play", "fa-gamepad", "fa-shopping-cart", "fa-cog",
];
const batchSize = 60;
let catalogRequest;
let nextId = 0;

// The bundled allow-list remains authoritative if the optional metadata is missing or stale.
export function loadIconCatalog() {
  if (!catalogRequest) {
    catalogRequest = fetch(new URL("../assets/fa-4.7.json", import.meta.url))
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const catalog = await response.json();
        if (!iconNames.every(name => typeof catalog?.[name] === "string")) {
          throw new Error("Incomplete Font Awesome 4.7.0 catalog");
        }
        return Object.freeze(catalog);
      })
      .catch(error => {
        catalogRequest = null;
        throw error;
      });
  }
  return catalogRequest;
}

function normalize(value) {
  return value.normalize("NFKC").trim().toLowerCase();
}

export function filterIcons(query, catalog = {}, common = false) {
  const names = common ? commonIcons : iconNames;
  const text = normalize(query);
  if (!text) return names;
  const terms = text.split(/\s+/);
  const matches = names.filter(name => terms.every(term =>
    name.includes(term) || catalog[name]?.includes(term)));
  // An exact name should win over e.g. fa-address-book when entering "book".
  const exact = names.includes(text) ? text : `fa-${text}`;
  const index = matches.indexOf(exact);
  if (index > 0) matches.unshift(...matches.splice(index, 1));
  return matches;
}

export const IconPicker = {
  name: "IconPicker",
  props: {
    modelValue: { type: String, default: "" },
    defaultIcon: { type: String, default: "fa-link" },
  },
  emits: ["update:modelValue"],
  data() {
    return {
      panelId: `icon-picker-${++nextId}`,
      expanded: false,
      catalog: {},
      status: "idle",
      query: "",
      common: true,
      limit: batchSize,
      active: 0,
      inspected: "",
    };
  },
  computed: {
    current() {
      return validNames.has(this.modelValue) ? this.modelValue : this.defaultIcon;
    },
    results() {
      return filterIcons(this.query, this.catalog, this.common);
    },
    visible() {
      return this.results.slice(0, this.limit);
    },
    manual() {
      const name = normalize(this.query);
      return validNames.has(name) ? name : "";
    },
  },
  mounted() {
    // Escape still closes this panel first after Tab reaches the dialog footer.
    this.keyTarget = this.$el.closest('[role="dialog"]') || this.$el;
    this.keyTarget.addEventListener("keydown", this.escape);
  },
  beforeUnmount() {
    this.keyTarget.removeEventListener("keydown", this.escape);
  },
  methods: {
    async load() {
      this.status = "loading";
      try {
        this.catalog = await loadIconCatalog();
        this.status = "ready";
      } catch {
        this.status = "error";
      }
    },
    open() {
      this.query = "";
      this.expanded = true;
      this.reset(true);
      if (this.status === "idle" || this.status === "error") this.load();
      this.$nextTick(() => {
        this.$refs.search?.focus();
        this.$refs.panel?.scrollIntoView({ block: "nearest" });
      });
    },
    close() {
      this.expanded = false;
      this.$nextTick(() => this.$refs.trigger?.focus());
    },
    escape(event) {
      if (!this.expanded || event.key !== "Escape") return;
      event.stopPropagation();
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      this.close();
    },
    choose(name) {
      if (!validNames.has(name)) return;
      this.$emit("update:modelValue", name);
      this.close();
    },
    reset(common) {
      this.common = common;
      this.limit = batchSize;
      this.active = 0;
      this.inspected = "";
      if (this.$refs.grid) this.$refs.grid.scrollTop = 0;
    },
    focusIcon(index) {
      this.active = index;
      if (index >= this.limit) this.limit += batchSize;
      this.$nextTick(() => this.$refs.grid?.children[index]?.focus());
    },
    searchKey(event) {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Enter") {
        event.stopPropagation();
        event.preventDefault();
        if (this.query.trim()) this.choose(this.manual || this.visible[0]);
      } else if (this.visible.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        this.focusIcon(event.key === "ArrowDown" ? 0 : this.visible.length - 1);
      }
    },
    gridKey(event) {
      if (!event.key.startsWith("Arrow")) return;
      event.preventDefault();
      const columns = getComputedStyle(this.$refs.grid).gridTemplateColumns.split(" ").length;
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
      const target = this.active + step[event.key];
      if (target < 0 && event.key === "ArrowUp") this.$refs.search.focus();
      else if (target >= 0 && target < this.results.length) this.focusIcon(target);
    },
  },
  template: `
    <div class="icon-picker">
      <div class="icon-picker__summary">
        <i class="fa icon-picker__preview" :class="current" aria-hidden="true"></i>
        <span class="icon-picker__name" aria-live="polite">{{ current }}</span>
        <button type="button" class="icon-picker__trigger" ref="trigger" :aria-expanded="expanded"
          :aria-controls="expanded ? panelId : null" @click="expanded ? close() : open()">
          {{ expanded ? '收起' : '选择图标' }}
          <i class="fa" :class="expanded ? 'fa-angle-up' : 'fa-angle-down'" aria-hidden="true"></i>
        </button>
      </div>
      <div v-if="expanded" ref="panel" :id="panelId" class="icon-picker__panel">
        <div class="icon-picker__search">
          <i class="fa fa-search" aria-hidden="true"></i>
          <input type="search" ref="search" v-model="query" autocomplete="off" spellcheck="false"
            placeholder="搜索图标或输入类名" aria-label="搜索图标或输入类名" title="可输入中文关键词、github 或 fa-github"
            @input="reset(false)" @keydown="searchKey" />
          <button type="button" v-if="manual" @click="choose(manual)">使用</button>
        </div>
        <div class="icon-picker__tools">
          <button type="button" :aria-pressed="common" @click="reset(true)">常用</button>
          <button type="button" :aria-pressed="!common" @click="reset(false)">全部</button>
          <button type="button" class="icon-picker__restore" :title="defaultIcon" @click="choose(defaultIcon)">
            <i class="fa fa-undo" aria-hidden="true"></i> 恢复默认
          </button>
        </div>
        <div v-if="status === 'loading'" role="status">正在加载中文关键词…</div>
        <div v-else-if="status === 'error'" role="status">
          中文关键词加载失败，仍可浏览或手动输入图标类名。
          <button type="button" @click="load(); $refs.search.focus()">重试</button>
        </div>
        <div v-if="visible.length" ref="grid" class="icon-picker__grid" role="group" aria-label="图标列表"
          @keydown="gridKey" @mouseleave="inspected = ''">
          <button type="button" v-for="(name, index) in visible" :key="name" :title="name" :aria-label="name"
            :aria-pressed="name === current" :tabindex="index === active ? 0 : -1"
            @focus="active = index; inspected = name" @blur="inspected = ''" @mouseenter="inspected = name"
            @click="choose(name)">
            <i class="fa" :class="name" aria-hidden="true"></i>
          </button>
        </div>
        <div v-else-if="status !== 'loading'" class="icon-picker__empty">未找到匹配的图标，请换个关键词。</div>
        <div class="icon-picker__footer">
          <span role="status">{{ visible.length }} / {{ results.length }}</span>
          <span class="icon-picker__name">{{ inspected }}</span>
          <button type="button" v-if="visible.length < results.length" @click="focusIcon(visible.length)">加载更多</button>
        </div>
      </div>
    </div>
  `,
};
