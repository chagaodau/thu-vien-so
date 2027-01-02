import { OAUTH_CONFIG } from "./config.js";
import {
  randomString, pkceChallenge, oneDriveAuthorizeUrl, exchangeOneDriveCode,
  findOrCreateDriveRoot, findOrCreateOneDriveRoot, googleIdentity, microsoftIdentity,
  listDriveChildren, uploadDriveText, downloadDriveText, deleteDriveFile, uploadDriveBinary,
  listOneDriveChildren, uploadOneDriveText, downloadOneDriveText, deleteOneDriveFile, uploadOneDriveBinary
} from "./oauth-core.js";
import { extractEmbeddedMetadata, searchOpenLibrary, searchGoogleBooks, applyCandidate, downloadCoverCopy } from "./metadata-core.js";

const $ = selector => document.querySelector(selector);
const storageKey = "thu-vien-so.oauth.client-ids";
const redirectUri = new URL("../", window.location.href).href;
const state = { provider: null, identity: null, googleToken: null, microsoftToken: null, rootId: null, rootName: null, testFile: null, testContent: null, metadata: {}, dirty: new Set(), candidates: [] };
const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
const config = { googleClientId: saved.googleClientId || OAUTH_CONFIG.googleClientId || "", microsoftClientId: saved.microsoftClientId || OAUTH_CONFIG.microsoftClientId || "" };

function setStatus(message, type = "") { const node = $("#status"); node.textContent = message; node.className = `status ${type}`; }
function shortError(error) { return `${error.message || "Lỗi không xác định"} [${error.code || `HTTP_${error.status || "?"}`}]`; }
function providerReady(provider) { return provider === "google" ? Boolean(config.googleClientId) : Boolean(config.microsoftClientId); }
function tokenFor(provider) { return provider === "google" ? state.googleToken : state.microsoftToken; }
function persistConfig() { localStorage.setItem(storageKey, JSON.stringify(config)); }
function libraryStorageKey(suffix) { return state.identity ? `thu-vien-so.library.${state.identity.libraryKey}.${suffix}` : null; }
function refreshButtons() {
  $("#googleClientId").value = config.googleClientId; $("#microsoftClientId").value = config.microsoftClientId;
  $("#googleLogin").disabled = !providerReady("google"); $("#microsoftLogin").disabled = !providerReady("microsoft");
  $("#googleState").textContent = state.provider === "google" && state.googleToken ? `Đang dùng thư viện của ${state.identity?.displayName || "tài khoản Google"}` : (providerReady("google") ? "Đã cấu hình · sẵn sàng đăng nhập" : "Chưa cấu hình · nhập Client ID để bật đăng nhập");
  $("#microsoftState").textContent = state.provider === "microsoft" && state.microsoftToken ? `Đang dùng thư viện của ${state.identity?.displayName || "tài khoản Microsoft"}` : (providerReady("microsoft") ? "Đã cấu hình · sẵn sàng đăng nhập" : "Chưa cấu hình · nhập Application ID để bật đăng nhập");
  $("#rootState").textContent = state.rootId ? `Thư viện hiện tại: ${state.rootName} · tài khoản ${state.identity?.displayName || ""}` : "Chưa đăng nhập.";
}
function requireToken() { const token = tokenFor(state.provider); if (!token) throw new Error("Chưa đăng nhập tài khoản thư viện"); return token; }
function requireSession() { const token = requireToken(); if (!state.rootId) throw new Error("Chưa xác định được thư mục thư viện"); return token; }
function rememberRoot(root) {
  state.rootId = root.id; state.rootName = root.name;
  const key = libraryStorageKey("root");
  if (key) localStorage.setItem(key, JSON.stringify({ id: root.id, name: root.name, markerId: root.markerId || null, verifiedAt: new Date().toISOString() }));
  refreshButtons();
}
function loadScript(src) { return new Promise((resolve, reject) => { const script = document.createElement("script"); script.src = src; script.async = true; script.onload = resolve; script.onerror = () => reject(new Error("Không tải được thư viện đăng nhập Google")); document.head.append(script); }); }

async function resolveLibrary() {
  const token = requireToken();
  setStatus("Đang xác định thư mục “Thư Viện Số” của tài khoản…", "busy");
  const root = state.provider === "google" ? await findOrCreateDriveRoot(fetch, token) : await findOrCreateOneDriveRoot(fetch, token);
  rememberRoot(root);
  setStatus("Đã vào thư viện của tài khoản này. Ứng dụng chỉ làm việc trong thư mục “Thư Viện Số”.", "ok");
  await listFiles();
}

