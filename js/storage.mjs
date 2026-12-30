// Reading, comparing and writing the raw value in one place also protects a
// second tab from silently replacing a configuration it has never seen.
const KEY = "naviConfig";

export function readConfig() {
  try {
    return { ok: true, raw: localStorage.getItem(KEY) };
  } catch {
    return { ok: false, error: "无法读取浏览器存储，请检查站点权限。" };
  }
}

export function writeConfig(snapshot, expected) {
  const stored = readConfig();
  if (!stored.ok) return { ...stored, protected: true };
  if (stored.raw !== expected) {
    return { ok: false, protected: true, error: "其他页面已修改配置，请重新读取后再选择要保留的版本。" };
  }
  try {
    const raw = JSON.stringify(snapshot);
    localStorage.setItem(KEY, raw);
    return { ok: true, raw };
  } catch (error) {
    return { ok: false, error: error.name === "QuotaExceededError"
      ? "浏览器存储空间不足，请减小背景图或导出备份。"
      : "浏览器无法保存配置，请检查站点权限。" };
  }
}

export function downloadText(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${filename}-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
