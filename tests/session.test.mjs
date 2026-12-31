import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { exportJSON, sessionMethods, sessionState } from "../js/session.mjs";
import { userConfig, prepareConfig } from "../js/config.mjs";
import { parseBookmarks, planMerge } from "../js/bookmarks.mjs";

const readPreset = async name => JSON.parse(await readFile(new URL(`../configs/${name}.json`, import.meta.url)));
const old = await readPreset("minimal_old");

function setup(t, raw = JSON.stringify(old)) {
  const storage = {
    raw, denied: false, full: false, writes: 0,
    getItem(key) {
      assert.equal(key, "naviConfig");
      if (this.denied) throw new DOMException("Access denied", "SecurityError");
      return this.raw;
    },
    setItem(key, text) {
      assert.equal(key, "naviConfig");
      if (this.full) throw new DOMException("Full", "QuotaExceededError");
      this.raw = text;
      this.writes++;
    },
  };
  const globals = {
    localStorage: storage, confirm: () => true,
    fetch: async () => ({ ok: true, json: () => readPreset("default") }),
  };
  for (const [key, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value, writable: true });
    t.after(() => { if (before) Object.defineProperty(globalThis, key, before); else delete globalThis[key]; });
  }
  const host = () => ({
    ...sessionState(), ...sessionMethods, notify(message) { this.message = message; },
    resolveDraft: () => true, finishModal() {},
  });
  return { storage, host, app: host() };
}

test("两套已保存的原预设背景自动升级，收藏和自定义背景保持不变", async t => {
  const { host, storage } = setup(t);
  for (const [name, bgColor, bgOpacity] of [["default", "#E8EEF7", 0.6], ["life", "#1A103C", 0.85]]) {
    const saved = prepareConfig(await readPreset(name), "default").value;
    delete saved.bgFollowTheme;
    Object.assign(saved, { bgColor, bgOpacity, theme: "dark" });
    saved.modules.reverse();
    saved.modules[0].links[0].title = "我的收藏";
    for (const [changes, follow] of [
      [{}, true], [{bgColor: "#abcdef"}, false], [{bgOpacity: 0.25}, false],
      [{bgImageUrl: "https://example.org/p.png"}, false], [{bgFollowTheme: false}, false],
    ]) {
      const app = host();
      storage.raw = JSON.stringify({ ...saved, ...changes });
      await app.loadConfig();
      assert.equal(app.bgFollowTheme, follow);
      assert.deepEqual(app.modules, saved.modules);
      assert.equal(app.theme, "dark");
      assert.equal(app.bgColor, follow ? "#FFFFFF" : changes.bgColor ?? bgColor);
      assert.equal(app.bgOpacity, follow ? 1 : changes.bgOpacity ?? bgOpacity);
      assert.equal(storage.writes, 0);
    }
  }
});

test("读权限恢复之前和之后，所有临时编辑都不能覆盖未读原文", async t => {
  const { app, storage } = setup(t);
  storage.denied = true;
  await app.loadConfig();
  assert.ok(app.protection);
  storage.denied = false;
  app.theme = "dark";
  app.saveConfig();
  app.commitCandidate({ ...userConfig(app), modules: [] }, "bookmarks");
  assert.equal(storage.writes, 0);
  assert.equal(JSON.parse(exportJSON(app)).modules.length, 0);
  await app.recover(false);
  assert.equal(app.protection, "");
  assert.equal(app.modules.length, 1);
  assert.equal(app.theme, "light");
  assert.equal(storage.writes, 0);
});

test("损坏的原文一直保留到用户确认重置，替换失败不解锁", async t => {
  const { app, storage } = setup(t, "{broken");
  await app.loadConfig();
  assert.equal(app.originalRaw, "{broken");
  app.importedConfig = JSON.stringify(old);
  await app.importFromJSON();
  assert.equal(storage.raw, "{broken");
  storage.full = true;
  await app.recover(true);
  assert.ok(app.protection);
  assert.equal(storage.raw, "{broken");
  storage.full = false;
  await app.recover(true);
  assert.equal(app.protection, "");
  assert.equal(storage.writes, 1);
  assert.equal(JSON.parse(storage.raw).modules.length, old.modules.length);
});