async function loginGoogle() {
  if (!providerReady("google")) return;
  setStatus("Đang chuẩn bị cửa sổ đăng nhập Google…", "busy");
  try {
    if (!window.google?.accounts?.oauth2) await loadScript("https://accounts.google.com/gsi/client");
    const tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: config.googleClientId,
      scope: "openid profile email https://www.googleapis.com/auth/drive.file",
      callback: async response => {
        if (response.error) { setStatus(`Google từ chối đăng nhập: ${response.error}`, "error"); return; }
        try {
          state.provider = "google"; state.googleToken = response.access_token;
          state.identity = await googleIdentity(fetch, state.googleToken);
          refreshButtons(); await resolveLibrary();
        } catch (error) { handleError(error); }
      },
      error_callback: error => setStatus(`Không mở được cửa sổ Google: ${error?.type || "popup_error"}`, "error")
    });
    tokenClient.requestAccessToken({ prompt: "select_account consent" });
  } catch (error) { handleError(error); }
}
async function loginMicrosoft() {
  if (!providerReady("microsoft")) return;
  try {
    const verifier = randomString(32); const oauthState = randomString(24); const challenge = await pkceChallenge(verifier);
    sessionStorage.setItem("thu-vien-so.pkce", JSON.stringify({ verifier, state: oauthState }));
    window.location.assign(oneDriveAuthorizeUrl({ clientId: config.microsoftClientId, redirectUri, state: oauthState, codeChallenge: challenge }));
  } catch (error) { handleError(error); }
}
async function finishMicrosoftCallback() {
  const params = new URLSearchParams(window.location.search); const code = params.get("code");
  if (!code) return false;
  const savedPkce = JSON.parse(sessionStorage.getItem("thu-vien-so.pkce") || "null");
  if (!savedPkce || !params.get("state") || params.get("state") !== savedPkce.state) { setStatus("Callback Microsoft không hợp lệ: state không khớp [STATE_MISMATCH]", "error"); return true; }
  try {
    setStatus("Đang đổi mã đăng nhập Microsoft…", "busy");
    const token = await exchangeOneDriveCode(fetch, { clientId: config.microsoftClientId, code, redirectUri, codeVerifier: savedPkce.verifier });
    sessionStorage.removeItem("thu-vien-so.pkce"); history.replaceState({}, "", "./");
    state.provider = "microsoft"; state.microsoftToken = token.access_token;
    state.identity = await microsoftIdentity(fetch, state.microsoftToken, token.id_token || "");
    refreshButtons(); await resolveLibrary(); return true;
  } catch (error) { handleError(error); return true; }
}
async function listFiles() {
  try {
    const token = requireSession();
    const result = state.provider === "google" ? await listDriveChildren(fetch, token, state.rootId) : await listOneDriveChildren(fetch, token, state.rootId);
    const items = result.files || result.value || []; const list = $("#fileList"); list.replaceChildren();
    items.forEach(file => { const li = document.createElement("li"); li.textContent = `${file.name} · ${file.size ? `${file.size} byte` : file.mimeType || "thư mục"}`; list.append(li); });
    setStatus(`Đã liệt kê ${items.length} mục trong thư viện.`, "ok");
  } catch (error) { handleError(error); }
}
async function uploadTest() {
  try {
    const token = requireSession(); state.testContent = `File kiểm tra Thư Viện Số\nTạo lúc: ${new Date().toISOString()}`;
    const name = `thu-vien-so-test-${Date.now()}.txt`;
    state.testFile = state.provider === "google" ? await uploadDriveText(fetch, token, state.rootId, name, state.testContent) : await uploadOneDriveText(fetch, token, state.rootId, name, state.testContent);
    setStatus(`Đã upload file kiểm tra “${name}”.`, "ok"); await listFiles();
  } catch (error) { handleError(error); }
}
async function downloadTest() {
  try {
    const token = requireSession(); if (!state.testFile?.id || !state.testContent) throw new Error("Chưa có file kiểm tra trong phiên này");
    const content = state.provider === "google" ? await downloadDriveText(fetch, token, state.rootId, state.testFile.id) : await downloadOneDriveText(fetch, token, state.rootId, state.testFile.id);
    if (content !== state.testContent) throw new Error("Nội dung tải lại không khớp [CONTENT_MISMATCH]");
    setStatus("Đã tải lại và kiểm chứng nội dung khớp.", "ok");
  } catch (error) { handleError(error); }
}
async function deleteTest() {
  try {
    const token = requireSession(); if (!state.testFile?.id) throw new Error("Chưa có file kiểm tra trong phiên này");
    if (state.provider === "google") await deleteDriveFile(fetch, token, state.rootId, state.testFile.id);
    else await deleteOneDriveFile(fetch, token, state.rootId, state.testFile.id);
    state.testFile = null; setStatus("Đã xóa file kiểm tra sau khi xác nhận thư viện.", "ok"); await listFiles();
  } catch (error) { handleError(error); }
}
function clearLibraryDownloads() {
  if (!state.identity) return;
  const prefix = `thu-vien-so.library.${state.identity.libraryKey}.download.`;
  Object.keys(localStorage).filter(key => key.startsWith(prefix)).forEach(key => localStorage.removeItem(key));
}
function logout(provider) {
  if (state.provider !== provider || !tokenFor(provider)) { setStatus("Tài khoản này chưa đăng nhập trên thiết bị.", ""); return; }
  const deleteDownloads = window.confirm("Đăng xuất chỉ ngắt phiên trên thiết bị, sách trên cloud vẫn còn.\n\nBấm OK để xóa luôn bản tải của thư viện này trên thiết bị. Bấm Hủy để giữ bản tải.");
  if (deleteDownloads) clearLibraryDownloads();
  if (provider === "google" && state.googleToken) { try { google.accounts.oauth2.revoke(state.googleToken, () => {}); } catch (_) {} state.googleToken = null; }
  if (provider === "microsoft") state.microsoftToken = null;
  state.provider = null; state.identity = null; state.rootId = null; state.rootName = null; state.testFile = null;
  refreshButtons();
  setStatus(`Đã đăng xuất. ${deleteDownloads ? "Bản tải của thư viện trên thiết bị đã được xóa." : "Bản tải trên thiết bị vẫn được giữ."} Đăng nhập tài khoản khác để đổi thư viện.`, "ok");
}
function handleError(error) {
  if (error.status === 401) {
    const provider = state.provider;
    if (provider === "google") state.googleToken = null;
    if (provider === "microsoft") state.microsoftToken = null;
    state.provider = null; state.identity = null; state.rootId = null; refreshButtons();
    setStatus("Phiên đăng nhập đã hết hạn, cần đăng nhập lại [HTTP_401].", "error"); return;
  }
  setStatus(shortError(error), "error");
}

