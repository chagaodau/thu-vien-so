import { OAUTH_CONFIG } from "../oauth/config.js";
import {
  OAuthHttpError,
  findOrCreateDriveRoot,
  googleIdentity,
  listAllDriveChildren,
  uploadDriveBinary,
  uploadDriveJson,
  downloadDriveBinary,
  downloadDriveJson,
  updateDriveTextContent,
  upsertDriveJson,
  upsertDriveBinary,
  deleteDriveFile,
  ensureLibraryMarker,
  LIBRARY_MARKER_NAME
} from "../oauth/oauth-core.js";

import {
  readZipEntries,
  validateEpubStructure,
  validateCbzStructure,
  readEpubPackage,
  readEpubNavigation,
  extractEpubChapter,
  extractEpubResource,
  listCbzPages,
  extractCbzPage,
  extractEmbeddedMetadata,
  sanitizeHtml
} from "../oauth/metadata-core.js";

import {
  createItemMetadata,
  createPendingUpload,
  buildCatalog,
  filterCatalog,
  createProgress,
  validateProgress,
  partitionedKey,
  mapLibraryError,
  isReadyItem,
  isManagedDriveFile,
  validateBookFile,
  validateCoverFile,
  mergeItemMetadata,
  visibleNavigationEntries,
  resolveNavigationIndex,
  shiftNavigationIndex
} from "./library-core.js";

const GOOGLE_SCOPE = "openid profile email https://www.googleapis.com/auth/drive.file";
const JSON_MIME = "application/json";
const state = {
  token: null,
  identity: null,
  root: null,
  items: [],
  children: [],
  catalog: null,
  progress: new Map(),
  tokenClient: null,
  currentReader: null,
  blobUrls: new Set(),
  binaryCache: new Map(),
  coverCache: new Map(),
  coverBlobUrls: new Set(),
  epub: null,
  cbz: null,
  selectedFile: null,
  selectedBinary: null,
  selectedCandidate: null,
  coverFile: null,
  coverCandidate: null,
  coverBytes: null,
  coverPreviewUrl: "",
  coverRemoved: false,
  editingItem: null,
  epubLocationRatio: null,
  saveTimer: null,
  pendingProgress: null,
  scrollSaveTimer: null,
  gisLoadAttempted: false
};

const $ = id => document.getElementById(id);
const views = {
  login: $("loginView"),
  library: $("libraryView"),
  upload: $("uploadView"),
  reader: $("readerView")
};

function clientId() {
  return OAUTH_CONFIG.clientId ||
    OAUTH_CONFIG.googleClientId ||
    OAUTH_CONFIG.GOOGLE_CLIENT_ID ||
    OAUTH_CONFIG.CLIENT_ID ||
    "";
}

function setView(name) {
  Object.values(views).forEach(view => { view.hidden = true; });
  views[name].hidden = false;
}

function showStatus(element, message, error = false) {
  element.textContent = message || "";
  element.classList.toggle("error", Boolean(error));
}

function toast(message) {
  $("toast").textContent = message;
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => { $("toast").textContent = ""; }, 4200);
}

function waitForGoogleIdentity(timeout = 8000) {
  const startedAt = Date.now();

  return new Promise(resolve => {
    const check = () => {
      if (window.google?.accounts?.oauth2) {
        resolve(true);
        return;
      }

      if (Date.now() - startedAt >= timeout) {
        resolve(false);
        return;
      }

      window.setTimeout(check, 100);
    };

    check();
  });
}

async function ensureGoogleIdentity() {
  if (await waitForGoogleIdentity()) return true;
  if (state.gisLoadAttempted) return false;

  state.gisLoadAttempted = true;

  const existing = document.querySelector(
    'script[src="https://accounts.google.com/gsi/client"]'
  );
  existing?.remove();

  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  document.head.append(script);

  return waitForGoogleIdentity();
}

function setLoggedOutUi() {
  $("accountName").hidden = true;
  $("logoutButton").hidden = true;
  setView("login");
  showStatus($("loginMessage"), "");
  state.items = [];
  state.children = [];
  state.catalog = null;
  state.progress.clear();
  state.binaryCache.clear();
  state.coverCache.clear();
  state.coverBlobUrls.forEach(url => URL.revokeObjectURL(url));
  state.coverBlobUrls.clear();
  cleanupCoverPreview();
  cleanupReader();
}

function setLoggedInUi() {
  $("accountName").textContent = state.identity.displayName || "Tài khoản Google";
  $("accountName").hidden = false;
  $("logoutButton").hidden = false;
  setView("library");
}

async function login() {
  const id = clientId();
  if (!id) {
    showStatus($("loginMessage"), "Thiếu cấu hình Client ID Google.", true);
    return;
  }

  showStatus($("loginMessage"), "Đang tải đăng nhập Google…");

  if (!await ensureGoogleIdentity()) {
    showStatus(
      $("loginMessage"),
      "Google Identity Services chưa tải được. Hãy thử lại.",
      true
    );
    return;
  }

  showStatus($("loginMessage"), "Đang mở cửa sổ đăng nhập…");

  const finish = async response => {
    if (response.error) {
      showStatus($("loginMessage"), "Đăng nhập bị hủy hoặc Google trả lỗi.", true);
      return;
    }

    try {
      state.token = response.access_token;
      state.identity = await googleIdentity(fetch, state.token);
      state.root = await findOrCreateDriveRoot(fetch, state.token);
      await ensureLibraryMarker(fetch, state.token, state.root.id);
      setLoggedInUi();
      await loadLibrary();
    } catch (error) {
      state.token = null;
      state.identity = null;
      showStatus($("loginMessage"), mapLibraryError(error), true);
    }
  };

  try {
    state.tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: id,
      scope: GOOGLE_SCOPE,
      callback: finish,
      error_callback: () => {
        showStatus($("loginMessage"), "Không mở được cửa sổ đăng nhập Google.", true);
      }
    });
    state.tokenClient.requestAccessToken({ prompt: "select_account" });
  } catch (error) {
    showStatus($("loginMessage"), mapLibraryError(error), true);
  }
}

