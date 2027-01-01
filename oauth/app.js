import { OAUTH_CONFIG } from "./config.js";
import {
  randomString, pkceChallenge, oneDriveAuthorizeUrl, exchangeOneDriveCode,
  findOrCreateDriveRoot, listDriveChildren, uploadDriveText, downloadDriveText, deleteDriveFile,
  listOneDriveRootChildren, createOneDriveRoot, listOneDriveChildren, uploadOneDriveText,
  downloadOneDriveText, deleteOneDriveFile, OAuthHttpError
} from "./oauth-core.js";

const $ = selector => document.querySelector(selector);
const storageKey = "thu-vien-so.oauth.client-ids";
const redirectUri = new URL("../", window.location.href).href;
const state = { provider: null, googleToken: null, microsoftToken: null, rootId: null, rootName: null, testFile: null, testContent: null };
const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
const config = { googleClientId: saved.googleClientId || OAUTH_CONFIG.googleClientId || "", microsoftClientId: saved.microsoftClientId || OAUTH_CONFIG.microsoftClientId || "" };

function setStatus(message, type = "") { const node = $("#status"); node.textContent = message; node.className = `status ${type}`; }
function shortError(error) { return `${error.message || "Lỗi không xác định"} [${error.code || `HTTP_${error.status || "?"}`}]`; }
function providerReady(provider) { return provider === "google" ? Boolean(config.googleClientId) : Boolean(config.microsoftClientId); }
function tokenFor(provider) { return provider === "google" ? state.googleToken : state.microsoftToken; }
function persistConfig() { localStorage.setItem(storageKey, JSON.stringify(config)); }
function refreshButtons() {
  $("#googleClientId").value = config.googleClientId; $("#microsoftClientId").value = config.microsoftClientId;
  $("#googleLogin").disabled = !providerReady("google"); $("#microsoftLogin").disabled = !providerReady("microsoft");
  $("#googleState").textContent = state.googleToken ? "Đã đăng nhập Google" : (providerReady("google") ? "Đã cấu hình · sẵn sàng đăng nhập" : "Chưa cấu hình · nhập Client ID để bật đăng nhập");
  $("#microsoftState").textContent = state.microsoftToken ? "Đã đăng nhập Microsoft" : (providerReady("microsoft") ? "Đã cấu hình · sẵn sàng đăng nhập" : "Chưa cấu hình · nhập Application ID để bật đăng nhập");
}
function requireToken() { const token = tokenFor(state.provider); if (!token) throw new Error("Chưa đăng nhập nhà cung cấp"); return token; }
function requireSession() { const token = requireToken(); if (!state.rootId) throw new Error("Chưa chọn thư mục gốc"); return token; }
function rememberRoot(id, name) { state.rootId = id; state.rootName = name; localStorage.setItem(`thu-vien-so.root.${state.provider}`, JSON.stringify({ id, name })); $("#rootState").textContent = `Đã chọn root: ${name} (${id})`; }
function restoreRoot() { if (!state.provider) return; const item = JSON.parse(localStorage.getItem(`thu-vien-so.root.${state.provider}`) || "null"); if (item) rememberRoot(item.id, item.name); }
function loadScript(src) { return new Promise((resolve, reject) => { const script = document.createElement("script"); script.src = src; script.async = true; script.onload = resolve; script.onerror = () => reject(new Error("Không tải được thư viện đăng nhập Google")); document.head.append(script); }); }

