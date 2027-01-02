export const SCHEMA_VERSION = 1;
export const MAX_PILOT_FILE_SIZE = 100 * 1024 * 1024;
export const MAX_METADATA_BYTES = 64 * 1024;
export const MAX_COVER_SIZE = 5 * 1024 * 1024;
export const MAX_CATALOG_ITEMS = 5000;
export const SUPPORTED_FORMATS = Object.freeze(["epub", "cbz"]);
export const COVER_MIME_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif"
]);

const EXTENSION_MIME = Object.freeze({
  epub: "application/epub+zip",
  cbz: "application/vnd.comicbook+zip"
});

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value, max = 10000) {
  return typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= max;
}

function cleanText(value, max = 10000) {
  return typeof value === "string"
    ? value.normalize("NFC").trim().slice(0, max)
    : "";
}

function cleanCover(value) {
  if (!isObject(value) || !nonEmptyString(value.driveFileId, 200)) return null;
  if (!COVER_MIME_TYPES.includes(value.mimeType) ||
      !Number.isFinite(value.size) || value.size <= 0 ||
      value.size > MAX_COVER_SIZE) return null;
  return {
    driveFileId: value.driveFileId,
    name: cleanText(value.name, 240),
    mimeType: value.mimeType,
    size: value.size
  };
}

function cleanNavigation(value) {
  if (!isObject(value) || !Array.isArray(value.entries)) return null;
  const entries = value.entries
    .filter(entry => isObject(entry) && Number.isInteger(entry.spineIndex) &&
      entry.spineIndex >= 0)
    .slice(0, 10000)
    .map(entry => ({
      spineIndex: entry.spineIndex,
      label: cleanText(entry.label, 300),
      hidden: Boolean(entry.hidden)
    }));
  return { version: 1, entries };
}

export function visibleNavigationEntries(navigation = []) {
  return (Array.isArray(navigation) ? navigation : [])
    .filter(entry => entry && !entry.hidden)
    .sort((a, b) => a.spineIndex - b.spineIndex);
}

export function resolveNavigationIndex(navigation = [], requestedIndex = 0) {
  const visible = visibleNavigationEntries(navigation);
  if (!visible.length) return -1;
  const exact = visible.find(entry => entry.spineIndex === requestedIndex);
  if (exact) return exact.spineIndex;
  return visible.reduce((nearest, entry) =>
    Math.abs(entry.spineIndex - requestedIndex) <
      Math.abs(nearest.spineIndex - requestedIndex) ? entry : nearest
  ).spineIndex;
}

export function shiftNavigationIndex(navigation = [], currentIndex = 0, delta = 0) {
  const visible = visibleNavigationEntries(navigation);
  if (!visible.length) return -1;
  const resolved = resolveNavigationIndex(visible, currentIndex);
  const position = visible.findIndex(entry => entry.spineIndex === resolved);
  const next = Math.max(0, Math.min(visible.length - 1, position + delta));
  return visible[next].spineIndex;
}

function now() {
  return new Date().toISOString();
}

function idValue() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map(x => x.toString(16).padStart(2, "0")).join("");
}

export function formatFromName(name = "") {
  const match = String(name).toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] || "";
}

export function validateCoverFile(file) {
  if (!file || typeof file !== "object") {
    return { ok: false, code: "COVER_MISSING", message: "Chưa chọn ảnh bìa." };
  }

  const name = String(file.name || "");
  const extension = formatFromName(name);
  const mimeType = COVER_MIME_TYPES.includes(file.type)
    ? file.type
    : extension === "jpg" || extension === "jpeg" ? "image/jpeg" :
      extension === "png" ? "image/png" :
      extension === "webp" ? "image/webp" :
      extension === "gif" ? "image/gif" : "";

  if (!mimeType) {
    return {
      ok: false,
      code: "UNSUPPORTED_COVER",
      message: "Ảnh bìa chỉ nhận JPG, PNG, WEBP hoặc GIF."
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, code: "EMPTY_COVER", message: "Ảnh bìa rỗng hoặc không có kích thước." };
  }
  if (file.size > MAX_COVER_SIZE) {
    return { ok: false, code: "COVER_TOO_LARGE", message: "Ảnh bìa vượt giới hạn 5 MiB." };
  }
  return { ok: true, mimeType };
}