async function logout() {
  await flushProgress();

  const token = state.token;
  try {
    if (token && window.google?.accounts?.oauth2) {
      window.google.accounts.oauth2.revoke(token, () => {});
    }
  } catch (_) {
    // Revoke best-effort.
  }

  clearTimeout(state.saveTimer);
  state.saveTimer = null;
  state.pendingProgress = null;

  state.token = null;
  state.identity = null;
  state.root = null;
  localStorage.removeItem("thu-vien-so:last-session");
  setLoggedOutUi();
}

function isoTime(value) {
  const time = Date.parse(value || "");
  return Number.isFinite(time) ? time : 0;
}

function newestByItemId(items) {
  const result = new Map();

  for (const item of items) {
    const previous = result.get(item.itemId);
    if (!previous || isoTime(item.updatedAt) > isoTime(previous.updatedAt)) {
      result.set(item.itemId, item);
    }
  }

  return [...result.values()];
}

function newestProgress(previous, next) {
  if (!validateProgress(next).ok) return previous;
  if (!previous || isoTime(next.updatedAt) > isoTime(previous.updatedAt)) {
    return next;
  }
  return previous;
}

function readLocalProgress(itemId) {
  if (!state.identity?.libraryKey) return null;

  try {
    const key = partitionedKey(
      state.identity.libraryKey,
      `progress:${itemId}`
    );
    const parsed = JSON.parse(localStorage.getItem(key) || "null");
    return validateProgress(parsed).ok ? parsed : null;
  } catch (_) {
    return null;
  }
}

function mergeLocalProgress(progress) {
  for (const item of state.items) {
    const local = readLocalProgress(item.itemId);
    if (local) {
      progress.set(
        item.itemId,
        newestProgress(progress.get(item.itemId), local)
      );
    }
  }
}

async function loadLibrary() {
  showStatus($("libraryStatus"), "Đang tải thư viện…");
  $("retryButton").hidden = true;

  try {
    state.children = await listAllDriveChildren(fetch, state.token, state.root.id);
    const metadataFiles = state.children.filter(file =>
      isManagedDriveFile(file, "item")
    );

    const loadedResults = await Promise.all(metadataFiles.map(async file => {
      try {
        const item = await downloadDriveJson(
          fetch, state.token, state.root.id, file.id, file
        );
        return isReadyItem(item) ? item : null;
      } catch (_) {
        // Item JSON hỏng không được xem là ready.
        return null;
      }
    }));
    const loaded = loadedResults.filter(Boolean);

    const dedupedItems = newestByItemId(loaded);
    if (dedupedItems.length !== loaded.length) {
      showStatus(
        $("libraryStatus"),
        "Có metadata trùng itemId; ứng dụng giữ bản updatedAt mới hơn."
      );
    }
    state.items = dedupedItems;

    const catalogFiles = state.children.filter(file =>
      isManagedDriveFile(file, "catalog")
    );

    if (catalogFiles.length > 1) {
      showStatus(
        $("libraryStatus"),
        "Có nhiều catalog; không tự chọn catalog để ghi đè. Item hợp lệ vẫn được tải."
      );
    }

    const catalogFile = catalogFiles.length === 1 ? catalogFiles[0] : null;

    state.catalog = catalogFile ? { available: true } : null;

    const progressFiles = state.children.filter(file =>
      isManagedDriveFile(file, "progress")
    );

    const progressResults = await Promise.all(progressFiles.map(async file => {
      try {
        return await downloadDriveJson(
          fetch, state.token, state.root.id, file.id, file
        );
      } catch (_) {
        // Progress hỏng được bỏ qua.
        return null;
      }
    }));

    state.progress.clear();
    for (const progress of progressResults) {
      if (progress?.itemId && validateProgress(progress).ok) {
        state.progress.set(
          progress.itemId,
          newestProgress(state.progress.get(progress.itemId), progress)
        );
      }
    }

    mergeLocalProgress(state.progress);
    renderLibrary();
    showStatus(
      $("libraryStatus"),
      state.items.length ? `${state.items.length} mục trong thư viện.` :
        "Thư viện còn trống. Chỉ file hợp lệ và đã hoàn tất mới được hiển thị."
    );
  } catch (error) {
    showStatus($("libraryStatus"), mapLibraryError(error), true);
    $("retryButton").hidden = false;
  }
}

async function upsertCatalog() {
  if (!state.root || !state.token) return;

  const catalog = buildCatalog(newestByItemId(state.items));
  state.catalog = catalog;

  try {
    await upsertDriveJson(
      fetch,
      state.token,
      state.root.id,
      "catalog.json",
      catalog,
      { contentKind: "catalog", schemaVersion: "1" }
    );
  } catch (error) {
    error.code = error.code || "CATALOG_WRITE_FAILED";
    throw error;
  }
}

function coverExtension(mimeType) {
  return mimeType === "image/png" ? "png" :
    mimeType === "image/webp" ? "webp" :
    mimeType === "image/gif" ? "gif" : "jpg";
}

function setBinaryCache(key, bytes) {
  state.binaryCache.set(key, bytes);
  while (state.binaryCache.size > 2) {
    state.binaryCache.delete(state.binaryCache.keys().next().value);
  }
}

async function coverBytes(cover) {
  const known = state.children.find(file => file.id === cover.driveFileId) || null;
  const cached = state.coverCache.get(cover.driveFileId);
  if (cached) return cached;
  const bytes = await downloadDriveBinary(
    fetch, state.token, state.root.id, cover.driveFileId, known
  );
  state.coverCache.set(cover.driveFileId, bytes);
  return bytes;
}

