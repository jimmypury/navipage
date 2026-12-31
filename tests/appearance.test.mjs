import test from "node:test";
import assert from "node:assert/strict";
import {
  BackgroundEditor, backgroundFields, resolveAppearance, validateImageData, watchSystemTheme,
} from "../js/appearance.mjs";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const remote = "https://example.org/original.png";

function stub(t, key, value) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  });
}

function images(t) {
  const requests = [];
  stub(t, "Image", class {
    naturalWidth = 1;
    naturalHeight = 1;
    decode() {
      const deferred = Promise.withResolvers();
      requests.push({ image: this, ...deferred });
      return deferred.promise;
    }
    removeAttribute(key) { delete this[key]; }
  });
  return requests;
}

function editor(settings = {}) {
  const host = {
    settings: Object.freeze(backgroundFields(settings)),
    events: [],
    $refs: { file: { value: "" } },
    $emit(event, payload) { this.events.push([event, payload]); },
  };
  Object.assign(host, BackgroundEditor.data.call(host), BackgroundEditor.methods);
  for (const [key, get] of Object.entries(BackgroundEditor.computed)) {
    Object.defineProperty(host, key, { get });
  }
  return host;
}

test("T05 系统主题立即通知，监听变化并可注销，手动主题始终优先", t => {
  const query = new EventTarget();
  query.matches = true;
  stub(t, "matchMedia", value => {
    assert.equal(value, "(prefers-color-scheme: dark)");
    return query;
  });
  const values = [];
  const stop = watchSystemTheme(dark => values.push(dark));
  query.dispatchEvent(Object.assign(new Event("change"), { matches: false }));
  stop();
  query.dispatchEvent(Object.assign(new Event("change"), { matches: true }));
  assert.deepEqual(values, [true, false]);
  const settings = Object.freeze({ theme: "system" });
  assert.equal(resolveAppearance(settings, true).theme, "dark");
  assert.equal(resolveAppearance(settings, false).theme, "light");
  assert.equal(resolveAppearance({ theme: "dark" }, false).variables["--page"], "#10151D");
  assert.equal(resolveAppearance({ theme: "light" }, true).theme, "light");
});

test("T05 媒体查询不可用时按浅色显示，兼容旧式监听器", t => {
  let listener;
  const values = [];
  const notify = dark => values.push(dark);
  stub(t, "matchMedia", () => { throw new Error("denied"); });
  watchSystemTheme(notify)();
  stub(t, "matchMedia", () => ({
    matches: true,
    addListener(fn) { listener = fn; },
    removeListener(fn) { assert.equal(listener, fn); listener = null; },
  }));
  const stop = watchSystemTheme(notify);
  listener({ matches: false });
  stop();
  assert.equal(listener, null);
  assert.deepEqual(values, [false, true, false]);
});

test("T08 纯色保留零值，图片仅改变图片层透明度，失效网址仍有实色底和独立遮罩", () => {
  for (const bgOpacity of [0, 0.5, 1]) {
    const settings = { bgColor: "#ffffff", bgBlur: 24, bgOverlayOpacity: 0.5, bgOpacity };
    const solid = resolveAppearance(settings).background;
    assert.equal(solid.base.opacity, bgOpacity);
    assert.equal(solid.overlay.opacity, 0);
    assert.equal(solid.image.filter, "none");
    for (const source of [{ bgImageUrl: remote }, { bgImageData: png }]) {
      const layers = resolveAppearance({ ...settings, ...source }).background;
      assert.equal(layers.source, source.bgImageUrl || source.bgImageData);
      assert.deepEqual(layers.base, { backgroundColor: "#ffffff", opacity: 1 });
      assert.deepEqual(layers.image, { opacity: bgOpacity, filter: "blur(24px)", inset: "-72px" });
      assert.deepEqual(layers.overlay, { backgroundColor: "#000000", opacity: 0.5 });
    }
  }
});

test("自动背景随主题使用纯白或纯黑，图片和自定义纯色仍可独立设置", () => {
  const settings = { bgFollowTheme: true, bgColor: "#805020", bgOpacity: 0.35 };
  for (const [theme, dark, backgroundColor] of [
    ["light", true, "#FFFFFF"], ["dark", false, "#000000"],
    ["system", true, "#000000"], ["system", false, "#FFFFFF"],
  ]) {
    const { base } = resolveAppearance({ ...settings, theme }, dark).background;
    assert.deepEqual(base, { backgroundColor, opacity: 1 });
  }
  const image = resolveAppearance({ ...settings, theme: "dark", bgImageUrl: remote }).background;
  assert.equal(image.image.opacity, 0.35);
  assert.equal(image.base.backgroundColor, "#805020");
  const custom = resolveAppearance({ ...settings, bgFollowTheme: false, theme: "dark" }).background;
  assert.deepEqual(custom.base, { backgroundColor: "#805020", opacity: 0.35 });
});

test("T09/T13 预览仅含背景字段，提交发出快照，失败保留草稿，重置撤销预览", () => {
  const host = editor({ theme: "system", modules: [], bgImageUrl: remote });
  assert.deepEqual(Object.keys(host.settings), ["bgFollowTheme", "bgColor", "bgImageUrl", "bgImageData", "bgOpacity", "bgBlur", "bgOverlayColor", "bgOverlayOpacity"]);
  assert.equal(host.dirty, false);
  host.update({ bgOpacity: 0, bgBlur: 5 });
  const expected = { ...host.settings, bgOpacity: 0, bgBlur: 5 };
  assert.deepEqual(host.events, [["preview", expected]]);
  assert.equal(host.apply(), true);
  assert.equal(host.dirty, true);
  host.removeImage();
  assert.deepEqual(host.events[1], ["apply", expected]);
  assert.equal(host.draft.bgOpacity, 0);
  assert.equal(host.draft.bgImageData, "");
  assert.equal(host.draft.bgImageUrl, "");
  host.reset();
  assert.equal(host.url, remote);
  assert.equal(host.dirty, false);
  assert.deepEqual(host.events.at(-1), ["preview", null]);
  assert.equal(host.apply(), false);
});

