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
  deleteDriveFile,
  ensureLibraryMarker,
  LIBRARY_MARKER_NAME
} from "../oauth/oauth-core.js";

import {
  readZipEntries,
  validateEpubStructure,
  validateCbzStructure,
  readEpubPackage,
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
  validateBookFile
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
  epub: null,
  cbz: null,
  selectedFile: null,
  selectedCandidate: null,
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
      file.appProperties?.contentKind === "item"
    );

    const loaded = [];
    for (const file of metadataFiles) {
      try {
        const item = await downloadDriveJson(fetch, state.token, state.root.id, file.id);
        if (isReadyItem(item)) loaded.push(item);
      } catch (_) {
        // Item JSON hỏng không được xem là ready.
      }
    }

    const dedupedItems = newestByItemId(loaded);
    if (dedupedItems.length !== loaded.length) {
      showStatus(
        $("libraryStatus"),
        "Có metadata trùng itemId; ứng dụng giữ bản updatedAt mới hơn."
      );
    }
    state.items = dedupedItems;

    const catalogFiles = state.children.filter(file =>
      file.name === "catalog.json" &&
      file.appProperties?.contentKind === "catalog"
    );

    if (catalogFiles.length > 1) {
      showStatus(
        $("libraryStatus"),
        "Có nhiều catalog; không tự chọn catalog để ghi đè. Item hợp lệ vẫn được tải."
      );
    }

    const catalogFile = catalogFiles.length === 1 ? catalogFiles[0] : null;

    if (catalogFile) {
      try {
        state.catalog = await downloadDriveJson(
          fetch, state.token, state.root.id, catalogFile.id
        );
      } catch (_) {
        state.catalog = null;
      }
    }

    const progressFiles = state.children.filter(file =>
      file.appProperties?.contentKind === "progress"
    );

    state.progress.clear();
    for (const file of progressFiles) {
      try {
        const progress = await downloadDriveJson(
          fetch, state.token, state.root.id, file.id
        );

        if (progress?.itemId && validateProgress(progress).ok) {
          state.progress.set(
            progress.itemId,
            newestProgress(state.progress.get(progress.itemId), progress)
          );
        }
      } catch (_) {
        // Progress hỏng được bỏ qua.
      }
    }

    mergeLocalProgress(state.progress);

    try {
      await upsertCatalog();
    } catch (_) {
      const catalogError = new Error("Catalog chưa cập nhật.");
      catalogError.code = "CATALOG_WRITE_FAILED";
      showStatus($("libraryStatus"), mapLibraryError(catalogError), true);
    }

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

function renderLibrary() {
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
    card.append(open);
    grid.append(card);
  }
}

function showUpload() {
  state.selectedFile = null;
  state.selectedCandidate = null;
  $("fileInput").value = "";
  $("metadataForm").hidden = true;
  showStatus($("fileValidation"), "");
  showStatus($("uploadStatus"), "");
  setView("upload");
}