async function renderCoverImage(item, cover) {
  try {
    const bytes = await coverBytes(cover);
    const image = document.createElement("img");
    image.className = "book-cover-image";
    image.alt = `Bìa: ${item.metadata.title || item.source.fileName}`;
    image.src = URL.createObjectURL(new Blob([bytes], { type: cover.mimeType }));
    state.coverBlobUrls.add(image.src);
    return image;
  } catch (_) {
    return null;
  }
}

function renderLibrary() {
  state.coverBlobUrls.forEach(url => URL.revokeObjectURL(url));
  state.coverBlobUrls.clear();
  const query = $("searchInput").value;
  const kind = $("kindFilter").value;
  const items = filterCatalog(
    { items: state.items.map(item => ({
      ...item,
      title: item.metadata.title || item.source.fileName,
      author: item.metadata.author,
      updatedAt: item.updatedAt
    })) },
    query,
    { kind }
  ).map(entry => state.items.find(item => item.itemId === entry.itemId))
   .filter(Boolean);

  const grid = $("libraryGrid");
  grid.replaceChildren();
  $("emptyState").hidden = Boolean(items.length);

  for (const item of items) {
    const card = document.createElement("article");
    card.className = "book-card";

    const open = document.createElement("button");
    open.className = "book-open";
    open.type = "button";
    open.addEventListener("click", () => openReader(item));

    const cover = document.createElement("div");
    cover.className = `book-cover ${item.kind === "comic" ? "comic" : ""}`;

    const format = document.createElement("span");
    format.className = "format";
    format.textContent = item.format.toUpperCase();

    const titleOnCover = document.createElement("h3");
    titleOnCover.textContent = item.metadata.title || item.source.fileName;

    const authorOnCover = document.createElement("p");
    authorOnCover.textContent = item.metadata.author || "Chưa có tác giả";

    cover.append(format, titleOnCover, authorOnCover);
    if (item.metadata.cover) {
      void renderCoverImage(item, item.metadata.cover).then(image => {
        if (image && state.items.some(current => current.itemId === item.itemId)) {
          cover.replaceChildren(image);
          cover.append(format, titleOnCover, authorOnCover);
        }
      });
    }

    const edit = document.createElement("button");
    edit.className = "book-edit button button-secondary";
    edit.type = "button";
    edit.textContent = "Sửa";
    edit.addEventListener("click", event => {
      event.stopPropagation();
      showUpload(item);
    });

    const title = document.createElement("div");
    title.className = "book-title";
    title.textContent = item.metadata.title || item.source.fileName;

    const meta = document.createElement("div");
    meta.className = "book-meta";
    meta.textContent = [
      item.metadata.author,
      item.metadata.volume ? `Tập ${item.metadata.volume}` : "",
      item.kind === "comic" ? "Truyện Tranh" : "Sách"
    ].filter(Boolean).join(" · ");

    const progress = document.createElement("div");
    progress.className = "progress";
    const progressValue = state.progress.get(item.itemId)?.locator?.percentage || 0;
    const progressFill = document.createElement("span");
    progressFill.style.width = `${Math.round(progressValue * 100)}%`;
    progress.append(progressFill);

    open.append(cover, title, meta, progress);
    card.append(open, edit);
    grid.append(card);
  }
}

function cleanupCoverPreview() {
  if (state.coverPreviewUrl) {
    URL.revokeObjectURL(state.coverPreviewUrl);
    state.coverPreviewUrl = "";
  }
  const preview = $("coverPreview");
  if (preview) {
    preview.removeAttribute("src");
    preview.hidden = true;
  }
}

function showCoverPreview(bytes, mimeType) {
  cleanupCoverPreview();
  if (!bytes || !mimeType) return;
  state.coverPreviewUrl = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const preview = $("coverPreview");
  preview.src = state.coverPreviewUrl;
  preview.hidden = false;
}

function resetCoverPicker() {
  cleanupCoverPreview();
  state.coverFile = null;
  state.coverCandidate = null;
  state.coverBytes = null;
  state.coverRemoved = false;
  $("coverInput").value = "";
  $("removeCoverButton").hidden = true;
  $("coverHint").textContent = "Có thể chọn ảnh từ thiết bị; không cần dán link.";
}

function showUpload(item = null) {
  state.selectedFile = null;
  state.selectedBinary = null;
  state.selectedCandidate = null;
  state.editingItem = item;
  resetCoverPicker();
  $("fileInput").value = "";
  $("bookFileField").hidden = Boolean(item);
  $("uploadTitle").textContent = item ? "Sửa thông tin mục" : "Thêm EPUB hoặc CBZ";
  $("uploadButton").textContent = item ? "Lưu thay đổi" : "Lưu vào thư viện";
  $("metadataForm").hidden = !item;
  if (item) {
    $("titleInput").value = item.metadata.title || item.source.fileName;
    $("authorInput").value = item.metadata.author || "";
    $("volumeInput").value = item.metadata.volume || "";
    $("introductionInput").value = item.metadata.introduction || "";
    $("typeInput").value = item.kind;
    $("typeInput").disabled = true;
    $("introductionField").hidden = item.kind === "comic";
    $("introductionInput").disabled = item.kind === "comic";
    $("typeInput").disabled = true;
    if (item.metadata.cover) {
      state.coverCandidate = item.metadata.cover;
      $("coverHint").textContent = "Đang giữ bìa hiện tại. Chọn ảnh mới để thay thế.";
      $("removeCoverButton").hidden = false;
      void loadCoverPreview(item.metadata.cover);
    }
  }
  showStatus($("fileValidation"), "");
  showStatus($("uploadStatus"), "");
  setView("upload");
}

async function loadCoverPreview(cover) {
  try {
    const known = state.children.find(file => file.id === cover.driveFileId) || null;
    const bytes = state.coverCache.get(cover.driveFileId) || await downloadDriveBinary(
      fetch, state.token, state.root.id, cover.driveFileId, known
    );
    state.coverCache.set(cover.driveFileId, bytes);
    showCoverPreview(bytes, cover.mimeType);
  } catch (_) {
    showStatus($("uploadStatus"), "Không tải được ảnh bìa hiện tại; sách vẫn được giữ nguyên.", true);
  }
}

