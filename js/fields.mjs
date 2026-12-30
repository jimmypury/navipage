const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F-\u009F]/;
const AUTHORITY_CREDENTIALS_RE = /^https?:\/\/[^/?#]*@/i;
const WEB_URL_RE = /^https?:\/\//i;
const DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i;

/**
 * 校验绝对 HTTP(S) 地址：显式 http:// 或 https://、非空主机、
 * 不含内嵌账号密码、控制字符或首尾空白；拒绝相对路径、可执行协议与图片数据地址。
 */
export function readWebUrl(value) {
  if (typeof value !== "string" || value.length === 0) return null;
  if (CONTROL_CHAR_RE.test(value)) return null;
  if (value !== value.trim()) return null;
  if (!WEB_URL_RE.test(value)) return null;
  if (AUTHORITY_CREDENTIALS_RE.test(value)) return null;

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (!parsed.hostname) return null;
  if (parsed.username || parsed.password) return null;
  return parsed;
}

export const isWebUrl = value => readWebUrl(value) !== null;

function aliasKey(value) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * 清理搜索别名：去两端空白、丢弃空项、按 NFKC/大小写/连续空白折叠后的
 * 标准化形式去重，保留首次输入的展示值。不修改传入数组。
 */
export function normalizeAliases(array) {
  if (!Array.isArray(array)) return [];
  const seen = new Set();
  const result = [];
  for (const item of array) {
    if (typeof item !== "string") continue;
    const display = item.trim();
    if (!display) continue;
    const key = aliasKey(display);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(display);
  }
  return result;
}

/**
 * 识别 PNG、JPEG、WebP 的文件头签名。
 * 接受 Uint8Array、ArrayBuffer、其他 ArrayBuffer 视图或数字数组。
 */
export function detectImageMime(bytes) {
  let view;
  if (bytes instanceof Uint8Array) {
    view = bytes;
  } else if (bytes instanceof ArrayBuffer) {
    view = new Uint8Array(bytes);
  } else if (ArrayBuffer.isView(bytes)) {
    view = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } else if (Array.isArray(bytes)) {
    view = Uint8Array.from(bytes);
  } else {
    return null;
  }

  if (
    view.length >= 8 &&
    view[0] === 0x89 &&
    view[1] === 0x50 &&
    view[2] === 0x4e &&
    view[3] === 0x47 &&
    view[4] === 0x0d &&
    view[5] === 0x0a &&
    view[6] === 0x1a &&
    view[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    view.length >= 3 &&
    view[0] === 0xff &&
    view[1] === 0xd8 &&
    view[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    view.length >= 12 &&
    view[0] === 0x52 &&
    view[1] === 0x49 &&
    view[2] === 0x46 &&
    view[3] === 0x46 &&
    view[8] === 0x57 &&
    view[9] === 0x45 &&
    view[10] === 0x42 &&
    view[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

/**
 * 同步校验背景图片 Data URL 的格式与文件签名，校验通过时返回声明的 MIME。
 * 仅接受 PNG、JPEG、WebP 的 Base64 Data URL；像素级可解码性由异步解码层确认。
 */
export function getImageDataUrlMime(value) {
  if (typeof value !== "string") return null;
  const match = DATA_URL_RE.exec(value);
  if (!match) return null;
  const declared = match[1].toLowerCase();
  const base64 = match[2];
  if (base64.length % 4 !== 0) return null;
  const prefix = atob(base64.slice(0, 16)); // WebP 的签名占前 12 字节。
  const detected = detectImageMime(Uint8Array.from(prefix, char => char.charCodeAt(0)));
  return detected === declared ? detected : null;
}

/** 同步校验背景图片 Data URL 的格式与文件签名。 */
export function isImageDataUrl(value) {
  return getImageDataUrlMime(value) !== null;
}

/**
 * 返回下一个未使用的正整数 ID：通常为当前最大安全正整数 ID + 1；
 * 当 ID 已达 Number.MAX_SAFE_INTEGER 时，回收最小的未占用正整数，
 * 避免返回超出安全整数范围的编号。
 */
export function idAllocator(items) {
  let max = 0;
  const used = new Set();
  if (Array.isArray(items)) {
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const id = item.id;
      if (!Number.isSafeInteger(id) || id <= 0) continue;
      used.add(id);
      if (id > max) max = id;
    }
  }
  let candidate = 1;
  return () => {
    if (max < Number.MAX_SAFE_INTEGER) {
      used.add(++max);
      return max;
    }
    while (used.has(candidate)) candidate++;
    return candidate++;
  };
}

export const nextId = items => idAllocator(items)();