async function loginGoogle() {
  if (!providerReady("google")) return;
  setStatus("Đang chuẩn bị cửa sổ đăng nhập Google…", "busy");
  try {
    if (!window.google?.accounts?.oauth2) await loadScript("https://accounts.google.com/gsi/client");
    const tokenClient = google.accounts.oauth2.initTokenClient({ client_id: config.googleClientId, scope: "https://www.googleapis.com/auth/drive.file", callback: response => {
      if (response.error) { setStatus(`Google từ chối đăng nhập: ${response.error}`, "error"); return; }
      state.provider = "google"; state.googleToken = response.access_token; refreshButtons(); setStatus("Đã đăng nhập Google. Đang tìm thư mục gốc…", "ok");
      findOrCreateDriveRoot(fetch, state.googleToken).then(root => { rememberRoot(root.id, root.name); return listFiles(); }).catch(handleError);
    }, error_callback: error => setStatus(`Không mở được cửa sổ Google: ${error?.type || "popup_error"}`, "error") });
    tokenClient.requestAccessToken({ prompt: state.googleToken ? "" : "consent" });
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
    sessionStorage.removeItem("thu-vien-so.pkce"); history.replaceState({}, "", "./"); state.provider = "microsoft"; state.microsoftToken = token.access_token; refreshButtons();
    setStatus("Đã đăng nhập Microsoft. Chọn thư mục gốc ở cấp OneDrive…", "ok"); await loadMicrosoftRoots(); restoreRoot(); return true;
  } catch (error) { handleError(error); return true; }
}
async function loadMicrosoftRoots() {
  const result = await listOneDriveRootChildren(fetch, state.microsoftToken); const select = $("#rootSelect"); select.replaceChildren();
  (result.value || []).filter(item => item.folder).forEach(item => { const option = new Option(item.name, item.id); option.dataset.name = item.name; select.add(option); });
  if (!select.options.length) select.add(new Option("Chưa có thư mục cấp gốc", ""));
}
async function chooseRoot() {
  try {
    requireToken();
    if (state.provider === "google") { const root = await findOrCreateDriveRoot(fetch, state.googleToken); rememberRoot(root.id, root.name); }
    else { const option = $("#rootSelect").selectedOptions[0]; if (!option?.value) throw new Error("Chưa chọn thư mục cấp gốc OneDrive"); rememberRoot(option.value, option.dataset.name || option.textContent); }
    setStatus(`Đã khóa thao tác trong thư mục gốc “${state.rootName}”.`, "ok");
  } catch (error) { handleError(error); }
}
async function createRoot() {
  try { if (state.provider !== "microsoft") throw new Error("Tạo thư mục cấp gốc ở bước này dành cho OneDrive"); requireToken(); const root = await createOneDriveRoot(fetch, state.microsoftToken); rememberRoot(root.id, root.name); await loadMicrosoftRoots(); setStatus(`Đã tạo và chọn “${root.name}”.`, "ok"); }
  catch (error) { handleError(error); }
}
async function listFiles() {
  try { const token = requireSession(); const result = state.provider === "google" ? await listDriveChildren(fetch, token, state.rootId) : await listOneDriveChildren(fetch, token, state.rootId); const list = $("#fileList"); list.replaceChildren(); (result.files || result.value || []).forEach(file => { const li = document.createElement("li"); li.textContent = `${file.name} · ${file.size ? `${file.size} byte` : file.mimeType || "thư mục"}`; list.append(li); }); setStatus(`Đã liệt kê ${(result.files || result.value || []).length} mục trong root.`, "ok"); }
  catch (error) { handleError(error); }
}
async function uploadTest() {
  try { const token = requireSession(); state.testContent = `File kiểm tra Thư Viện Số\nTạo lúc: ${new Date().toISOString()}`; const name = `thu-vien-so-test-${Date.now()}.txt`; state.testFile = state.provider === "google" ? await uploadDriveText(fetch, token, state.rootId, name, state.testContent) : await uploadOneDriveText(fetch, token, state.rootId, name, state.testContent); setStatus(`Đã upload file kiểm tra “${name}”.`, "ok"); await listFiles(); }
  catch (error) { handleError(error); }
}
async function downloadTest() {
  try { const token = requireSession(); if (!state.testFile?.id || !state.testContent) throw new Error("Chưa có file kiểm tra trong phiên này"); const content = state.provider === "google" ? await downloadDriveText(fetch, token, state.rootId, state.testFile.id) : await downloadOneDriveText(fetch, token, state.rootId, state.testFile.id); if (content !== state.testContent) throw new Error("Nội dung tải lại không khớp [CONTENT_MISMATCH]"); setStatus("Đã tải lại và kiểm chứng nội dung khớp.", "ok"); }
  catch (error) { handleError(error); }
}
async function deleteTest() {
  try { const token = requireSession(); if (!state.testFile?.id) throw new Error("Chưa có file kiểm tra trong phiên này"); if (state.provider === "google") await deleteDriveFile(fetch, token, state.rootId, state.testFile.id); else await deleteOneDriveFile(fetch, token, state.rootId, state.testFile.id); state.testFile = null; setStatus("Đã xóa file kiểm tra sau khi xác nhận root.", "ok"); await listFiles(); }
  catch (error) { handleError(error); }
}
function logout(provider) {
  if (provider === "google" && state.googleToken) { try { google.accounts.oauth2.revoke(state.googleToken, () => {}); } catch (_) {} state.googleToken = null; }
  if (provider === "microsoft") state.microsoftToken = null;
  if (state.provider === provider) { state.provider = null; state.rootId = null; state.rootName = null; }
  refreshButtons(); setStatus(`Đã đăng xuất ${provider === "google" ? "Google" : "Microsoft"}; token trong bộ nhớ đã xóa.`, "ok");
}
function handleError(error) { if (error.status === 401) { const provider = state.provider; if (provider) logout(provider); setStatus("Phiên đăng nhập đã hết hạn, cần đăng nhập lại [HTTP_401].", "error"); return; } setStatus(shortError(error), "error"); }

["googleClientId", "microsoftClientId"].forEach(id => $("#" + id).addEventListener("change", event => { config[id] = event.target.value.trim(); persistConfig(); refreshButtons(); setStatus("Đã lưu Client ID công khai trên trình duyệt này.", "ok"); }));
$("#googleLogin").addEventListener("click", loginGoogle); $("#microsoftLogin").addEventListener("click", loginMicrosoft);
$("#googleLogout").addEventListener("click", () => logout("google")); $("#microsoftLogout").addEventListener("click", () => logout("microsoft"));
$("#chooseRoot").addEventListener("click", chooseRoot); $("#createRoot").addEventListener("click", createRoot); $("#listFiles").addEventListener("click", listFiles); $("#uploadTest").addEventListener("click", uploadTest); $("#downloadTest").addEventListener("click", downloadTest); $("#deleteTest").addEventListener("click", deleteTest);
$("#clearConfig").addEventListener("click", () => { config.googleClientId = ""; config.microsoftClientId = ""; localStorage.removeItem(storageKey); refreshButtons(); setStatus("Đã xóa Client ID đã lưu.", "ok"); });
refreshButtons();
finishMicrosoftCallback();