async function inspectCover(file) {
  state.coverFile = null;
  state.coverBytes = null;
  if (!file) return;
  const validation = validateCoverFile(file);
  if (!validation.ok) {
    const error = new Error(validation.message);
    error.code = validation.code;
    showStatus($("uploadStatus"), mapLibraryError(error), true);
    $("coverInput").value = "";
    return;
  }
  state.coverFile = file;
  state.coverBytes = new Uint8Array(await file.arrayBuffer());
  state.coverCandidate = {
    name: file.name,
    mimeType: validation.mimeType,
    bytes: state.coverBytes,
    source: "device"
  };
  state.coverRemoved = false;
  showCoverPreview(state.coverBytes, validation.mimeType);
  $("removeCoverButton").hidden = false;
  $("coverHint").textContent = "Ảnh bìa mới đã sẵn sàng để lưu.";
}

async function inspectFile(file) {
  state.selectedFile = null;
  state.selectedBinary = null;
  state.selectedCandidate = null;
  const deviceCover = state.coverFile && state.coverBytes && state.coverCandidate?.source === "device"
    ? {
      file: state.coverFile,
      bytes: state.coverBytes,
      candidate: state.coverCandidate,
      removed: state.coverRemoved
    }
    : null;
  cleanupCoverPreview();
  if (deviceCover) {
    state.coverFile = deviceCover.file;
    state.coverBytes = deviceCover.bytes;
    state.coverCandidate = deviceCover.candidate;
    state.coverRemoved = deviceCover.removed;
    showCoverPreview(deviceCover.bytes, deviceCover.candidate.mimeType);
    $("removeCoverButton").hidden = false;
    $("coverHint").textContent = "Đang dùng bìa đã chọn từ thiết bị. Chọn ảnh mới để thay thế.";
  }
  $("metadataForm").hidden = true;

  if (!file) {
    showStatus($("fileValidation"), "Chưa chọn file.", true);
    return;
  }

  try {
    const validation = validateBookFile(file);
    if (!validation.ok) {
      const error = new Error(validation.message);
      error.code = validation.code;
      throw error;
    }

    const binary = new Uint8Array(await file.arrayBuffer());
    const entries = await readZipEntries(binary.buffer);
    if (validation.format === "epub") {
      validateEpubStructure(entries);
    } else {
      validateCbzStructure(entries);
    }

    const candidate = await extractEmbeddedMetadata(file, entries);
    state.selectedFile = file;
    state.selectedBinary = binary;
    state.selectedCandidate = candidate;
    if (deviceCover) {
      state.coverFile = deviceCover.file;
      state.coverBytes = deviceCover.bytes;
      state.coverCandidate = deviceCover.candidate;
      state.coverRemoved = deviceCover.removed;
      showCoverPreview(deviceCover.bytes, deviceCover.candidate.mimeType);
      $("removeCoverButton").hidden = false;
      $("coverHint").textContent = "Đang dùng bìa đã chọn từ thiết bị. Chọn ảnh mới để thay thế.";
    } else if (candidate.cover?.bytes && candidate.cover.mimeType) {
      state.coverCandidate = candidate.cover;
      showCoverPreview(candidate.cover.bytes, candidate.cover.mimeType);
      $("removeCoverButton").hidden = false;
      $("coverHint").textContent = "Đang dùng bìa nhúng. Chọn ảnh mới để thay thế.";
    }

    $("titleInput").value = candidate.title?.value || file.name.replace(/\.[^.]+$/, "");
    $("authorInput").value = candidate.author?.value || "";
    $("volumeInput").value = candidate.volume?.value || "";
    $("introductionInput").value =
      validation.format === "epub"
        ? candidate.introduction?.value || ""
        : "";

    $("typeInput").value = validation.kind;
    $("typeInput").disabled = true;

    const introductionField = $("introductionField");
    introductionField.hidden = validation.kind === "comic";
    $("introductionInput").disabled = validation.kind === "comic";

    $("metadataForm").hidden = false;
    showStatus($("fileValidation"), "File hợp lệ. Kiểm tra metadata trước khi lưu.");
  } catch (error) {
    showStatus($("fileValidation"), mapLibraryError(error), true);
  }
}

async function persistCover(itemId, coverSource) {
  if (!coverSource?.bytes || !coverSource.mimeType) return null;
  const validation = validateCoverFile({
    name: coverSource.name || `cover.${coverExtension(coverSource.mimeType)}`,
    size: coverSource.bytes.byteLength,
    type: coverSource.mimeType
  });
  if (!validation.ok) throw new Error(validation.message);

  const cover = await upsertDriveBinary(
    fetch,
    state.token,
    state.root.id,
    `cover-${itemId}.${coverExtension(validation.mimeType)}`,
    coverSource.bytes,
    validation.mimeType,
    { contentKind: "cover", itemId }
  );
  return {
    driveFileId: cover.id,
    name: cover.name || `cover-${itemId}`,
    mimeType: validation.mimeType,
    size: coverSource.bytes.byteLength
  };
}

function selectedCoverSource() {
  if (state.coverRemoved) return null;
  if (state.coverFile && state.coverBytes) {
    return {
      name: state.coverFile.name,
      mimeType: state.coverFile.type,
      bytes: state.coverBytes
    };
  }
  return state.coverCandidate;
}

async function removeStoredCover(cover) {
  if (!cover?.driveFileId) return;
  try {
    await deleteDriveFile(fetch, state.token, state.root.id, cover.driveFileId);
  } catch (_) {
    // Không làm mất metadata đã lưu nếu dọn file bìa cũ thất bại.
  }
}