export function validateBookFile(file) {
  if (!file || typeof file !== "object") {
    return { ok: false, code: "FILE_MISSING", message: "Chưa chọn file sách." };
  }

  const format = formatFromName(file.name);
  if (!SUPPORTED_FORMATS.includes(format)) {
    return {
      ok: false,
      code: "UNSUPPORTED_FORMAT",
      message: "Gói 1 chỉ nhận EPUB và CBZ."
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, code: "EMPTY_FILE", message: "File rỗng hoặc không có kích thước." };
  }

  if (file.size > MAX_PILOT_FILE_SIZE) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      message: "File vượt giới hạn pilot 100 MiB."
    };
  }

  const name = String(file.name);
  if (name.length > 240) {
    return {
      ok: false,
      code: "NAME_TOO_LONG",
      message: "Tên file vượt giới hạn 240 ký tự."
    };
  }

  return {
    ok: true,
    format,
    kind: format === "epub" ? "book" : "comic",
    mimeType: EXTENSION_MIME[format]
  };
}

export function createItemMetadata({
  file,
  driveFileId = "",
  metadata = {},
  itemId = idValue(),
  state = "ready",
  errorCode = ""
} = {}) {
  const validation = validateBookFile(file || {
    name: metadata.source?.fileName,
    size: metadata.source?.size
  });
  if (!validation.ok) throw new Error(validation.message);

  const timestamp = now();
  return {
    schemaVersion: SCHEMA_VERSION,
    itemId,
    kind: validation.kind,
    format: validation.format,
    source: {
      driveFileId: String(driveFileId || metadata.source?.driveFileId || ""),
      fileName: String(file?.name || metadata.source?.fileName || ""),
      mimeType: validation.mimeType,
      size: Number(file?.size ?? metadata.source?.size ?? 0),
      sha256: String(metadata.source?.sha256 || "")
    },
    metadata: {
      title: cleanText(metadata.title?.value ?? metadata.title, 1000),
      author: cleanText(metadata.author?.value ?? metadata.author, 1000),
      introduction: cleanText(
        metadata.introduction?.value ?? metadata.introduction,
        20000
      ),
      language: cleanText(metadata.language?.value ?? metadata.language, 100),
      publisher: cleanText(metadata.publisher?.value ?? metadata.publisher, 1000),
      isbn: cleanText(metadata.isbn?.value ?? metadata.isbn, 100),
      volume: cleanText(metadata.volume?.value ?? metadata.volume, 100),
      cover: cleanCover(metadata.cover),
      navigation: cleanNavigation(metadata.navigation)
    },
    createdAt: metadata.createdAt || timestamp,
    updatedAt: timestamp,
    state,
    ...(errorCode ? { errorCode } : {})
  };
}

export function validateItemMetadata(item) {
  const errors = [];
  if (!isObject(item)) return { ok: false, errors: ["ITEM_NOT_OBJECT"] };
  if (item.schemaVersion !== SCHEMA_VERSION) errors.push("SCHEMA_VERSION");
  if (!nonEmptyString(item.itemId, 200)) errors.push("ITEM_ID");
  if (!["book", "comic"].includes(item.kind)) errors.push("KIND");
  if (!SUPPORTED_FORMATS.includes(item.format)) errors.push("FORMAT");
  if (
    (item.format === "epub" && item.kind !== "book") ||
    (item.format === "cbz" && item.kind !== "comic")
  ) {
    errors.push("FORMAT_KIND_MISMATCH");
  }
  if (!isObject(item.source)) errors.push("SOURCE");
  else {
    if (!nonEmptyString(item.source.fileName, 240)) errors.push("SOURCE_NAME");
    if (!Number.isFinite(item.source.size) || item.source.size <= 0) {
      errors.push("SOURCE_SIZE");
    }
    if (item.source.size > MAX_PILOT_FILE_SIZE) errors.push("SOURCE_LIMIT");
  }
  if (!isObject(item.metadata)) errors.push("METADATA");
  else {
    if (item.metadata.cover !== undefined && item.metadata.cover !== null &&
        !cleanCover(item.metadata.cover)) errors.push("COVER");
    if (item.metadata.navigation !== undefined && item.metadata.navigation !== null &&
        !cleanNavigation(item.metadata.navigation)) errors.push("NAVIGATION");
  }
  if (!["ready", "pending", "error"].includes(item.state)) errors.push("STATE");
  if (!nonEmptyString(item.createdAt, 100) ||
      !nonEmptyString(item.updatedAt, 100)) {
    errors.push("TIMESTAMP");
  }
  return { ok: errors.length === 0, errors };
}

export function isReadyItem(item) {
  return validateItemMetadata(item).ok && item.state === "ready" &&
    Boolean(item.source.driveFileId);
}

