// Optional, offline end-to-end checks. See docs/deployment.md for dependencies.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const publicDir = process.env.NAVI_SITE_ROOT || root;
const dependencies = resolve(process.env.NAVI_TEST_MODULES || "node_modules");
const { chromium } = createRequire(import.meta.url)(resolve(dependencies, "playwright-core"));
const mime = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
  if (!/^(?:index\.html|favicon\.png|(?:css|js|configs|assets)\/[\w.-]+)$/.test(path)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(resolve(publicDir, path));
    res.writeHead(200, { "content-type": mime[extname(path)] }).end(body);
  } catch { res.writeHead(404).end(); }
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ["--disable-gpu"] });
try {
  await new Promise(ready => server.listen(0, "127.0.0.1", ready));
  const site = `http://127.0.0.1:${server.address().port}`;
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  const errors = [];
  const requests = [];
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  page.on("pageerror", error => { errors.push(error.message); console.error(error); });
  page.on("console", msg => { if (msg.type() === "error") console.error(msg.text()); });
  page.on("dialog", dialog => dialog.accept());
  page.setDefaultTimeout(5000);
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === site) return route.continue();
    // A 204 keeps the current document open, just like a cancelled navigation.
    if (route.request().isNavigationRequest() && url.searchParams.get("q") === "gh") {
      requests.push(url);
      return route.fulfill({ status: 204 });
    }
    if (url.hostname === "cdn.jimmyho.net") {
      const path = url.pathname.replace(/^\/npm\//, "").replace(/@[\d.]+\//, "/");
      return route.fulfill({ path: resolve(dependencies, path) });
    }
    if (url.hostname !== "www.google-analytics.com") errors.push(`Unexpected network request to ${url.hostname}`);
    return route.fulfill({ body: "" });
  });
  await page.addInitScript(() => {
    window.opened = [];
    window.open = (...args) => window.opened.push(args);
  });
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem("naviConfig")));
  const modal = page.getByRole("dialog");
  const byText = name => modal.getByText(name, { exact: true });
  const settings = () => page.click(".toolbar .settings");
  const close = async () => {
    await page.click(".close-dialog");
    await modal.waitFor({ state: "hidden" });
  };
  const edit = () => page.click(".toolbar .edit");
  const save = async () => {
    await page.click(".modal-footer .btn-primary");
    await modal.waitFor({ state: "hidden" });
  };
  const visibleLinks = () => page.locator(".link-item a").evaluateAll(links => links.filter(link => {
    const box = link.getBoundingClientRect();
    return box.top >= 0 && box.height && box.bottom <= innerHeight;
  }).length);
  const snap = async name => {
    if (!process.env.NAVI_SCREENSHOTS) return;
    await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))));
    await page.screenshot({ path: resolve(process.env.NAVI_SCREENSHOTS, `${name}.png`) });
  };
  const ready = async () => {
    await page.waitForSelector(".toolbar .settings:enabled");
    await page.evaluate(() => document.fonts.ready);
  };
  // 在不含任何卡片或阴影的左上角验证实际合成后的壁纸颜色。
  const checkWallpaper = async expected => {
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 } });
    const pixel = await page.evaluate(async bytes => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(image, 0, 0);
      image.close();
      return [...ctx.getImageData(0, 0, 1, 1).data];
    }, [...png]);
    assert.deepEqual(pixel, [expected, expected, expected, 255]);
  };
  await page.goto(site);
  await ready();
  assert.equal((await state()).modules.length, 37);
  assert.equal(await page.locator(".link-item").count(), 291);
  const normal = await visibleLinks();
  await snap("light");
  await checkWallpaper(255);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForSelector('html[data-theme="dark"]');
  await checkWallpaper(0);
  await settings();
  await byText("预设配置").click();
  await byText("二次元与游戏").click();
  await modal.waitFor({ state: "hidden" });
  assert.equal((await state()).modules.length, 14);
  await checkWallpaper(0);
  await snap("life-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForSelector('html[data-theme="light"]');
  await checkWallpaper(255);
  await settings();
  await page.check('input[value="light"]');
  await close();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await ready();
  assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
  await checkWallpaper(255);
  await settings();
  await page.check('input[value="system"]');
  await byText("预设配置").click();
  await byText("开发").click();
  await modal.waitFor({ state: "hidden" });
  await checkWallpaper(0);
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForSelector('html[data-theme="light"]');
  await checkWallpaper(255);
  console.log("PASS both presets render pure white and black, including saved theme on reload");
  await page.keyboard.press("Control+k");
  const input = page.locator(".search-input");
  assert.ok(await input.evaluate(el => document.activeElement === el));
  await input.fill("工作台 gh");
  assert.match(await page.locator(".search-result").first().innerText(), /GitHub/);
  await snap("search");
  await input.fill("git");
  await input.evaluate(el => {
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }));
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    el.form.requestSubmit();
  });
  assert.equal(page.url(), `${site}/`);
  await input.press("Escape");
  await input.fill("");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForSelector('html[data-theme="dark"]');
  await settings();
  await snap("appearance");
  await page.check('input[value="dark"]');
  await page.emulateMedia({ colorScheme: "light" });
  await page.check(".density input");
  await close();
  assert.equal((await state()).theme, "dark");
  assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
  const compact = await visibleLinks();
  console.log({ normal, compact });
  assert.ok(compact > normal);
  await snap("compact");
  const first = page.locator(".link-module").first();
  await first.locator(".module-toggle").click();
  await first.locator(".module-body").waitFor({ state: "hidden" });
  await edit();
  await first.locator(".edit-link").first().click();
  await page.fill("#aliases", "gh，GH,代码仓库");
  await page.press("#aliases", "Enter");
  await page.click(".icon-picker__trigger");
  await page.fill(".icon-picker input", "fa-star");
  await snap("icons");
  await page.click('.icon-picker__grid [title="fa-star"]');
  await page.selectOption("#icon-type", "image");
  await page.selectOption("#icon-type", "fa");
  await save();
  await edit();
  await page.reload();
  await ready();
  const stored = (await state()).modules[0];
  assert.equal(stored.collapsed, true);
  assert.deepEqual(stored.links[0].aliases, ["gh", "代码仓库"]);
  assert.equal(stored.links[0].icon, "fa-star");
  await page.keyboard.press("/");
  const search = page.getByRole("combobox");
  assert.ok(await search.evaluate(el => document.activeElement === el));
  await search.fill("gh");
  assert.match(await page.getByRole("option").first().innerText(), /GitHub/);
  await page.getByRole("option").first().hover();
  const submitWeb = () => Promise.all([
    page.waitForResponse(response => response.status() === 204), search.press("Enter"),
  ]);
  await submitWeb();
  await search.fill("gh");
  await search.press("ArrowDown");
  await search.press("Enter");
  await search.fill("gh");
  await search.press("ArrowUp");
  await search.press("Escape");
  await submitWeb();
  const opens = await page.evaluate(() => window.opened);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].hostname, new URL((await state()).searchEngines[0].searchUrl).hostname);
  assert.deepEqual(opens.map(item => item[1]), ["_blank"]);
  assert.equal(new URL(opens[0][0]).hostname, "github.com");
  await settings();
  await byText("背景").click();
  const upload = page.locator('.bg-editor input[type="file"]');
  await upload.setInputFiles(resolve(root, "favicon.png"));
  await byText("移除图片").waitFor();
  await page.locator(".bg-blur input").fill("9");
  await snap("background");
  await byText("应用背景").click();
  assert.equal((await state()).bgBlur, 9);
  assert.ok((await state()).bgImageData.startsWith("data:image/png"));
  await byText("移除图片").click();
  await byText("应用背景").click();
  assert.equal((await state()).bgImageData, "");
  await page.uncheck('.bg-editor input[type="checkbox"]');
  await page.locator('.bg-adjustments input[type="range"]').first().fill("0");
  await byText("应用背景").click();
  assert.equal((await state()).bgOpacity, 0);
  assert.equal((await state()).bgFollowTheme, false);
  await byText("导入/导出").click();
  const [file] = await Promise.all([page.waitForEvent("download"), byText("下载配置文件").click()]);
  const backup = JSON.parse(await readFile(await file.path(), "utf8"));
  assert.equal(backup.schemaVersion, 2);
  assert.equal(backup.bgOpacity, 0);
  assert.deepEqual(backup.modules, (await state()).modules);
  await page.fill('textarea[aria-label="导入 JSON"]', '{"searchEngines":[],"modules":[{"id":1,"title":"例","links":[null]}]}');
  await byText("校验并替换配置").click();
  await modal.getByText(/modules\[0\]\.links\[0\]/).first().waitFor();
  assert.deepEqual(backup.modules, (await state()).modules);
  await close();
  await first.evaluate(el => {
    const data = new DataTransfer();
    data.setData("text/uri-list", "https://example.com/");
    for (const type of ["dragover", "drop"]) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  assert.equal(await page.inputValue("#link-url"), "https://example.com/");
  assert.equal(await page.inputValue("#target-module"), "1");
  await save();
  assert.equal((await state()).modules[0].links.at(-1).url, "https://example.com/");
  console.log("PASS appearance, link editor, search, download and external drop");

  // Emulate a browser UI drag whose source permits Link (2) but not Copy (1).
  const cdp = await page.context().newCDPSession(page);
  const second = page.locator(".link-module").nth(1);
  const box = await second.locator(".module-toggle").boundingBox();
  const html = '<a href="https://edge.example/?q=1&amp;x=2">我的收藏</a>';
  const drag = {
    x: box.x + 15, y: box.y + 8,
    data: { items: [{ mimeType: "text/html", data: html }], dragOperationsMask: 2 },
  };
  const previous = await state();
  for (const type of ["dragEnter", "dragOver", "drop"]) {
    await cdp.send("Input.dispatchDragEvent", { ...drag, type });
  }
  assert.equal(await page.inputValue("#target-module"), "2");
  assert.equal(await page.inputValue("#link-title"), "我的收藏");
  assert.equal(await page.inputValue("#link-url"), "https://edge.example/?q=1&x=2");
  await close();
  const baidu = "https://www.baidu.com/";
  for (const [items, expected] of [
    [[{ mimeType: "text/uri-list", data: baidu }], "百度"],
    [[{ mimeType: "text/uri-list", data: baidu }, { mimeType: "text/plain", data: "我的中文收藏" }], "我的中文收藏"],
    [[{ mimeType: "text/html", data: `<a href="${baidu}" title="中文搜索">www.baidu.com</a>` }], "中文搜索"],
    [[{ mimeType: "text/uri-list", data: baidu }, { mimeType: "text/html", data: `<a href="${baidu}">搜索入口</a><img src="https://ignored.example/">` }], "搜索入口"],
  ]) {
    for (const type of ["dragEnter", "dragOver", "drop"]) {
      await cdp.send("Input.dispatchDragEvent", { ...drag, type, data: { items, dragOperationsMask: 3 } });
    }
    assert.equal(await page.inputValue("#link-url"), baidu);
    assert.equal(await page.inputValue("#link-title"), expected);
    await close();
  }
  await first.evaluate(el => {
    const data = new DataTransfer();
    data.items.add(new File(["[InternetShortcut]\r\nURL=https://shortcut.example/"], "Edge.url"));
    el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
  });
  assert.equal(await page.inputValue("#link-title"), "Edge");
  assert.equal(await page.inputValue("#link-url"), "https://shortcut.example/");
  await close();
  await page.click(".fab-main");
  await page.click(".fab-button.add");
  await page.locator("#link-url").evaluate((el, fragment) => {
    const data = new DataTransfer();
    data.setData("text/html", fragment);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true, bubbles: true }));
  }, html);
  assert.equal(await page.inputValue("#link-title"), "我的收藏");
  assert.equal(await page.inputValue("#link-url"), "https://edge.example/?q=1&x=2");
  await close();
  assert.deepEqual(await state(), previous);
  console.log("PASS link-only drop, InternetShortcut, paste and cancel");

  // Edge 收藏夹栏的两个字符串都是 URL，只有原生 URI 的 title 携带书签名。
  const favoriteUrl = "https://ccf.atomin.cc/";
  const favorite = async (title, end = "drop") => {
    const items = [
      { mimeType: "text/plain", data: favoriteUrl },
      { mimeType: "text/uri-list", data: favoriteUrl, title },
    ];
    for (const type of ["dragEnter", "dragOver", end]) {
      await cdp.send("Input.dispatchDragEvent", { type, x: drag.x, y: drag.y, data: { items, dragOperationsMask: 19 } });
    }
    // 协议取消外部拖动不发出 dragleave，恢复鼠标操作后也不能留下遮挡页面的元素。
    if (end === "dragCancel") await page.mouse.move(drag.x + 1, drag.y);
    await page.waitForSelector(".bookmark-drop-reader, .drop-hint", { state: "detached" });
  };
  await favorite("已取消的收藏", "dragCancel");
  assert.equal(await modal.count(), 0);
  await favorite("CCF会议期刊");
  assert.equal(await page.inputValue("#link-title"), "CCF会议期刊");
  assert.equal(await page.inputValue("#link-url"), favoriteUrl);
  assert.equal(await page.inputValue("#target-module"), "2");
  await save();
  const savedFavorite = await state();
  assert.equal(savedFavorite.modules[1].links.at(-1).title, "CCF会议期刊");
  await favorite("我的论文速查");
  assert.equal(await page.inputValue("#link-title"), "我的论文速查");
  await close();
  assert.deepEqual(await state(), savedFavorite);
  await cdp.detach();
  console.log("PASS native bookmark titles, target module, same-URL rename and cancelled drag");

  const preview = async name => {
    await page.setInputFiles(".bm-file-input", resolve(root, `tests/fixtures/bookmarks/${name}.html`));
    await page.locator(".bm-preview").waitFor();
    return page.locator(".bm-summary strong").allTextContents();
  };
  const merge = page.locator(".bm-footer-actions .bm-btn-primary");
  await settings();
  await byText("导入/导出").click();
  const beforeMerge = await state();
  for (const sample of ["chrome", "edge", "firefox", "hostile"]) {
    const counts = await preview(sample);
    assert.ok(Number(counts[0]) > 0, sample);
    await page.locator(".bm-footer-actions button").first().click();
  }
  assert.deepEqual(await state(), beforeMerge);
  assert.deepEqual(await preview("duplicate-sample"), ["2", "1", "1", "1", "0"]);
  await snap("bookmarks");
  await merge.click();
  await modal.waitFor({ state: "hidden" });
  const merged = await state();
  assert.deepEqual(merged.modules.slice(0,-1), beforeMerge.modules);
  assert.deepEqual(merged.modules.at(-1).links.map(l => l.url), ["https://example.com/docs", "https://example.com/docs#api"]);
  await settings();
  await byText("导入/导出").click();
  assert.equal((await preview("duplicate-sample"))[0], "0");
  assert.ok(await merge.isDisabled());
  await byText("仍然添加").first().click();
  assert.ok(await merge.isEnabled());
  await byText("撤销保留").click();
  assert.ok(await merge.isDisabled());
  await close();
  assert.deepEqual(await state(), merged);
  console.log("PASS bookmark parsing, cancel, merge, deduplication and inactive markup");
  await edit();
  for (let i = 0; i < 4; i++) await page.locator(".engine-wrap .danger").first().click();
  assert.equal((await state()).selectedSearchEngineId, null);
  await page.click(".add-search-engine-tab");
  await page.fill("#engine-name", "New");
  await page.fill("#engine-url", "https://example.com/?language=zh");
  await page.click(".icon-picker__trigger");
  await page.fill(".icon-picker input", "fa-github");
  await page.press(".icon-picker input", "Enter");
  await save();
  const engineConfig = await state();
  assert.equal(engineConfig.searchEngines[0].id, engineConfig.selectedSearchEngineId);
  assert.equal(engineConfig.searchEngines[0].icon, "fa-github");
  await edit();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();
  await ready();
  await snap("mobile");
  await settings();
  for (const tab of ["外观", "背景", "导入/导出", "预设配置"]) {
    await byText(tab).click();
    const overflow = await modal.evaluate(el => el.scrollWidth - el.clientWidth);
    assert.ok(overflow <= 1, `${tab} overflows by ${overflow}px`);
    if (tab === "导入/导出") {
      await preview("chrome");
      assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await snap("mobile-bookmarks");
    }
  }
  await byText("极简配置_old").click();
  await modal.waitFor({ state: "hidden" });
  assert.equal((await state()).modules.length, 1);
  assert.equal((await state()).theme, "dark");
  assert.equal((await state()).compactMode, true);
  await settings();
  await byText("导入/导出").click();
  await page.setInputFiles('input[accept*=".json"]', { name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await modal.waitFor({ state: "hidden" });
  assert.deepEqual((await state()).modules, backup.modules);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (let i = 0; i < 10; i++) { await edit(); await edit(); }
  await edit();
  const rows = page.locator(".link-module .row");
  const beforeDrag = await state();
  const target = rows.nth(1).locator(".link-item").first();
  await rows.first().locator(".link-item").first().dragTo(target, {
    sourcePosition: { x: 18, y: 15 }, targetPosition: { x: 3, y: 14 },
  });
  await page.waitForFunction(() => JSON.parse(localStorage.naviConfig).modules[1].links[0].title === "GitHub");
  assert.equal(await modal.count(), 0);
  await target.locator(".danger").click();
  assert.deepEqual((await state()).modules[1].links, beforeDrag.modules[1].links);
  await page.reload();
  await ready();
  assert.equal((await state()).modules[0].links.length, beforeDrag.modules[0].links.length - 1);
  assert.ok(await first.locator(".module-body").isHidden());
  console.log("PASS repeated edit sessions, internal drag, single deletion and persistence");
  const old = JSON.parse(await readFile(resolve(root, "configs/minimal_old.json"), "utf8"));
  const original = JSON.stringify(old);
  await page.evaluate(raw => localStorage.setItem("naviConfig",raw), original);
  await page.reload();
  await ready();
  assert.deepEqual(await state(), old);
  await page.getByText("下载原文", {exact:true}).first().waitFor();
  await settings();
  await page.check('input[value="dark"]');
  await close();
  const upgraded = await state();
  assert.equal(upgraded.schemaVersion, 2);
  assert.equal(upgraded.modules[0].links[0].url, old.modules[0].links[0].url);
  await page.evaluate(() => localStorage.setItem("naviConfig", "{broken"));
  await page.reload();
  await ready();
  await first.locator(".module-toggle").click();
  assert.equal(await page.evaluate(() => localStorage.naviConfig), "{broken");
  await page.getByText("保存到本机", { exact: true }).click();
  assert.equal((await state()).schemaVersion, 2);
  console.log("PASS old data migration, protected recovery and explicit reset");
  if (process.env.NAVI_BENCH) {
    // Measure at the next animation frame, after Vue has updated the suggestions.
    for (const size of [291, 1000]) {
      if (size !== 291) {
        await page.evaluate(n => {
          const config = JSON.parse(localStorage.naviConfig);
          config.modules = [{ id: 1, title: "Bench", links: Array.from({length:n}, (_,i) => ({
            id:i+1, title:`GitHub ${i}`, url:`https://example.com/${i}`, iconType:"fa", icon:"fa-link",
          })) }];
          localStorage.naviConfig = JSON.stringify(config);
        }, size);
        await page.reload();
        await ready();
      }
      const p95 = await page.evaluate(async () => {
        const input = document.querySelector(".search-input"), times = [];
        input.focus();
        for (let i = 0; i < 50; i++) {
          const t = performance.now();
          input.value = ["g", "git", "github", "gthb", "工作台"][i%5];
          input.dispatchEvent(new Event("input", { bubbles:true }));
          await new Promise(requestAnimationFrame);
          document.querySelector(".search-results-panel").getBoundingClientRect();
          times.push(performance.now()-t);
        }
        return times.sort((a,b)=>a-b)[47];
      });
      console.log(`${size} links, search to next frame P95: ${p95.toFixed(1)} ms`);
    }
    const metrics = await page.evaluate(async () => {
      const { parseBookmarks, planMerge } = await import("/js/bookmarks.mjs");
      const { prepareConfig } = await import("/js/config.mjs");
      const text = '<DL>' + Array.from({length:10000}, (_,i) => `<DT><A HREF="https://bench.example/${i}">Link ${i}</A>`).join("") + '</DL>';
      const start = performance.now();
      const parsed = parseBookmarks(text);
      const parsedAt = performance.now();
      const merged = planMerge([], parsed.entries);
      const plannedAt = performance.now();
      const {value} = prepareConfig({ modules: merged.modules, searchEngines: [] });
      const validatedAt = performance.now();
      localStorage.naviConfig = JSON.stringify(value);
      return { entries: merged.summary.add, parse: parsedAt-start, plan: plannedAt-parsedAt,
        validate: validatedAt-plannedAt, store: performance.now()-validatedAt };
    });
    assert.equal(metrics.entries, 10000);
    await page.reload();
    await ready();
    assert.equal(await page.locator(".link-item").count(), 10000);
    metrics.reloadToNextFrame = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now()))));
    console.log("Bookmark stress test (ms)", metrics);
  }
  assert.deepEqual(errors, []);
  console.log("PASS engine selection, mobile layout, legacy preset, JSON round-trip");
} finally {
  server.close();
  await browser.close();
}