async function saveExistingItem(item, metadata) {
  const previousCover = item.metadata.cover || null;
  let cover = previousCover;
  const source = selectedCoverSource();
  if (state.coverRemoved) cover = null;
  else if (state.coverFile || state.coverCandidate?.bytes) {
    cover = await persistCover(item.itemId, source);
  }

  const next = mergeItemMetadata(item, { ...metadata, cover });
  const saved = await upsertDriveJson(
    fetch,
    state.token,
    state.root.id,
    `item-${item.itemId}.json`,
    next,
    { contentKind: "item", itemId: item.itemId, state: "ready" }
  );
  void saved;
  state.items = state.items.map(current =>
    current.itemId === item.itemId ? next : current
  );
  if (previousCover?.driveFileId &&
      previousCover.driveFileId !== next.metadata.cover?.driveFileId) {
    await removeStoredCover(previousCover);
  }
  renderLibrary();
  try {
    await upsertCatalog();
  } catch (_) {
    // Metadata đã lưu; catalog sẽ được dựng lại ở lần tải sau.
  }
  setView("library");
  showStatus($("libraryStatus"), "Đã lưu thay đổi mục.");
}

async function uploadBook(event) {
  event.preventDefault();
  const file = state.selectedFile;
  const editingItem = state.editingItem;
  if ((!file && !editingItem) || !state.root || !state.token) {
    showStatus($("uploadStatus"), "Phiên đăng nhập hoặc file không còn hợp lệ.", true);
    return;
  }

  const button = $("uploadButton");
  button.disabled = true;
  const metadata = {
    title: $("titleInput").value,
    author: $("authorInput").value,
    volume: $("volumeInput").value,
    introduction: $("introductionInput").value
  };

  let itemId = "";
  let pendingFileId = "";

  try {
    if (editingItem) {
      showStatus($("uploadStatus"), "Đang lưu thay đổi…");
      await saveExistingItem(editingItem, metadata);
      return;
    }

      itemId = crypto.randomUUID();
    const pending = createPendingUpload({ file, itemId, metadata });
    showStatus($("uploadStatus"), "Đang ghi trạng thái pending…");
    const pendingDrive = await uploadDriveJson(
      fetch, state.token, state.root.id, `item-${itemId}.json`, pending,
      { contentKind: "item", itemId, state: "pending" }
    );
    pendingFileId = pendingDrive.id;

    showStatus($("uploadStatus"), "Đang tải file sách lên Google Drive…");
    const binary = await uploadDriveBinary(
      fetch, state.token, state.root.id, file.name,
      state.selectedBinary || new Uint8Array(await file.arrayBuffer()),
      file.type || (file.name.toLowerCase().endsWith(".epub")
        ? "application/epub+zip" : "application/vnd.comicbook+zip"),
      { contentKind: "binary", itemId, format: pending.format }
    );

    let cover = null;
    const source = selectedCoverSource();
    if (source?.bytes) {
      showStatus($("uploadStatus"), "Đang lưu ảnh bìa…");
      cover = await persistCover(itemId, source);
    }

    const ready = createItemMetadata({
      file, itemId, driveFileId: binary.id, metadata: { ...metadata, cover }
    });
    await updateDriveTextContent(
      fetch, state.token, state.root.id, pendingFileId,
      JSON.stringify(ready, null, 2), JSON_MIME
    );
    state.items = newestByItemId([...state.items, ready]);
    renderLibrary();
    try {
      await upsertCatalog();
    } catch (_) {
      showStatus(
        $("uploadStatus"),
        "Mục đã được lưu nhưng catalog chưa cập nhật; sẽ dựng lại ở lần tải sau.",
        true
      );
    }
    setView("library");
    showStatus($("libraryStatus"), "Đã thêm một mục mới.");
  } catch (error) {
    if (pendingFileId && !state.items.some(item => item.itemId === itemId)) {
      try {
        const failed = createItemMetadata({
          file,
          itemId,
          metadata,
          state: "error",
          errorCode: error?.code || "UPLOAD_FAILED"
        });
        await updateDriveTextContent(
          fetch, state.token, state.root.id, pendingFileId,
          JSON.stringify(failed, null, 2), JSON_MIME
        );
      } catch (_) {
        // Không che lỗi gốc.
      }
    }
    showStatus($("uploadStatus"), mapLibraryError(error), true);
  } finally {
    button.disabled = false;
  }
}