export function isManagedDriveFile(file, contentKind) {
  if (!file || typeof file !== "object") return false;
  if (file.appProperties?.contentKind === contentKind) return true;
  if (file.appProperties?.contentKind !== "json") return false;
  const name = String(file.name || "");
  if (contentKind === "item") return /^item-[^/]+\.json$/.test(name);
  if (contentKind === "progress") return /^progress-[^/]+\.json$/.test(name);
  return contentKind === "catalog" && name === "catalog.json";
}

export function mergeItemMetadata(item, changes = {}) {
  if (!isObject(item) || !isObject(item.metadata)) {
    throw new Error("Item metadata không hợp lệ");
  }

  return {
    ...item,
    metadata: {
      ...item.metadata,
      ...(changes.title !== undefined && { title: cleanText(changes.title, 1000) }),
      ...(changes.author !== undefined && { author: cleanText(changes.author, 1000) }),
      ...(changes.introduction !== undefined && {
        introduction: cleanText(changes.introduction, 20000)
      }),
      ...(changes.volume !== undefined && { volume: cleanText(changes.volume, 100) }),
      ...(changes.cover !== undefined && { cover: cleanCover(changes.cover) }),
      ...(changes.navigation !== undefined && {
        navigation: cleanNavigation(changes.navigation)
      })
    },
    updatedAt: now()
  };
}

export function buildCatalog(items, generatedAt = now()) {
  const valid = [];
  for (const item of items || []) {
    if (!isReadyItem(item)) continue;
    valid.push({
      itemId: item.itemId,
      title: item.metadata.title || item.source.fileName,
      author: item.metadata.author || "",
      kind: item.kind,
      format: item.format,
      updatedAt: item.updatedAt,
      state: "ready"
    });
  }
  valid.sort((a, b) =>
    a.title.localeCompare(b.title, "vi", { sensitivity: "base" }) ||
    a.itemId.localeCompare(b.itemId)
  );
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt,
    items: valid.slice(0, MAX_CATALOG_ITEMS)
  };
}

export function filterCatalog(catalog, query = "", options = {}) {
  const list = Array.isArray(catalog?.items) ? catalog.items : [];
  const needle = String(query).trim().toLocaleLowerCase("vi");
  return list.filter(item => {
    if (options.kind && item.kind !== options.kind) return false;
    if (options.format && item.format !== options.format) return false;
    if (!needle) return true;
    return [item.title, item.author, item.format]
      .join(" ")
      .toLocaleLowerCase("vi")
      .includes(needle);
  });
}

export function createProgress({
  itemId, format, locator, updatedAt = now()
} = {}) {
  if (!nonEmptyString(itemId, 200)) throw new Error("Progress thiếu itemId");
  const result = {
    schemaVersion: SCHEMA_VERSION,
    itemId,
    format,
    locator,
    updatedAt
  };
  const checked = validateProgress(result);
  if (!checked.ok) throw new Error(`Progress không hợp lệ: ${checked.errors.join(",")}`);
  return result;
}

export function validateProgress(progress) {
  const errors = [];
  if (!isObject(progress)) return { ok: false, errors: ["NOT_OBJECT"] };
  if (progress.schemaVersion !== SCHEMA_VERSION) errors.push("SCHEMA_VERSION");
  if (!nonEmptyString(progress.itemId, 200)) errors.push("ITEM_ID");
  if (!["epub", "cbz"].includes(progress.format)) errors.push("FORMAT");
  if (!isObject(progress.locator)) errors.push("LOCATOR");
  if (!nonEmptyString(progress.updatedAt, 100)) errors.push("TIMESTAMP");

  if (progress.format === "epub") {
    if (progress.locator?.type !== "epub") errors.push("EPUB_LOCATOR_TYPE");
    if (!Number.isInteger(progress.locator?.spineIndex) ||
        progress.locator.spineIndex < 0) {
      errors.push("EPUB_SPINE_INDEX");
    }
    if (!nonEmptyString(progress.locator?.href, 2000)) errors.push("EPUB_HREF");

    if (progress.locator?.scrollRatio !== undefined &&
        (!Number.isFinite(progress.locator.scrollRatio) ||
         progress.locator.scrollRatio < 0 ||
         progress.locator.scrollRatio > 1)) {
      errors.push("EPUB_SCROLL_RATIO");
    }
  }

  if (progress.format === "cbz") {
    if (progress.locator?.type !== "cbz") errors.push("CBZ_LOCATOR_TYPE");
    if (!Number.isInteger(progress.locator?.pageIndex) ||
        progress.locator.pageIndex < 0) {
      errors.push("CBZ_PAGE_INDEX");
    }
    if (!nonEmptyString(progress.locator?.pageName, 2000)) {
      errors.push("CBZ_PAGE_NAME");
    }
  }

  if (progress.locator?.percentage !== undefined &&
      (!Number.isFinite(progress.locator.percentage) ||
       progress.locator.percentage < 0 ||
       progress.locator.percentage > 1)) {
    errors.push("PERCENTAGE");
  }
  if (progress.locator?.estimatedPage !== undefined &&
      (!Number.isInteger(progress.locator.estimatedPage) ||
       progress.locator.estimatedPage < 1)) {
    errors.push("ESTIMATED_PAGE");
  }

  return { ok: errors.length === 0, errors };
}

