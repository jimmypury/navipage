import { detectImageMime, isImageDataUrl, isWebUrl } from "./config.mjs";

const colors = {
  light: { "--page": "#FFFFFF", "--surface": "#FFFFFF", "--text": "#182230", "--muted": "#475569", "--accent": "#1559B7" },
  dark: { "--page": "#10151D", "--surface": "#1B2431", "--text": "#F2F5FA", "--muted": "#B5C2D5", "--accent": "#8CBBFF" },
};

export function watchSystemTheme(callback) {
  let query;
  try {
    query = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
  } catch {
    // 受限环境可能禁止读取媒体查询。仅改变本次渲染，不改用户偏好。
  }
  callback(Boolean(query?.matches));
  const change = event => callback(Boolean(event.matches));
  if (query?.addEventListener) {
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }
  query?.addListener?.(change);
  return () => query?.removeListener?.(change);
}

export function backgroundFields(state = {}) {
  return {
    bgFollowTheme: state.bgFollowTheme ?? false,
    bgColor: state.bgColor ?? "#46a3ff",
    bgImageUrl: state.bgImageUrl ?? "",
    bgImageData: state.bgImageData ?? "",
    bgOpacity: state.bgOpacity ?? 0.5,
    bgBlur: state.bgBlur ?? 0,
    bgOverlayColor: state.bgOverlayColor ?? "#000000",
    bgOverlayOpacity: state.bgOverlayOpacity ?? 0,
  };
}

export function resolveAppearance(settings = {}, systemDark = false) {
  const dark = settings.theme === "dark" || (settings.theme === "system" && systemDark);
  const theme = dark ? "dark" : "light";
  const bg = backgroundFields(settings);
  const source = bg.bgImageData || bg.bgImageUrl;
  const blur = source ? bg.bgBlur : 0;
  const follow = bg.bgFollowTheme && !source;
  return {
    theme,
    variables: { ...colors[theme] },
    background: {
      source,
      base: {
        backgroundColor: follow ? (dark ? "#000000" : "#FFFFFF") : bg.bgColor,
        opacity: source || follow ? 1 : bg.bgOpacity,
      },
      image: { opacity: bg.bgOpacity, filter: blur ? `blur(${blur}px)` : "none", inset: `${-3 * blur}px` },
      overlay: { backgroundColor: bg.bgOverlayColor, opacity: source ? bg.bgOverlayOpacity : 0 },
    },
  };
}

export const BackgroundLayer = {
  props: { settings: { type: Object, required: true }, theme: String },
  emits: ["error", "load"],
  computed: {
    layers() { return resolveAppearance({ ...this.settings, theme: this.theme }).background; },
  },
  // 来源决定图片模式。即使加载失败，也保留实色底和遮罩，隐藏损坏图标。
  template: `
    <div class="background-layer" aria-hidden="true">
      <div :style="layers.base"></div>
      <template v-if="layers.source">
        <div :style="layers.image">
          <img :key="layers.source" alt="" referrerpolicy="no-referrer" :src="layers.source"
            @load="$event.target.style.visibility = 'visible'; $emit('load')" @error="$emit('error')" />
        </div>
        <div :style="layers.overlay"></div>
      </template>
    </div>`,
};

async function decodeImage(source, signal) {
  if (typeof Image === "undefined") throw new Error("当前环境无法解码图片。");
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  const cancel = () => image.removeAttribute("src");
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    image.src = source;
    await image.decode();
    if (image.naturalWidth && image.naturalHeight) return image;
  } catch {
    // 不把请求地址、本地图片数据或浏览器内部异常写入提示。
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  throw new Error(isWebUrl(source) ? "图片加载失败，请检查网址或更换图片。" : "图片加载失败，请选择可以正常打开的图片。");
}

// 只校验配置里的本地数据。预览导入文件时不请求其中的远程资源。
export async function validateImageData(data) {
  if (data === "") return;
  if (!isImageDataUrl(data)) throw new Error("本地背景必须是 PNG、JPEG 或 WebP 的 Base64 图片数据。");
  await decodeImage(data);
}

const maxSide = 2560;
const maxBytes = 10 * 1024 * 1024;