async function openReader(item) {
  cleanupReader();
  state.currentReader = item;
  setView("reader");
  $("readerTitle").textContent = item.metadata.title || item.source.fileName;
  showStatus($("readerStatus"), "Đang tải file…");

  try {
    const known = state.children.find(file => file.id === item.source.driveFileId) || null;
    const binary = state.binaryCache.get(item.source.driveFileId) || await downloadDriveBinary(
      fetch, state.token, state.root.id, item.source.driveFileId, known
    );
    setBinaryCache(item.source.driveFileId, binary);
    const entries = await readZipEntries(binary.buffer);

    if (item.format === "epub") {
      state.epub = await readEpubPackage(entries);
      state.epub.navigation = await readEpubNavigation(
        state.epub,
        { readHeadings: !state.epub.nav && state.epub.spine.length <= 40 }
      );
      $("epubReader").hidden = false;
      $("epubNavigation").hidden = false;
      $("cbzReader").hidden = true;
      $("epubChapterControl").hidden = false;
      $("fontControl").hidden = false;
      $("directionControl").hidden = false;
$("directionSelect").value = "ltr";
$("epubReader").dir = "ltr";
$("epubNavigation").dir = "ltr";
      $("zoomButton").hidden = true;

      const customNavigation = item.metadata.navigation?.entries || [];
      state.epub.navigation = state.epub.navigation.map(entry => {
        const custom = customNavigation.find(value => value.spineIndex === entry.spineIndex);
        return custom ? { ...entry, label: custom.label || entry.label, hidden: custom.hidden } : entry;
      });

      const select = $("chapterSelect");
      select.replaceChildren();
      visibleNavigationEntries(state.epub.navigation).forEach(chapter => {
        const option = document.createElement("option");
        option.value = String(chapter.spineIndex);
        option.textContent = `${chapter.spineIndex + 1}. ${chapter.label}`;
        select.append(option);
      });
      $("chapterEditButton").hidden = false;
      $("epubLocationControl").hidden = false;
      $("epubLocationInput").value = "";
      $("cbzPageControl").hidden = true;
      $("chapterEditor").hidden = true;

      const saved = state.progress.get(item.itemId);
      const firstVisible = visibleNavigationEntries(state.epub.navigation)[0]?.spineIndex ?? 0;
      const requestedStart = saved?.format === "epub"
        ? Math.max(0, Math.min(saved.locator.spineIndex, state.epub.spine.length - 1))
        : firstVisible;
      const start = resolveNavigationIndex(state.epub.navigation, requestedStart);
      select.value = String(start);
      await renderEpubChapter(Number(select.value));
    } else {
      state.cbz = { entries, pages: listCbzPages(entries), zoom: 1 };
      $("epubReader").hidden = true;
      $("epubNavigation").hidden = true;
      $("cbzReader").hidden = false;
      $("epubChapterControl").hidden = true;
      $("epubLocationControl").hidden = true;
      $("epubLocationText").textContent = "";
      $("chapterEditButton").hidden = true;
      $("chapterEditor").hidden = true;
      $("cbzPageControl").hidden = false;
      $("cbzPageInput").value = "";
      $("fontControl").hidden = true;
      $("directionControl").hidden = false;
      $("zoomButton").hidden = false;

      const saved = state.progress.get(item.itemId);
      const start = saved?.format === "cbz"
        ? Math.max(0, Math.min(saved.locator.pageIndex, state.cbz.pages.length - 1))
        : 0;
      await renderCbzPage(start);
    }

    showStatus($("readerStatus"), "");
  } catch (error) {
    if (error?.status === 401) {
      showStatus(
        $("readerStatus"),
        "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để mở sách.",
        true
      );
      cleanupReader();
      setView("login");
    } else {
      showStatus($("readerStatus"), mapLibraryError(error), true);
    }
  }
}

async function renderEpubChapter(index) {
  const safeIndex = resolveNavigationIndex(state.epub.navigation, index);
  if (safeIndex < 0) return;
  index = safeIndex;
  const chapter = await extractEpubChapter(state.epub, index);
  const article = $("epubReader");
  article.replaceChildren();

  const template = document.createElement("template");
  template.innerHTML = chapter.html;

  for (const image of template.content.querySelectorAll("img")) {
    const source = image.getAttribute("src") || image.getAttribute("data-src");
    if (!source) {
      image.remove();
      continue;
    }

    try {
      const resource = await extractEpubResource(
        state.epub,
        source,
        chapter.path
      );
      const url = URL.createObjectURL(new Blob([resource.bytes], {
        type: resource.mimeType
      }));
      state.blobUrls.add(url);
      image.setAttribute("src", url);
      image.removeAttribute("srcset");
    } catch (_) {
      image.remove();
    }
  }

  for (const link of template.content.querySelectorAll("a")) {
    const href = link.getAttribute("href") || "";
    if (!href || href.startsWith("#")) {
      link.removeAttribute("href");
      continue;
    }

    let target = "";
    try {
      target = decodeURIComponent(href.split("#")[0]);
    } catch (_) {
      target = "";
    }

    const targetIndex = state.epub.spine.findIndex(item =>
      item.path.endsWith(target) || item.href === target
    );
    const visibleTarget = targetIndex >= 0
      ? visibleNavigationEntries(state.epub.navigation).find(entry =>
        entry.spineIndex === targetIndex
      )
      : null;

    if (visibleTarget) {
      link.dataset.chapterIndex = String(visibleTarget.spineIndex);
      link.removeAttribute("href");
      link.addEventListener("click", event => {
        event.preventDefault();
        $("chapterSelect").value = String(visibleTarget.spineIndex);
        void renderEpubChapter(visibleTarget.spineIndex);
      });
    } else {
      link.removeAttribute("href");
      link.setAttribute("aria-disabled", "true");
    }
  }

  article.append(template.content);
  article.style.fontSize = `${$("fontSizeInput").value}%`;

  const saved = state.progress.get(state.currentReader.itemId);
  const savedRatio =
    saved?.format === "epub" &&
    saved.locator.spineIndex === index &&
    Number.isFinite(saved.locator.scrollRatio)
      ? saved.locator.scrollRatio
      : 0;

  window.requestAnimationFrame(() => {
    const scrollable = Math.max(0, article.scrollHeight - article.clientHeight);
    article.scrollTop = scrollable * savedRatio;
  });

  const visible = visibleNavigationEntries(state.epub.navigation);
  const visiblePosition = visible.findIndex(entry => entry.spineIndex === index);
  $("epubChapterCounter").textContent =
    `${visiblePosition + 1} / ${visible.length} · mục ${index + 1}/${state.epub.spine.length}`;
  $("epubPreviousButton").disabled = visiblePosition <= 0;
  $("epubNextButton").disabled = visiblePosition >= visible.length - 1;

  const percentage = state.epub.spine.length
    ? Math.min(1, (index + savedRatio) / state.epub.spine.length)
    : 1;
  updateEpubLocation(index, savedRatio);

  saveProgress({
    type: "epub",
    spineIndex: index,
    href: chapter.path,
    scrollRatio: savedRatio,
    estimatedPage: epubEstimatedPage(index, savedRatio),
    percentage
  });
}

function currentEpubIndex() {
  return Number($("chapterSelect").value || 0);
}

function epubEstimatedPage(index = currentEpubIndex(), ratio = 0) {
  const total = Math.max(1, state.epub?.spine.length || 1);
  return Math.max(1, Math.min(100, Math.round(((index + ratio) / total) * 100)));
}