async function inspectFile(file) {
  state.selectedFile = null;
  state.selectedCandidate = null;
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

    const entries = await readZipEntries(await file.arrayBuffer());
    if (validation.format === "epub") {
      validateEpubStructure(entries);
    } else {
      validateCbzStructure(entries);
    }

    const candidate = await extractEmbeddedMetadata(file);
    state.selectedFile = file;
    state.selectedCandidate = candidate;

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

async function uploadBook(event) {
  event.preventDefault();
  const file = state.selectedFile;
  if (!file || !state.root || !state.token) {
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

  const itemId = crypto.randomUUID();
  let pendingFileId = "";

  try {
    const pending = createPendingUpload({
      file,
      itemId,
      metadata
    });

    showStatus($("uploadStatus"), "Đang ghi trạng thái pending…");

    const pendingDrive = await uploadDriveJson(
      fetch,
      state.token,
      state.root.id,
      `item-${itemId}.json`,
      pending,
      { contentKind: "item", itemId, state: "pending" }
    );
    pendingFileId = pendingDrive.id;

    showStatus($("uploadStatus"), "Đang tải file sách lên Google Drive…");

    const binary = await uploadDriveBinary(
      fetch,
      state.token,
      state.root.id,
      file.name,
      new Uint8Array(await file.arrayBuffer()),
      file.type || (file.name.toLowerCase().endsWith(".epub")
        ? "application/epub+zip"
        : "application/vnd.comicbook+zip"),
      { contentKind: "binary", itemId, format: pending.format }
    );

    const ready = createItemMetadata({
      file,
      itemId,
      driveFileId: binary.id,
      metadata
    });

    await updateDriveTextContent(
      fetch,
      state.token,
      state.root.id,
      pendingFileId,
      JSON.stringify(ready, null, 2),
      JSON_MIME
    );

    state.items = newestByItemId([...state.items, ready]);
    renderLibrary();

    try {
      await upsertCatalog();
      showStatus($("uploadStatus"), "Đã thêm vào thư viện.");
    } catch (_) {
      const catalogError = new Error("Catalog chưa cập nhật.");
      catalogError.code = "CATALOG_WRITE_FAILED";
      showStatus($("uploadStatus"), mapLibraryError(catalogError), true);
    }

    setView("library");
    showStatus(
      $("libraryStatus"),
      "Đã thêm một mục mới. Catalog sẽ được dựng lại tự động."
    );
  } catch (error) {
    const readyAlreadyCommitted =
      state.items.some(item => item.itemId === itemId);

    if (pendingFileId && !readyAlreadyCommitted) {
      try {
        const failed = createItemMetadata({
          file,
          itemId,
          metadata,
          state: "error",
          errorCode: error?.code || "UPLOAD_FAILED"
        });
        await updateDriveTextContent(
          fetch,
          state.token,
          state.root.id,
          pendingFileId,
          JSON.stringify(failed, null, 2),
          JSON_MIME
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
    const binary = await downloadDriveBinary(
      fetch, state.token, state.root.id, item.source.driveFileId
    );
    const entries = await readZipEntries(binary.buffer);

    if (item.format === "epub") {
      state.epub = await readEpubPackage(entries);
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

      const select = $("chapterSelect");
      select.replaceChildren();
      state.epub.spine.forEach((chapter, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = `${index + 1}. ${chapter.href}`;
        select.append(option);
      });

      const saved = state.progress.get(item.itemId);
      const start = saved?.format === "epub"
        ? Math.max(0, Math.min(saved.locator.spineIndex, state.epub.spine.length - 1))
        : 0;
      select.value = String(start);
      await renderEpubChapter(Number(select.value));
    } else {
      state.cbz = { entries, pages: listCbzPages(entries), zoom: 1 };
      $("epubReader").hidden = true;
      $("epubNavigation").hidden = true;
      $("cbzReader").hidden = false;
      $("epubChapterControl").hidden = true;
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

    if (targetIndex >= 0) {
      link.dataset.chapterIndex = String(targetIndex);
      link.removeAttribute("href");
      link.addEventListener("click", event => {
        event.preventDefault();
        $("chapterSelect").value = String(targetIndex);
        renderEpubChapter(targetIndex);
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

  $("epubChapterCounter").textContent =
    `${index + 1} / ${state.epub.spine.length}`;
  $("epubPreviousButton").disabled = index <= 0;
  $("epubNextButton").disabled = index >= state.epub.spine.length - 1;

  const percentage = state.epub.spine.length
    ? Math.min(1, (index + savedRatio) / state.epub.spine.length)
    : 1;

  saveProgress({
    type: "epub",
    spineIndex: index,
    href: chapter.path,
    scrollRatio: savedRatio,
    percentage
  });
}

function currentEpubIndex() {
  return Number($("chapterSelect").value || 0);
}

function changeEpubChapter(delta) {
  if (!state.epub) return;

  const next = Math.max(
    0,
    Math.min(
      state.epub.spine.length - 1,
      currentEpubIndex() + delta
    )
  );

  $("chapterSelect").value = String(next);
  renderEpubChapter(next);
}

async function renderCbzPage(index) {
  const page = await extractCbzPage(state.cbz.entries, index);
  const url = URL.createObjectURL(new Blob([page.bytes], { type: page.mimeType }));
  state.blobUrls.add(url);

  const image = $("cbzImage");
  image.src = url;
  image.alt = `Trang ${index + 1}: ${page.name}`;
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

    saveProgress({
      type: "epub",
      spineIndex: index,
      href: chapter.path,
      scrollRatio: Math.max(0, Math.min(1, scrollRatio)),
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