// Metadata
const metaInputs = { title: "#metaTitle", author: "#metaAuthor", introduction: "#metaIntroduction", isbn: "#metaIsbn" };
function renderMetadata() {
  for (const [key, selector] of Object.entries(metaInputs)) {
    const item = state.metadata[key];
    $(selector).value = item?.value || "";
    $(selector).title = item ? `Nguồn: ${item.source} · độ chắc: ${item.confidence}` : "";
  }
  const cover = state.metadata.cover; const box = $("#metaCover"); box.replaceChildren();
  if (cover?.bytes) {
    const img = document.createElement("img");
    img.src = URL.createObjectURL(new Blob([cover.bytes], { type: cover.mimeType || "image/jpeg" }));
    img.alt = "Ảnh bìa tự tìm"; img.style.cssText = "width:96px;aspect-ratio:2/3;object-fit:cover;border-radius:6px;display:block;margin-bottom:8px";
    box.append(img);
  } else if (cover?.url) {
    const img = document.createElement("img"); img.src = cover.url; img.alt = "Ảnh bìa ứng viên";
    img.style.cssText = "width:96px;aspect-ratio:2/3;object-fit:cover;border-radius:6px;display:block;margin-bottom:8px"; box.append(img);
  }
  const note = document.createElement("div");
  note.textContent = cover ? `Bìa từ ${cover.source} · độ chắc ${cover.confidence}` : (state.metadata.coverNote || "Chưa có bìa.");
  box.append(note);
}
async function readMetadataFile(event) {
  const file = event.target.files?.[0]; if (!file) return;
  try {
    setStatus("Đang đọc thông tin trong file…", "busy");
    state.metadata = await extractEmbeddedMetadata(file); state.dirty = new Set(); state.candidates = [];
    $("#candidateList").replaceChildren(); renderMetadata();
    setStatus("Đã tự điền thông tin tìm được. Kiểm tra và sửa tay nếu cần; phần đã sửa sẽ không bị ghi đè.", "ok");
  } catch (error) { handleError(error); }
}
async function searchMetadata() {
  const query = {
    title: $("#metaTitle").value.trim(), author: $("#metaAuthor").value.trim(), isbn: $("#metaIsbn").value.trim(),
    apiKey: $("#googleBooksKey").value.trim()
  };
  if (!query.title && !query.author && !query.isbn) { setStatus("Cần tên sách, tác giả hoặc ISBN để tìm.", "error"); return; }
  if (!window.confirm("Ứng dụng sẽ gửi tên sách/tác giả/ISBN tới Open Library và Google Books (nếu có API key). Tiếp tục?")) return;
  try {
    setStatus("Đang tìm ứng viên thông tin…", "busy");
    const results = [];
    try { results.push(...await searchOpenLibrary(fetch, query)); } catch (error) { setStatus(`Open Library: ${error.message}`, "error"); }
    if (query.apiKey) {
      localStorage.setItem("thu-vien-so.google-books-api-key", query.apiKey);
      try { results.push(...await searchGoogleBooks(fetch, query)); } catch (error) { setStatus(`Google Books: ${error.message}`, "error"); }
    }
    state.candidates = results;
    const list = $("#candidateList"); list.replaceChildren();
    if (!results.length) { const li = document.createElement("li"); li.textContent = "Không tìm thấy ứng viên. Thông tin hiện tại được giữ nguyên để nhập tay."; list.append(li); }
    results.forEach((candidate, index) => {
      const li = document.createElement("li");
      const text = document.createElement("div");
      text.textContent = `${candidate.title?.value || "Không rõ tên"} — ${candidate.author?.value || "không rõ tác giả"} · nguồn ${candidate.title?.source || candidate.author?.source || "online"} · độ chắc ${candidate.title?.confidence || "medium"}`;
      const button = document.createElement("button"); button.className = "btn"; button.textContent = "Dùng ứng viên này";
      button.addEventListener("click", () => {
        const result = applyCandidate(state.metadata, candidate, state.dirty);
        state.metadata = result.value; renderMetadata();
        setStatus(`Đã áp dụng ứng viên${result.skipped.length ? `; giữ nguyên phần đã sửa tay: ${result.skipped.join(", ")}` : ""}.`, "ok");
      });
      li.append(text, button); list.append(li);
    });
    if (results.length) setStatus(`Tìm thấy ${results.length} ứng viên. Chọn một ứng viên để áp dụng.`, "ok");
  } catch (error) { handleError(error); }
}
async function saveCover() {
  try {
    const token = requireSession();
    if (!state.metadata.cover) throw new Error("Chưa có bìa để lưu");
    let cover = state.metadata.cover;
    if (!cover.bytes && cover.url) cover = await downloadCoverCopy(fetch, cover);
    state.metadata.cover = cover;
    const ext = cover.mimeType?.includes("png") ? "png" : cover.mimeType?.includes("webp") ? "webp" : "jpg";
    const name = `cover-${Date.now()}.${ext}`;
    if (state.provider === "google") await uploadDriveBinary(fetch, token, state.rootId, name, cover.bytes, cover.mimeType);
    else await uploadOneDriveBinary(fetch, token, state.rootId, name, cover.bytes, cover.mimeType);
    renderMetadata(); setStatus("Đã lưu bản sao bìa vào thư mục thư viện.", "ok"); await listFiles();
  } catch (error) { handleError(error); }
}