function updateEpubLocation(index, ratio) {
  const page = epubEstimatedPage(index, ratio);
  $("epubLocationInput").value = String(page);
  $("epubLocationText").textContent = `Vị trí ước lượng ${page}/100 · ${Math.round((page / 100) * 100)}%`;
}

function jumpEpubLocation(value) {
  if (!state.epub) return;
  const page = Math.max(1, Math.min(100, Number(value) || 1));
  const visible = visibleNavigationEntries(state.epub.navigation);
  if (!visible.length) return;
  const position = ((page - 1) / 99) * visible.length;
  const visibleIndex = Math.min(visible.length - 1, Math.floor(position));
  const index = visible[visibleIndex].spineIndex;
  $("chapterSelect").value = String(index);
  state.epubLocationRatio = position - visibleIndex;
  void renderEpubChapter(index);
}

function openChapterEditor() {
  if (!state.epub || !state.currentReader) return;
  const rows = $("chapterEditorRows");
  rows.replaceChildren();
  state.epub.navigation.forEach(entry => {
    const row = document.createElement("div");
    row.className = "chapter-editor-row";
    const label = document.createElement("input");
    label.value = entry.label;
    label.maxLength = 300;
    label.dataset.index = String(entry.spineIndex);
    const hidden = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = entry.hidden;
    checkbox.dataset.index = String(entry.spineIndex);
    hidden.append(checkbox, " Ẩn mục");
    row.append(document.createTextNode(`${entry.spineIndex + 1}. `), label, hidden);
    rows.append(row);
  });
  $("chapterEditor").hidden = false;
}

async function saveChapterEditor() {
  const item = state.currentReader;
  if (!item || !state.epub) return;
  const entries = [...$("chapterEditorRows").querySelectorAll("input[data-index]")]
    .filter(input => input.type !== "checkbox")
    .map(input => {
      const index = Number(input.dataset.index);
      const hidden = $("chapterEditorRows").querySelector(
        `input[type="checkbox"][data-index="${index}"]`
      );
      return { spineIndex: index, label: input.value.trim(), hidden: Boolean(hidden?.checked) };
    });
  try {
    const next = mergeItemMetadata(item, { navigation: { version: 1, entries } });
    await upsertDriveJson(
      fetch, state.token, state.root.id, `item-${item.itemId}.json`, next,
      { contentKind: "item", itemId: item.itemId, state: "ready" }
    );
    state.currentReader = next;
    state.items = state.items.map(value => value.itemId === next.itemId ? next : value);
    $("chapterEditorStatus").textContent = "Đã lưu lớp điều hướng.";
    $("chapterEditor").hidden = true;
    await openReader(next);
  } catch (error) {
    showStatus($("chapterEditorStatus"), mapLibraryError(error), true);
  }
}

function changeEpubChapter(delta) {
  if (!state.epub) return;

  const next = shiftNavigationIndex(
    state.epub.navigation,
    currentEpubIndex(),
    delta
  );
  if (next < 0) return;

  $("chapterSelect").value = String(next);
  void renderEpubChapter(next);
}

async function renderCbzPage(index) {
  const page = await extractCbzPage(state.cbz.entries, index);
  const url = URL.createObjectURL(new Blob([page.bytes], { type: page.mimeType }));
  state.blobUrls.add(url);

  const image = $("cbzImage");
  image.src = url;
  image.alt = `Trang ${index + 1}: ${page.name}`;
  $("cbzPageInput").value = String(index + 1);
  $("pageCounter").textContent = `${index + 1} / ${state.cbz.pages.length}`;
  $("previousButton").disabled = index <= 0;
  $("nextButton").disabled = index >= state.cbz.pages.length - 1;

  saveProgress({
    type: "cbz",
    pageIndex: index,
    pageName: page.name,
    percentage: state.cbz.pages.length > 1
      ? index / (state.cbz.pages.length - 1)
      : 1
  });
}

function saveProgress(locator) {
  const item = state.currentReader;
  const identity = state.identity;

  if (!item || !identity?.libraryKey) return;

  const progress = createProgress({
    itemId: item.itemId,
    format: item.format,
    locator
  });

  state.progress.set(item.itemId, progress);
  state.pendingProgress = progress;

  try {
    localStorage.setItem(
      partitionedKey(identity.libraryKey, `progress:${item.itemId}`),
      JSON.stringify(progress)
    );
  } catch (_) {
    // Drive vẫn là bản lưu chính nếu localStorage không khả dụng.
  }

  clearTimeout(state.saveTimer);
  state.saveTimer = window.setTimeout(() => {
    void flushProgress();
  }, 700);
}

async function flushProgress() {
  clearTimeout(state.saveTimer);
  state.saveTimer = null;

  const progress = state.pendingProgress;
  if (!progress) return;

  state.pendingProgress = null;

  if (!state.token || !state.root?.id || !state.identity?.libraryKey) {
    return;
  }

  try {
    await upsertDriveJson(
      fetch,
      state.token,
      state.root.id,
      `progress-${progress.itemId}.json`,
      progress,
      { contentKind: "progress", itemId: progress.itemId }
    );
  } catch (error) {
    state.pendingProgress = progress;

    if (error?.status === 401) {
      toast("Phiên đăng nhập đã hết hạn; tiến độ đã được giữ trên thiết bị.");
    } else {
      toast(mapLibraryError(error));
    }
  }
}

function saveEpubScrollProgress() {
  if (!state.epub || !state.currentReader) return;

  clearTimeout(state.scrollSaveTimer);
  state.scrollSaveTimer = window.setTimeout(() => {
    const article = $("epubReader");
    const maxScroll = Math.max(0, article.scrollHeight - article.clientHeight);
    const scrollRatio = maxScroll ? article.scrollTop / maxScroll : 0;
    const index = currentEpubIndex();
    const chapter = state.epub.spine[index];
    const ratio = Math.max(0, Math.min(1, scrollRatio));
    updateEpubLocation(index, ratio);

    saveProgress({
      type: "epub",
      spineIndex: index,
      href: chapter.path,
      scrollRatio: ratio,
      estimatedPage: epubEstimatedPage(index, ratio),
      percentage: state.epub.spine.length
        ? Math.min(
            1,
            (index + Math.max(0, Math.min(1, scrollRatio))) /
              state.epub.spine.length
          )
        : 1
    });
  }, 250);
}