export function resolveEpubProgress(progress, spine) {
  if (!validateProgress(progress).ok || progress.format !== "epub") return -1;
  const locator = progress.locator;
  const exact = spine.findIndex(item =>
    item.href === locator.href || item.path === locator.href
  );
  if (exact >= 0) return exact;
  return Math.min(locator.spineIndex, Math.max(0, spine.length - 1));
}

export function resolveCbzProgress(progress, pages) {
  if (!validateProgress(progress).ok || progress.format !== "cbz") return -1;
  const exact = pages.findIndex(page =>
    typeof page === "string" ? page === progress.locator.pageName :
      page.name === progress.locator.pageName
  );
  if (exact >= 0) return exact;
  return Math.min(progress.locator.pageIndex, Math.max(0, pages.length - 1));
}

export async function libraryStorageKey(provider, subject, tenant = "") {
  const input = `${provider}|${tenant}|${subject}`;
  if (!globalThis.crypto?.subtle) throw new Error("Web Crypto không khả dụng");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(input)
  );
  return [...new Uint8Array(digest)]
    .map(x => x.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

export function partitionedKey(libraryKey, name) {
  if (!nonEmptyString(libraryKey, 100) || !nonEmptyString(name, 200)) {
    throw new Error("Thiếu local partition key");
  }
  return `thu-vien-so:${libraryKey}:${name}`;
}

export function clearSessionState(session = {}) {
  return {
    ...session,
    accessToken: null,
    idToken: null,
    identity: null,
    root: null,
    authenticated: false
  };
}

export function createPendingUpload(input = {}) {
  const item = createItemMetadata({ ...input, state: "pending" });
  return { ...item, pendingAt: now() };
}

export function mapLibraryError(error) {
  const code = error?.code || "";
  const status = error?.status;
  if (code === "ROOT_BOUNDARY") {
    return "Tệp nằm ngoài thư mục thư viện, thao tác đã bị chặn.";
  }
  if (code === "MULTIPLE_LIBRARY_ROOTS") {
    return "Có nhiều thư mục thư viện hợp lệ; cần xử lý thủ công.";
  }
  if (code === "LIBRARY_MARKER_MISSING") {
    return "Đã có thư mục cùng tên nhưng thiếu dấu nhận diện.";
  }
  if (code === "ROOT_UNAVAILABLE" || status === 403) {
    return "Không còn quyền truy cập thư viện; cần đăng nhập hoặc cấp quyền lại.";
  }
  if (status === 401) return "Phiên đăng nhập hết hạn; cần đăng nhập lại.";
  if (status === 0 || /network|fetch/i.test(error?.message || "")) {
    return "Không kết nối được mạng; item chưa được ghi nhận hoàn tất.";
  }
  if (code === "UNSUPPORTED_FORMAT") {
    return "Gói 1 chỉ nhận EPUB và CBZ; PDF chưa được hỗ trợ.";
  }
  if (code === "FILE_TOO_LARGE") return "File vượt giới hạn pilot.";
  if (code === "CATALOG_WRITE_FAILED") {
    return "Mục đã được lưu thành công nhưng catalog chưa cập nhật; catalog sẽ được dựng lại ở lần tải thư viện tiếp theo.";
  }
  if (code === "CATALOG_DUPLICATE") {
    return "Catalog có mục trùng; ứng dụng giữ bản metadata mới hơn và không tự ghi đè bản còn lại.";
  }
if (code === "MULTIPLE_MANAGED_FILES") {
  return "Có nhiều file dữ liệu trùng nhau trong thư viện; không tự chọn file nào.";
}
if (code === "MULTIPLE_LIBRARY_MARKERS") {
  return "Có nhiều marker thư viện; cần xử lý thủ công để tránh tạo dữ liệu sai.";
}
if (code === "LIBRARY_MARKER_INVALID") {
  return "Marker thư viện bị hỏng hoặc không đúng schema.";
}
if (code === "INVALID_JSON") {
  return "Dữ liệu thư viện trên Drive không phải JSON hợp lệ.";
}
  return error?.message || "Thao tác thư viện thất bại.";
}