test("批量写入失败保留原配置，选择仅本次使用后继续编辑也不自动写入", async t => {
  const { app, storage, host } = setup(t);
  await app.loadConfig();
  assert.equal(storage.writes, 0);
  storage.full = true;
  app.importedConfig = JSON.stringify(await readPreset("life"));
  await app.importFromJSON();
  assert.equal(app.modules.length, 1);
  assert.equal(app.pending.value.modules.length, 14);
  app.retryCandidate(true);
  assert.equal(app.modules.length, 14);
  storage.full = false;
  app.theme = "dark";
  app.saveConfig();
  assert.equal(storage.writes, 0);
  const reloaded = host();
  await reloaded.loadConfig();
  assert.equal(reloaded.modules.length, 1);
  await app.recover(true);
  assert.equal(storage.writes, 1);
  assert.equal(JSON.parse(storage.raw).theme, "dark");
});

test("旧版导入失败或取消不改变数据，导入成功只写一次并可往返", async t => {
  const { app, storage } = setup(t);
  await app.loadConfig();
  const before = userConfig(app);
  const bad = structuredClone(old);
  bad.modules[0].links = [null];
  app.importedConfig = JSON.stringify(bad);
  await app.importFromJSON();
  assert.equal(app.problems[0].path, "modules[0].links[0]");
  assert.deepEqual(userConfig(app), before);
  app.importedConfig = JSON.stringify(await readPreset("life"));
  globalThis.confirm = () => false;
  await app.importFromJSON();
  assert.equal(storage.writes, 0);
  assert.deepEqual(userConfig(app), before);
  globalThis.confirm = () => true;
  await app.importFromJSON();
  assert.equal(storage.writes, 1);
  assert.deepEqual(prepareConfig(JSON.parse(exportJSON(app))).value, JSON.parse(storage.raw));
});

test("只修改回退配置的主题也会停止下次启动重试", async t => {
  const { app, host, storage } = setup(t, null);
  globalThis.fetch = async () => ({ ok: false, status: 500 });
  await app.loadConfig();
  assert.equal(JSON.parse(storage.raw).isFallback, true);
  app.theme = "dark";
  app.saveConfig();
  assert.equal(JSON.parse(storage.raw).isFallback, undefined);
  const next = host();
  await next.loadConfig();
  assert.equal(next.theme, "dark");
  assert.equal(storage.writes, 2);
});

test("其他标签页修改后保存会暂停，用户可重新读取", async t => {
  const { app, storage } = setup(t);
  await app.loadConfig();
  storage.raw = JSON.stringify(await readPreset("life"));
  app.compactMode = true;
  app.saveConfig();
  assert.ok(app.protection);
  assert.equal(storage.writes, 0);
  await app.recover();
  assert.equal(app.modules.length, 14);
  assert.equal(app.protection, "");
});

test("书签合并达到安全整数上限后，模块和链接都可连续分配空闲编号", () => {
  const existing = [2, Number.MAX_SAFE_INTEGER].map(id => ({
    id, title: String(id), links: [{ id: 2 }, { id: Number.MAX_SAFE_INTEGER }],
  }));
  const parsed = parseBookmarks('<DL><DT><A HREF="https://example.org/a">A</A><DT><H3>目录</H3><DL><DT><A HREF="https://example.org/b">B</A></DL></DL>');
  const grouped = planMerge(existing, parsed.entries);
  assert.deepEqual(grouped.modules.slice(2).map(m => m.id), [1, 3]);
  const single = planMerge(existing, parsed.entries, { mode: "single", targetModuleId: 2 });
  assert.deepEqual(single.modules[0].links.slice(2).map(l => l.id), [1, 3]);
});