["googleClientId", "microsoftClientId"].forEach(id => $("#" + id).addEventListener("change", event => { config[id] = event.target.value.trim(); persistConfig(); refreshButtons(); setStatus("Đã lưu Client ID công khai trên trình duyệt này.", "ok"); }));
for (const [key, selector] of Object.entries(metaInputs)) {
  $(selector).addEventListener("input", event => {
    state.dirty.add(key);
    state.metadata[key] = event.target.value ? { value: event.target.value, source: "manual", confidence: "high" } : null;
  });
}
$("#googleBooksKey").value = localStorage.getItem("thu-vien-so.google-books-api-key") || "";
$("#googleLogin").addEventListener("click", loginGoogle); $("#microsoftLogin").addEventListener("click", loginMicrosoft);
$("#googleLogout").addEventListener("click", () => logout("google")); $("#microsoftLogout").addEventListener("click", () => logout("microsoft"));
$("#listFiles").addEventListener("click", listFiles); $("#uploadTest").addEventListener("click", uploadTest);
$("#downloadTest").addEventListener("click", downloadTest); $("#deleteTest").addEventListener("click", deleteTest);
$("#metadataFile").addEventListener("change", readMetadataFile);
$("#searchMetadata").addEventListener("click", searchMetadata);
$("#saveCover").addEventListener("click", saveCover);
$("#clearConfig").addEventListener("click", () => { config.googleClientId = ""; config.microsoftClientId = ""; localStorage.removeItem(storageKey); refreshButtons(); setStatus("Đã xóa Client ID đã lưu.", "ok"); });
refreshButtons(); renderMetadata();
finishMicrosoftCallback();