test("T09 错误、加载中或尚未预览的网址不可提交，撤销后回到上次有效草稿", async t => {
  const requests = images(t);
  const host = editor({ bgImageData: png });
  host.update({ bgOpacity: 0.2 });
  host.editUrl("https://user:password@example.org/p.png");
  assert.equal(host.apply(), false);
  await host.previewImage();
  assert.equal(requests.length, 0);
  assert.match(host.error, /网址/);
  host.editUrl(remote);
  const loading = host.previewImage();
  assert.equal(host.apply(), false);
  requests[0].reject(new Error("private error"));
  await loading;
  assert.match(host.error, /加载失败/);
  assert.equal(host.apply(), false);
  assert.equal(host.events.length, 1);
  host.cancelCandidate();
  assert.equal(host.draft.bgImageData, png);
  assert.equal(host.draft.bgOpacity, 0.2);
  assert.equal(host.canApply, true);
});

test("T09 新网址成功才清空本地图，旧请求、移除、重置和卸载均阻止晚到结果", async t => {
  const requests = images(t);
  const host = editor({ bgImageData: png });
  host.editUrl(remote);
  const slow = host.previewImage();
  host.editUrl(`${remote}?new`);
  const fast = host.previewImage();
  assert.equal(host.draft.bgImageData, png);
  requests[1].resolve();
  await fast;
  requests[0].resolve();
  await slow;
  assert.equal(host.draft.bgImageUrl, `${remote}?new`);
  assert.equal(host.draft.bgImageData, "");
  for (const cancel of [host.removeImage, host.reset, BackgroundEditor.beforeUnmount]) {
    host.editUrl(remote);
    const task = host.previewImage();
    cancel.call(host);
    const count = host.events.length;
    assert.equal(requests.at(-1).image.src, undefined);
    requests.at(-1).resolve();
    await task;
    assert.equal(host.events.length, count);
    assert.equal(host.draft.bgImageUrl, "");
  }
});

test("T09 本地上传检查大小和格式，超长边先征求缩放，释放临时地址并可重选同一文件", async t => {
  const host = editor({ bgImageUrl: remote });
  await host.previewImage({ size: 10 * 1024 * 1024 + 1 });
  assert.match(host.error, /10 MiB/);
  await host.previewImage(new File(["abc"], "bad.png", { type: "image/png" }));
  assert.match(host.error, /格式/);
  const file = new File([Buffer.from(png.split(",")[1], "base64")], "red.png", { type: "image/png" });
  const release = t.mock.method(URL, "revokeObjectURL");
  stub(t, "Image", class {
    naturalWidth = 4800;
    naturalHeight = 2400;
    async decode() {}
  });
  const canvas = { getContext: () => ({ drawImage() {} }), toDataURL: () => png };
  stub(t, "document", { createElement: () => canvas });
  host.$refs.file.value = "red.png";
  await host.previewImage(file);
  assert.equal(host.$refs.file.value, "");
  assert.equal(host.resizeFile, file);
  assert.equal(host.apply(), false);
  assert.equal(host.draft.bgImageUrl, remote);
  await host.previewImage(host.resizeFile, true);
  assert.deepEqual([canvas.width, canvas.height], [2560, 1280]);
  assert.equal(host.draft.bgImageData, png);
  assert.equal(host.draft.bgImageUrl, "");
  assert.equal(host.canApply, true);
  host.removeImage();
  await host.previewImage(file);
  assert.equal(host.resizeFile, file);
  assert.equal(release.mock.callCount(), 3);
});

test("T09 文件没有 MIME 时按签名识别，解码失败释放对象地址且不覆盖原图", async t => {
  const host = editor({ bgImageUrl: remote });
  const file = new File([Buffer.from(png.split(",")[1], "base64")], "red.png");
  const release = t.mock.method(URL, "revokeObjectURL");
  stub(t, "Image", class { async decode() { throw new Error("broken image"); } });
  await host.previewImage(file);
  assert.match(host.error, /加载失败/);
  assert.equal(host.draft.bgImageUrl, remote);
  assert.equal(host.events.length, 0);
  assert.equal(host.dirty, true);
  assert.equal(host.apply(), false);
  assert.equal(release.mock.callCount(), 1);
});

test("T12 空图无需解码，网址、非法格式与损坏数据拒绝，绝不加载远程资源", async t => {
  const requests = images(t);
  await validateImageData("");
  for (const value of [remote, null, 0, "data:image/svg+xml;base64,AAAA", "data:image/png;base64,AAAA"]) {
    await assert.rejects(validateImageData(value), /Base64/);
  }
  assert.equal(requests.length, 0);
  const invalid = validateImageData(png);
  requests[0].reject(new Error("invalid"));
  await assert.rejects(invalid, /加载失败/);
  const valid = validateImageData(png);
  assert.equal(requests[1].image.src, png);
  requests[1].resolve();
  await valid;
});
