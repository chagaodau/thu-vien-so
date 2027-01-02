const GOOGLE_API = "https://www.googleapis.com/drive/v3";
const GOOGLE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const GRAPH_API = "https://graph.microsoft.com/v1.0";
const MS_AUTHORIZE = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MS_TOKEN = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

export class OAuthHttpError extends Error {
  constructor(message, status, code = "http_error", details = "") {
    super(message); this.name = "OAuthHttpError"; this.status = status; this.code = code; this.details = details;
  }
}

export function randomString(bytes = 32, cryptoObject = globalThis.crypto) {
  const values = new Uint8Array(bytes);
  cryptoObject.getRandomValues(values);
  return [...values].map(value => value.toString(16).padStart(2, "0")).join("");
}

export async function pkceChallenge(verifier, cryptoObject = globalThis.crypto) {
  const data = new TextEncoder().encode(verifier);
  const digest = await cryptoObject.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function oneDriveAuthorizeUrl({ clientId, redirectUri, state, codeChallenge, scope = "Files.ReadWrite offline_access openid profile" }) {
  const params = new URLSearchParams({ client_id: clientId, response_type: "code", redirect_uri: redirectUri,
    response_mode: "query", scope, state, code_challenge: codeChallenge, code_challenge_method: "S256" });
  return `${MS_AUTHORIZE}?${params}`;
}

async function parseResponse(response) {
  if (response.ok) return response.status === 204 ? null : response.json();
  let body = "";
  try { body = await response.text(); } catch (_) { /* keep the status */ }
  let parsed;
  try { parsed = JSON.parse(body); } catch (_) { parsed = null; }
  const code = parsed?.error?.code || parsed?.error || `HTTP_${response.status}`;
  const message = parsed?.error?.message || parsed?.error_description || response.statusText || "Yêu cầu tới dịch vụ thất bại";
  throw new OAuthHttpError(message, response.status, String(code), body.slice(0, 240));
}

export async function requestJson(fetchImpl, url, options = {}) {
  return parseResponse(await fetchImpl(url, options));
}

export async function exchangeOneDriveCode(fetchImpl, { clientId, code, redirectUri, codeVerifier }) {
  const body = new URLSearchParams({ client_id: clientId, grant_type: "authorization_code", code,
    redirect_uri: redirectUri, code_verifier: codeVerifier });
  return requestJson(fetchImpl, MS_TOKEN, { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
}

function bearer(token) { return { Authorization: `Bearer ${token}` }; }

export function driveRequest(fetchImpl, token, path, options = {}) {
  return requestJson(fetchImpl, `${GOOGLE_API}${path}`, { ...options, headers: { ...bearer(token), ...options.headers } });
}

export function graphRequest(fetchImpl, token, path, options = {}) {
  return requestJson(fetchImpl, `${GRAPH_API}${path}`, { ...options, headers: { ...bearer(token), ...options.headers } });
}

export async function findOrCreateDriveRoot(fetchImpl, token, name = "Thư Viện Số") {
  const q = `mimeType='application/vnd.google-apps.folder' and name='${name.replace(/'/g, "\\'")}' and trashed=false`;
  const found = await driveRequest(fetchImpl, token, `/files?${new URLSearchParams({ q, pageSize: "20", fields: "files(id,name,mimeType,parents,appProperties)" })}`);
  const marked = found.files?.find(file => file.appProperties?.["thu-vien-so-root"] === "true");
  const root = marked;
  if (root) return root;
  return driveRequest(fetchImpl, token, "/files", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder", appProperties: { "thu-vien-so-root": "true" } }) });
}

export function listDriveChildren(fetchImpl, token, rootId) {
  const q = `'${rootId.replace(/'/g, "\\'")}' in parents and trashed=false`;
  return driveRequest(fetchImpl, token, `/files?${new URLSearchParams({ q, pageSize: "100", orderBy: "folder,name", fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,parents)" })}`);
}

export function driveMetadata(fetchImpl, token, fileId) {
  return driveRequest(fetchImpl, token, `/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,parents,trashed`);
}

export async function assertDriveChild(fetchImpl, token, rootId, fileId) {
  const file = await driveMetadata(fetchImpl, token, fileId);
  if (!file.parents?.includes(rootId) || file.trashed) throw new OAuthHttpError("Tệp không thuộc thư mục gốc", 403, "ROOT_BOUNDARY");
  return file;
}

export async function uploadDriveText(fetchImpl, token, rootId, name, text) {
  const boundary = `-------thu-vien-so-${randomString(12)}`;
  const metadata = JSON.stringify({ name, parents: [rootId], mimeType: "text/plain" });
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: text/plain\r\n\r\n${text}\r\n--${boundary}--`;
  return requestJson(fetchImpl, `${GOOGLE_UPLOAD}?uploadType=multipart&fields=id,name,mimeType,parents`, { method: "POST",
    headers: { ...bearer(token), "Content-Type": `multipart/related; boundary=${boundary}` }, body });
}

export function downloadDriveText(fetchImpl, token, rootId, fileId) {
  return assertDriveChild(fetchImpl, token, rootId, fileId).then(() =>
    fetchImpl(`${GOOGLE_API}/files/${encodeURIComponent(fileId)}?alt=media`, { headers: bearer(token) }).then(async response => {
      if (!response.ok) throw new OAuthHttpError("Không tải được tệp kiểm tra", response.status, `HTTP_${response.status}`);
      return response.text();
    }));
}

export async function deleteDriveFile(fetchImpl, token, rootId, fileId) {
  await assertDriveChild(fetchImpl, token, rootId, fileId);
  return requestJson(fetchImpl, `${GOOGLE_API}/files/${encodeURIComponent(fileId)}`, { method: "DELETE", headers: bearer(token) });
}

export const LIBRARY_FOLDER_NAME = "Thư Viện Số";
export const LIBRARY_MARKER_NAME = ".thu-vien-so.library-marker.json";
export function libraryMarkerContent(libraryId = randomString(16)) {
  return JSON.stringify({ schemaVersion: 1, kind: "thu-vien-so-library", libraryId, app: "Thư Viện Số" }, null, 2);
}
export function parseLibraryMarker(text) {
  try { const data = JSON.parse(text); return data?.kind === "thu-vien-so-library" && data?.schemaVersion === 1 && data?.libraryId ? data : null; }
  catch (_) { return null; }
}
export async function libraryKey(provider, subject, tenant = "") {
  const data = new TextEncoder().encode(`${provider}|${tenant}|${subject}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
export function decodeJwtPayload(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
  } catch (_) { return {}; }
}
export async function googleIdentity(fetchImpl, token) {
  const info = await requestJson(fetchImpl, "https://openidconnect.googleapis.com/v1/userinfo", { headers: bearer(token) });
  if (!info.sub) throw new OAuthHttpError("Google không trả định danh tài khoản", 401, "IDENTITY_MISSING");
  return { provider: "google", subject: info.sub, displayName: info.name || info.email || "Google", libraryKey: await libraryKey("google", info.sub) };
}
export async function microsoftIdentity(fetchImpl, token, idToken = "") {
  const claims = decodeJwtPayload(idToken);
  let subject = claims.oid || claims.sub; let tenant = claims.tid || "";
  let displayName = claims.name || claims.preferred_username || "Microsoft";
  if (!subject) {
    const me = await graphRequest(fetchImpl, token, "/me?$select=id,displayName,userPrincipalName");
    subject = me.id; displayName = me.displayName || me.userPrincipalName || displayName;
  }
  if (!subject) throw new OAuthHttpError("Microsoft không trả định danh tài khoản", 401, "IDENTITY_MISSING");
  return { provider: "microsoft", subject, tenant, displayName, libraryKey: await libraryKey("microsoft", subject, tenant) };
}
export function listOneDriveRootChildren(fetchImpl, token) { return graphRequest(fetchImpl, token, "/me/drive/root/children?$select=id,name,folder,file,parentReference"); }
export async function findOrCreateOneDriveRoot(fetchImpl, token, name = LIBRARY_FOLDER_NAME) {
  const rootChildren = await listOneDriveRootChildren(fetchImpl, token);
  const folders = (rootChildren.value || []).filter(item => item.folder && item.name === name);
  const valid = [];
  for (const folder of folders) {
    const children = await listOneDriveChildren(fetchImpl, token, folder.id);
    const marker = (children.value || []).find(item => item.file && item.name === LIBRARY_MARKER_NAME);
    if (!marker) continue;
    const text = await downloadOneDriveText(fetchImpl, token, folder.id, marker.id);
    const parsed = parseLibraryMarker(text);
    if (parsed) valid.push({ ...folder, markerId: marker.id, libraryId: parsed.libraryId });
  }
  if (valid.length > 1) throw new OAuthHttpError("Có nhiều thư mục Thư Viện Số hợp lệ; cần xử lý thủ công, ứng dụng không tự gộp", 409, "MULTIPLE_LIBRARY_ROOTS");
  if (valid.length === 1) return valid[0];
  if (folders.length) throw new OAuthHttpError("Đã có thư mục “Thư Viện Số” nhưng thiếu dấu nhận diện; chưa tạo thêm để tránh trùng thư viện", 409, "LIBRARY_MARKER_MISSING");
  const root = await graphRequest(fetchImpl, token, "/me/drive/root/children", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }) });
  const marker = await uploadOneDriveText(fetchImpl, token, root.id, LIBRARY_MARKER_NAME, libraryMarkerContent());
  return { ...root, markerId: marker.id };
}
export async function uploadDriveBinary(fetchImpl, token, rootId, name, bytes, mimeType = "application/octet-stream") {
  const boundary = `-------thu-vien-so-${randomString(12)}`;
  const head = new TextEncoder().encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [rootId], mimeType })}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`);
  const tail = new TextEncoder().encode(`\r\n--${boundary}--`);
  const body = new Blob([head, bytes, tail]);
  return requestJson(fetchImpl, `${GOOGLE_UPLOAD}?uploadType=multipart&fields=id,name,mimeType,parents`, { method: "POST",
    headers: { ...bearer(token), "Content-Type": `multipart/related; boundary=${boundary}` }, body });
}
export function uploadOneDriveBinary(fetchImpl, token, rootId, name, bytes, mimeType = "application/octet-stream") {
  return requestJson(fetchImpl, `${GRAPH_API}/me/drive/items/${encodeURIComponent(rootId)}:/${encodeURIComponent(name)}:/content`, {
    method: "PUT", headers: { ...bearer(token), "Content-Type": mimeType }, body: bytes });
}
export function listOneDriveChildren(fetchImpl, token, rootId) { return graphRequest(fetchImpl, token, `/me/drive/items/${encodeURIComponent(rootId)}/children?$select=id,name,size,lastModifiedDateTime,file,folder,parentReference`); }
export async function assertOneDriveChild(fetchImpl, token, rootId, fileId) {
  const item = await graphRequest(fetchImpl, token, `/me/drive/items/${encodeURIComponent(fileId)}?$select=id,name,parentReference,file,folder`);
  if (item.parentReference?.id !== rootId) throw new OAuthHttpError("Tệp không thuộc thư mục gốc", 403, "ROOT_BOUNDARY");
  return item;
}
export async function uploadOneDriveText(fetchImpl, token, rootId, name, text) {
  return requestJson(fetchImpl, `${GRAPH_API}/me/drive/items/${encodeURIComponent(rootId)}:/${encodeURIComponent(name)}:/content`, {
    method: "PUT", headers: { ...bearer(token), "Content-Type": "text/plain; charset=utf-8" }, body: text });
}
export async function downloadOneDriveText(fetchImpl, token, rootId, fileId) {
  await assertOneDriveChild(fetchImpl, token, rootId, fileId);
  const response = await fetchImpl(`${GRAPH_API}/me/drive/items/${encodeURIComponent(fileId)}/content`, { headers: bearer(token) });
  if (!response.ok) throw new OAuthHttpError("Không tải được tệp kiểm tra", response.status, `HTTP_${response.status}`);
  return response.text();
}
export async function deleteOneDriveFile(fetchImpl, token, rootId, fileId) {
  await assertOneDriveChild(fetchImpl, token, rootId, fileId);
  return requestJson(fetchImpl, `${GRAPH_API}/me/drive/items/${encodeURIComponent(fileId)}`, { method: "DELETE", headers: bearer(token) });
}

export const endpoints = { GOOGLE_API, GOOGLE_UPLOAD, GRAPH_API, MS_AUTHORIZE, MS_TOKEN };