async function loadLocalImage(file, signal) {
  if (file.size > maxBytes) throw new Error("原图超过 10 MiB，请压缩后重新选择。");
  // 部分文件选择器不提供 MIME，以文件头识别格式。
  const type = detectImageMime(await file.slice(0, 12).arrayBuffer());
  if (!type || (file.type && type !== file.type)) {
    throw new Error("图片格式无效，请选择 PNG、JPEG 或 WebP 图片。");
  }
  if (signal.aborted) return;
  const url = URL.createObjectURL(file);
  try {
    return { image: await decodeImage(url, signal), type };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function encodeImage(image, type) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  // 只保留像素，避免把定位等原图元数据写入配置和备份。
  const data = canvas.toDataURL(type, 0.9);
  if (data === "data:,") throw new Error("无法处理这张图片，请换一张较小的图片。");
  return data;
}

function sameBackground(a, b) {
  return Object.keys(a).every(key => a[key] === b[key]);
}

export const BackgroundEditor = {
  components: { BackgroundLayer },
  props: { settings: { type: Object, required: true }, theme: String },
  emits: ["preview", "apply"],
  expose: ["dirty", "canApply", "reset", "apply"],
  data() {
    return {
      draft: backgroundFields(this.settings),
      url: this.settings.bgImageUrl ?? "",
      request: null,
      resizeFile: null,
      error: "",
      previewFailed: false,
    };
  },
  computed: {
    saved() { return backgroundFields(this.settings); },
    hasImage() { return Boolean(this.draft.bgImageUrl || this.draft.bgImageData); },
    pending() { return Boolean(this.request || this.resizeFile || this.error || this.url !== this.draft.bgImageUrl); },
    changed() { return !sameBackground(this.saved, this.draft); },
    dirty() { return this.pending || this.changed; },
    canApply() { return this.changed && !this.pending; },
    imageSize() {
      const bytes = this.draft.bgImageData.length;
      return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MiB` : `${Math.ceil(bytes / 1024)} KiB`;
    },
  },
  watch: {
    saved(next, previous) {
      if (!sameBackground(next, previous)) this.reset();
    },
  },
  beforeUnmount() {
    this.cancelCandidate();
    if (this.changed) this.$emit("preview", null);
  },
  methods: {
    update(fields) {
      Object.assign(this.draft, fields);
      this.$emit("preview", this.changed ? backgroundFields(this.draft) : null);
    },
    cancelCandidate() {
      this.request?.abort();
      this.request = null;
      this.resizeFile = null;
      this.error = "";
      this.url = this.draft.bgImageUrl;
      if (this.$refs.file) this.$refs.file.value = "";
    },
    reset() {
      this.draft = backgroundFields(this.settings);
      this.cancelCandidate();
      this.$emit("preview", null);
    },
    apply() {
      if (!this.canApply) return false;
      // 父组件持久化成功后才重置。写入失败时保留草稿和有效预览。
      this.$emit("apply", backgroundFields(this.draft));
      return true;
    },
    removeImage() {
      this.cancelCandidate();
      this.url = "";
      this.previewFailed = false;
      this.update({ bgImageUrl: "", bgImageData: "" });
    },
    editUrl(value) {
      this.cancelCandidate();
      this.url = value;
    },
    async previewImage(file, allowResize = false) {
      const url = this.url.trim();
      this.cancelCandidate();
      if (!file) this.url = url;
      // 每次创建独立任务，撤销、移除、关闭及后来选图都会使旧任务失效。
      const request = new AbortController();
      this.request = request;
      try {
        let data = "";
        if (file) {
          const local = await loadLocalImage(file, request.signal);
          if (request.signal.aborted) return;
          const { image, type } = local;
          if (!allowResize && Math.max(image.naturalWidth, image.naturalHeight) > maxSide) {
            this.resizeFile = file;
            return;
          }
          data = encodeImage(image, type);
        } else {
          if (!isWebUrl(url)) throw new Error("请填写以 https:// 或 http:// 开头、不含账号密码的图片网址。");
          await decodeImage(url, request.signal);
          if (request.signal.aborted) return;
        }
        this.url = file ? "" : url;
        this.update({ bgImageUrl: this.url, bgImageData: data });
      } catch (error) {
        if (!request.signal.aborted) this.error = error instanceof DOMException ? "无法读取图片，请重新选择。" : error.message;
      } finally {
        if (!request.signal.aborted) this.request = null;
      }
    },
  },
  template: `
    <section class="bg-editor" aria-label="背景设置">
      <div class="bg-summary">
        <background-layer :settings="draft" :theme="theme" @error="previewFailed = true" @load="previewFailed = false"></background-layer>
        <div aria-live="polite" aria-atomic="true">
          <strong>{{ draft.bgImageData ? '本地图片' : hasImage ? '网络图片' : '纯色背景' }}</strong>
          <p v-if="hasImage && previewFailed">图片暂时无法显示，已保留底色和遮罩。</p>
          <p v-else-if="draft.bgImageData">编码后约 {{ imageSize }}，将随配置保存和导出。</p>
          <p v-else>{{ hasImage ? '图片下方保留实色底。' : '添加图片后可调整模糊和遮罩。' }}</p>
        </div>
        <button v-if="hasImage || pending" type="button" class="btn btn-default" @click="removeImage">移除图片</button>
      </div>

      <div>
        <label for="bg-image-url">图片网址</label>
        <div class="bg-buttons">
          <input id="bg-image-url" type="url" class="form-control" :value="url" placeholder="https://…"
            autocomplete="off" spellcheck="false" aria-describedby="bg-remote-hint"
            @input="editUrl($event.target.value)" @keydown.enter="!$event.isComposing && !request && url.trim() && previewImage()" />
          <button type="button" class="btn btn-default" :disabled="!url.trim() || !!request" @click="previewImage()">预览图片</button>
        </div>
        <p id="bg-remote-hint">预览和显示网络图片时，浏览器会访问图片所在的网站。</p>
      </div>
      <div>
        <div class="bg-buttons bg-local">
          <input type="file" ref="file" hidden accept="image/png,image/jpeg,image/webp"
            @change="$event.target.files[0] && previewImage($event.target.files[0])" />
          <button type="button" class="btn btn-default" aria-describedby="bg-file-hint" @click="$refs.file.click()">
            <i class="fa fa-folder-open-o" aria-hidden="true"></i> 选择本地图片
          </button>
          <p id="bg-file-hint">PNG、JPEG 或 WebP，最大 10 MiB。仅保留静态画面。</p>
        </div>
        <div role="status" aria-live="polite" aria-atomic="true">
          <div v-if="pending" class="bg-buttons bg-status">
            <span v-if="request">正在加载图片…</span>
            <span v-else-if="error" class="bg-error"><i class="fa fa-exclamation-circle" aria-hidden="true"></i> {{ error }}</span>
            <span v-else-if="resizeFile">图片最长边超过 2560 px，请缩放或换图。</span>
            <span v-else>{{ url.trim() ? '请先预览新网址，确认图片可以加载。' : '如需改用纯色，请移除图片。' }}</span>
            <button v-if="resizeFile" type="button" class="btn btn-default" @click="previewImage(resizeFile, true)">缩放至 2560 px</button>
            <button type="button" class="btn btn-default" @click="cancelCandidate">撤销候选</button>
          </div>
        </div>
      </div>

      <label v-if="!hasImage">
        <input type="checkbox" :checked="draft.bgFollowTheme" @change="update({ bgFollowTheme: $event.target.checked })" />
        纯色背景跟随主题（浅色纯白，深色纯黑）
      </label>
      <div v-if="hasImage || !draft.bgFollowTheme" class="bg-adjustments">
        <label class="bg-color">背景颜色
          <span><input type="color" aria-label="背景颜色" :value="draft.bgColor" @input="update({ bgColor: $event.target.value })" />{{ draft.bgColor.toUpperCase() }}</span>
        </label>
        <label>{{ hasImage ? '图片不透明度' : '纯色不透明度' }}
          <span aria-hidden="true">{{ Math.round(draft.bgOpacity * 100) }}%</span>
          <input type="range" min="0" max="100" step="1" :value="Math.round(draft.bgOpacity * 100)"
            :aria-valuetext="Math.round(draft.bgOpacity * 100) + '%'"
            @input="update({ bgOpacity: $event.target.valueAsNumber / 100 })" />
        </label>
        <template v-if="hasImage">
          <label class="bg-color">遮罩颜色
            <span><input type="color" aria-label="遮罩颜色" :value="draft.bgOverlayColor" @input="update({ bgOverlayColor: $event.target.value })" />{{ draft.bgOverlayColor.toUpperCase() }}</span>
          </label>
          <label>遮罩强度
            <span aria-hidden="true">{{ Math.round(draft.bgOverlayOpacity * 100) }}%</span>
            <input type="range" min="0" max="100" step="1" :value="Math.round(draft.bgOverlayOpacity * 100)"
              :aria-valuetext="Math.round(draft.bgOverlayOpacity * 100) + '%'"
              @input="update({ bgOverlayOpacity: $event.target.valueAsNumber / 100 })" />
          </label>
          <label class="bg-blur">图片模糊
            <span aria-hidden="true">{{ draft.bgBlur }} px</span>
            <input type="range" min="0" max="24" step="1" :value="draft.bgBlur" :aria-valuetext="draft.bgBlur + ' 像素'"
              @input="update({ bgBlur: $event.target.valueAsNumber })" />
          </label>
        </template>
      </div>
      <div class="bg-buttons bg-actions">
        <button type="button" class="btn btn-default" :disabled="!dirty" @click="reset">放弃修改</button>
        <button type="button" class="btn btn-primary" :disabled="!canApply" @click="apply">应用背景</button>
      </div>
    </section>`,
};