function cleanupReader() {
  void flushProgress();

  clearTimeout(state.saveTimer);
  clearTimeout(state.scrollSaveTimer);
  state.saveTimer = null;
  state.scrollSaveTimer = null;

  state.blobUrls.forEach(url => URL.revokeObjectURL(url));
  state.blobUrls.clear();
  state.epub = null;
  state.cbz = null;
  state.currentReader = null;
  $("epubReader").replaceChildren();
  $("epubNavigation").hidden = true;
  $("cbzImage").removeAttribute("src");
}

function retryLogin() {
  state.token = null;
  state.identity = null;
  setLoggedOutUi();
  login();
}

function jumpCbzPage(value) {
  if (!state.cbz) return;
  const page = Math.max(1, Math.min(state.cbz.pages.length, Number(value) || 1));
  void renderCbzPage(page - 1);
}

function changePage(delta) {
  if (!state.cbz || !state.currentReader) return;
  const current = Number(
    state.progress.get(state.currentReader.itemId)?.locator?.pageIndex || 0
  );
  const next = Math.max(0, Math.min(state.cbz.pages.length - 1, current + delta));
  renderCbzPage(next);
}

function zoomCbz() {
  if (!state.cbz) return;

  const nextZoom =
    state.cbz.zoom === 1 ? 1.25 :
    state.cbz.zoom === 1.25 ? 1.5 :
    1;

  state.cbz.zoom = nextZoom;

  const image = $("cbzImage");
  image.classList.toggle("zoomed", nextZoom === 1.25);
  image.classList.toggle("zoomed-large", nextZoom === 1.5);
  $("zoomButton").textContent = `${Math.round(nextZoom * 100)}%`;
}

async function toggleFullscreen() {
  const target = $("readerView");
  if (document.fullscreenElement) {
    await document.exitFullscreen?.();
  } else if (target.requestFullscreen) {
    await target.requestFullscreen();
  } else {
    target.classList.toggle("focus-mode");
  }
}

$("loginButton").addEventListener("click", login);
$("logoutButton").addEventListener("click", logout);
$("addButton").addEventListener("click", showUpload);
$("emptyAddButton").addEventListener("click", showUpload);
$("cancelUploadButton").addEventListener("click", () => setView("library"));
$("fileInput").addEventListener("change", event => inspectFile(event.target.files[0]));
$("coverInput").addEventListener("change", event => void inspectCover(event.target.files[0]));
$("removeCoverButton").addEventListener("click", () => {
  state.coverFile = null;
  state.coverBytes = null;
  state.coverCandidate = null;
  state.coverRemoved = true;
  cleanupCoverPreview();
  $("coverInput").value = "";
  $("removeCoverButton").hidden = true;
  $("coverHint").textContent = "Bìa sẽ được xóa khỏi metadata; file sách không bị xóa.";
});
$("metadataForm").addEventListener("submit", uploadBook);
$("searchInput").addEventListener("input", renderLibrary);
$("kindFilter").addEventListener("change", renderLibrary);
$("retryButton").addEventListener("click", loadLibrary);
$("readerBackButton").addEventListener("click", () => {
  cleanupReader();
  setView("library");
});
$("chapterSelect").addEventListener("change", event =>
  renderEpubChapter(Number(event.target.value))
);
$("epubLocationInput").addEventListener("change", event =>
  jumpEpubLocation(event.target.value)
);
$("cbzPageInput").addEventListener("change", event =>
  jumpCbzPage(event.target.value)
);
$("chapterEditButton").addEventListener("click", openChapterEditor);
$("saveChapterButton").addEventListener("click", () => void saveChapterEditor());

$("epubPreviousButton").addEventListener("click", () =>
  changeEpubChapter(-1)
);

$("epubNextButton").addEventListener("click", () =>
  changeEpubChapter(1)
);

$("epubReader").addEventListener("scroll", saveEpubScrollProgress, {
  passive: true
});
$("fontSizeInput").addEventListener("input", event => {
  $("epubReader").style.fontSize = `${event.target.value}%`;
});
$("previousButton").addEventListener("click", () => changePage(-1));
$("nextButton").addEventListener("click", () => changePage(1));
$("directionSelect").addEventListener("change", event => {
  const direction = event.target.value;
  $("cbzReader").dir = direction;
  $("readerNavigation").dir = direction;
  $("epubNavigation").dir = direction;
});
$("zoomButton").addEventListener("click", zoomCbz);
$("fullscreenButton").addEventListener("click", toggleFullscreen);

document.addEventListener("keydown", event => {
  if ($("readerView").hidden) return;

  if (event.key === "Escape") {
    cleanupReader();
    setView("library");
  } else if (state.cbz && event.key === "ArrowLeft") {
    const rtl = $("directionSelect").value === "rtl";
    changePage(rtl ? 1 : -1);
  } else if (state.cbz && event.key === "ArrowRight") {
    const rtl = $("directionSelect").value === "rtl";
    changePage(rtl ? -1 : 1);
  } else if (state.epub && event.key === "ArrowLeft") {
    const rtl = $("directionSelect").value === "rtl";
    changeEpubChapter(rtl ? 1 : -1);
  } else if (state.epub && event.key === "ArrowRight") {
    const rtl = $("directionSelect").value === "rtl";
    changeEpubChapter(rtl ? -1 : 1);
  }
});

window.addEventListener("beforeunload", cleanupReader);
setLoggedOutUi();
