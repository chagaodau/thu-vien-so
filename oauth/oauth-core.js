const GOOGLE_API = "https://www.googleapis.com/drive/v3";
const GOOGLE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const GRAPH_API = "https://graph.microsoft.com/v1.0";
const MS_AUTHORIZE = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MS_TOKEN = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

export const LIBRARY_FOLDER_NAME = "Thư Viện Số";
export const LIBRARY_MARKER_NAME = ".thu-vien-so.library-marker.json";
export const LIBRARY_ROOT_MARKER = "thu-vien-so-root";
export const ITEM_MARKER = "thu-vien-so-item";
export const CATALOG_NAME = "catalog.json";
export const ITEMS_FOLDER_NAME = "items";
export const PAGES_FOLDER_NAME = "Pages";
export const PROGRESS_FOLDER_NAME = "progress";

export class OAuthHttpError extends Error {
  constructor(message, status = 0, code = "http_error", details = "") {
    super(message);
    this.name = "OAuthHttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function randomString(bytes = 32, cryptoObject = globalThis.crypto) {
  if (!cryptoObject?.getRandomValues) throw new Error("Web Crypto không khả dụng");
  const values = new Uint8Array(bytes);
  cryptoObject.getRandomValues(values);
  return [...values].map(value => value.toString(16).padStart(2, "0")).join("");
}

export async function pkceChallenge(verifier, cryptoObject = globalThis.crypto) {
  if (!cryptoObject?.subtle) throw new Error("Web Crypto không khả dụng");
  const data = new TextEncoder().encode(verifier);
  const digest = await cryptoObject.subtle.digest("SHA-256", data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function oneDriveAuthorizeUrl({
  clientId, redirectUri, state, codeChallenge,
  scope = "Files.ReadWrite offline_access openid profile"
}) {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "query",
    scope,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256"
  });
  return `${MS_AUTHORIZE}?${params}`;
}

async function parseResponse(response) {
  if (response.ok) {
    if (response.status === 204) return null;
    const type = response.headers?.get?.("content-type") || "";
    if (type.includes("json")) return response.json();
    const text = await response.text();
    try { return JSON.parse(text); } catch (_) { return text; }
  }

  let body = "";
  try { body = await response.text(); } catch (_) {}
  let parsed = null;
  try { parsed = JSON.parse(body); } catch (_) {}
  const code = parsed?.error?.code || parsed?.error || `HTTP_${response.status}`;
  const message = parsed?.error?.message ||
    parsed?.error_description ||
    response.statusText ||
    "Yêu cầu tới dịch vụ thất bại";
  throw new OAuthHttpError(message, response.status, String(code), body.slice(0, 500));
}

export async function requestJson(fetchImpl, url, options = {}) {
  return parseResponse(await fetchImpl(url, options));
}

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

export function driveRequest(fetchImpl, token, path, options = {}) {
  return requestJson(fetchImpl, `${GOOGLE_API}${path}`, {
    ...options,
    headers: { ...bearer(token), ...options.headers }
  });
}

export function graphRequest(fetchImpl, token, path, options = {}) {
  return requestJson(fetchImpl, `${GRAPH_API}${path}`, {
    ...options,
    headers: { ...bearer(token), ...options.headers }
  });
}

export async function exchangeOneDriveCode(fetchImpl, {
  clientId, code, redirectUri, codeVerifier
}) {
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier
  });
  return requestJson(fetchImpl, MS_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
}

function escapeDriveQuery(value) {
  return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function listDrivePage(fetchImpl, token, {
  q = "", pageToken = "", pageSize = "100",
  fields = "nextPageToken,files(id,name,mimeType,parents,size,modifiedTime,trashed,appProperties)"
} = {}) {
  const params = new URLSearchParams({
    pageSize,
    fields
  });
  if (q) params.set("q", q);
  if (pageToken) params.set("pageToken", pageToken);
  return driveRequest(fetchImpl, token, `/files?${params}`);
}

export async function listAllDriveFiles(fetchImpl, token, options = {}) {
  const files = [];
  let pageToken = "";
  do {
    const page = await listDrivePage(fetchImpl, token, { ...options, pageToken });
    files.push(...(page.files || []));
    pageToken = page.nextPageToken || "";
  } while (pageToken);
  return files;
}

export async function findOrCreateDriveRoot(fetchImpl, token, name = LIBRARY_FOLDER_NAME) {
  const q = [
    "mimeType='application/vnd.google-apps.folder'",
    `name='${escapeDriveQuery(name)}'`,
    "trashed=false"
  ].join(" and ");

  const folders = await listAllDriveFiles(fetchImpl, token, {
    q,
    fields: "nextPageToken,files(id,name,mimeType,parents,trashed,appProperties)"
  });

  const marked = folders.filter(file =>
    file.appProperties?.[LIBRARY_ROOT_MARKER] === "true"
  );

  if (marked.length > 1) {
    throw new OAuthHttpError(
      "Có nhiều thư mục thư viện hợp lệ",
      409,
      "MULTIPLE_LIBRARY_ROOTS"
    );
  }

  if (marked.length === 1) return marked[0];

  if (folders.length > 0) {
    throw new OAuthHttpError(
      "Đã có thư mục cùng tên nhưng thiếu dấu nhận diện",
      409,
      "LIBRARY_MARKER_MISSING"
    );
  }

  return driveRequest(fetchImpl, token, "/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
      appProperties: {
        [LIBRARY_ROOT_MARKER]: "true",
        app: "thu-vien-so",
        schemaVersion: "1"
      }
    })
  });
}

export async function listDriveChildren(fetchImpl, token, rootId, options = {}) {
  const q = `'${escapeDriveQuery(rootId)}' in parents and trashed=false`;
  return listDrivePage(fetchImpl, token, {
    ...options,
    q,
    fields: options.fields ||
      "nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,trashed,appProperties)"
  });
}

export async function listAllDriveChildren(fetchImpl, token, rootId, options = {}) {
  const q = `'${escapeDriveQuery(rootId)}' in parents and trashed=false`;
  return listAllDriveFiles(fetchImpl, token, {
    ...options,
    q,
    fields: options.fields ||
      "nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,trashed,appProperties)"
  });
}

export function driveMetadata(fetchImpl, token, fileId) {
  return driveRequest(
    fetchImpl,
    token,
    `/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,parents,trashed,size,modifiedTime,appProperties`
  );
}

export async function assertDriveChild(fetchImpl, token, rootId, fileId) {
  const file = await driveMetadata(fetchImpl, token, fileId);
  if (file.trashed || !file.parents?.includes(rootId)) {
    throw new OAuthHttpError(
      "Tệp không thuộc thư mục gốc",
      403,
      "ROOT_BOUNDARY"
    );
  }
  return file;
}

function multipartBody(metadata, content, mimeType) {
  const boundary = `-------thu-vien-so-${randomString(12)}`;
  const head =
    `--${boundary}\r\n` +
    "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;

  return {
    boundary,
    body: typeof content === "string"
      ? `${head}${content}${tail}`
      : new Blob([
        new TextEncoder().encode(head),
        content,
        new TextEncoder().encode(tail)
      ])
  };
}

export async function uploadDriveBinary(
  fetchImpl, token, rootId, name, bytes,
  mimeType = "application/octet-stream",
  appProperties = {}
) {
  const { boundary, body } = multipartBody({
    name,
    parents: [rootId],
    mimeType,
    appProperties
  }, bytes, mimeType);

  return requestJson(fetchImpl,
    `${GOOGLE_UPLOAD}?uploadType=multipart&fields=id,name,mimeType,parents,size,modifiedTime,appProperties`,
    {
      method: "POST",
      headers: {
        ...bearer(token),
        "Content-Type": `multipart/related; boundary=${boundary}`
      },
      body
    }
  );
}

export async function uploadDriveText(
  fetchImpl, token, rootId, name, text,
  appProperties = {}
) {
  const { boundary, body } = multipartBody({
    name,
    parents: [rootId],
    mimeType: "text/plain; charset=utf-8",
    appProperties
  }, text, "text/plain; charset=utf-8");

  return requestJson(fetchImpl,
    `${GOOGLE_UPLOAD}?uploadType=multipart&fields=id,name,mimeType,parents,size,modifiedTime,appProperties`,
    {
      method: "POST",
      headers: {
        ...bearer(token),
        "Content-Type": `multipart/related; boundary=${boundary}`
      },
      body
    }
  );
}

export async function uploadDriveJson(
  fetchImpl, token, rootId, name, value,
  appProperties = {}
) {
  return uploadDriveText(
    fetchImpl,
    token,
    rootId,
    name,
    JSON.stringify(value, null, 2),
    { contentKind: "json", ...appProperties }
  );
}

export async function updateDriveBinaryContent(
  fetchImpl,
  token,
  rootId,
  fileId,
  bytes,
  mimeType = "application/octet-stream"
) {
  await assertDriveChild(fetchImpl, token, rootId, fileId);
  return requestJson(
    fetchImpl,
    `${GOOGLE_UPLOAD}/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,parents,size,modifiedTime,appProperties`,
    {
      method: "PATCH",
      headers: { ...bearer(token), "Content-Type": mimeType },
      body: bytes
    }
  );
}

export async function upsertDriveBinary(
  fetchImpl,
  token,
  rootId,
  name,
  bytes,
  mimeType = "application/octet-stream",
  appProperties = {}
) {
  const children = await listAllDriveChildren(fetchImpl, token, rootId);
  const expectedKind = appProperties.contentKind;
  const itemId = appProperties.itemId;
  const matches = children.filter(file =>
    file.appProperties?.contentKind === expectedKind &&
    (itemId
      ? file.appProperties?.itemId === itemId
      : file.name === name)
  );
  if (matches.length > 1) {
    throw new OAuthHttpError(
      `Có nhiều file quản lý cùng tên ${name}`,
      409,
      "MULTIPLE_MANAGED_FILES"
    );
  }
  if (matches.length === 1) {
    return updateDriveBinaryContent(
      fetchImpl, token, rootId, matches[0].id, bytes, mimeType
    );
  }
  return uploadDriveBinary(
    fetchImpl, token, rootId, name, bytes, mimeType,
    { contentKind: expectedKind, ...appProperties }
  );
}

function isKnownDriveChild(file, rootId, fileId) {
  return file?.id === fileId && !file.trashed && file.parents?.includes(rootId);
}

export async function downloadDriveBinary(
  fetchImpl, token, rootId, fileId, knownFile = null
) {
  if (!isKnownDriveChild(knownFile, rootId, fileId)) {
    await assertDriveChild(fetchImpl, token, rootId, fileId);
  }
  const response = await fetchImpl(
    `${GOOGLE_API}/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: bearer(token) }
  );
  if (!response.ok) {
    throw new OAuthHttpError(
      "Không tải được tệp",
      response.status,
      `HTTP_${response.status}`
    );
  }
  return new Uint8Array(await response.arrayBuffer());
}

export async function downloadDriveText(
  fetchImpl, token, rootId, fileId, knownFile = null
) {
  const bytes = await downloadDriveBinary(
    fetchImpl, token, rootId, fileId, knownFile
  );
  return new TextDecoder().decode(bytes);
}

export async function downloadDriveJson(
  fetchImpl, token, rootId, fileId, knownFile = null
) {
  const text = await downloadDriveText(
    fetchImpl, token, rootId, fileId, knownFile
  );
  try {
    return JSON.parse(text);
  } catch (_) {
    throw new OAuthHttpError("Metadata JSON không hợp lệ", 422, "INVALID_JSON");
  }
}

export async function updateDriveMetadata(
  fetchImpl, token, rootId, fileId, metadata
) {
  await assertDriveChild(fetchImpl, token, rootId, fileId);
  return driveRequest(fetchImpl, token,
    `/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,parents,size,modifiedTime,appProperties`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(metadata)
    }
  );
}

export async function deleteDriveFile(fetchImpl, token, rootId, fileId) {
  await assertDriveChild(fetchImpl, token, rootId, fileId);
  return requestJson(fetchImpl,
    `${GOOGLE_API}/files/${encodeURIComponent(fileId)}`,
    { method: "DELETE", headers: bearer(token) }
  );
}

export function libraryMarkerContent(libraryId = randomString(16)) {
  return JSON.stringify({
    schemaVersion: 1,
    kind: "thu-vien-so-library",
    libraryId,
    app: "Thư Viện Số"
  }, null, 2);
}

export function parseLibraryMarker(text) {
  try {
    const data = JSON.parse(text);
    return data?.kind === "thu-vien-so-library" &&
      data?.schemaVersion === 1 &&
      typeof data.libraryId === "string" &&
      data.libraryId.length > 0
      ? data
      : null;
  } catch (_) {
    return null;
  }
}

export async function libraryKey(provider, subject, tenant = "") {
  if (!globalThis.crypto?.subtle) throw new Error("Web Crypto không khả dụng");
  const data = new TextEncoder().encode(`${provider}|${tenant}|${subject}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map(x => x.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

export function decodeJwtPayload(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
  } catch (_) {
    return {};
  }
}

export async function googleIdentity(fetchImpl, token) {
  const info = await requestJson(
    fetchImpl,
    "https://openidconnect.googleapis.com/v1/userinfo",
    { headers: bearer(token) }
  );
  if (!info.sub) {
    throw new OAuthHttpError(
      "Google không trả định danh tài khoản",
      401,
      "IDENTITY_MISSING"
    );
  }
  return {
    provider: "google",
    subject: info.sub,
    displayName: info.name || info.email || "Google",
    libraryKey: await libraryKey("google", info.sub)
  };
}

export async function microsoftIdentity(fetchImpl, token, idToken = "") {
  const claims = decodeJwtPayload(idToken);
  let subject = claims.oid || claims.sub;
  const tenant = claims.tid || "";
  let displayName = claims.name || claims.preferred_username || "Microsoft";

  if (!subject) {
    const me = await graphRequest(
      fetchImpl,
      token,
      "/me?$select=id,displayName,userPrincipalName"
    );
    subject = me.id;
    displayName = me.displayName || me.userPrincipalName || displayName;
  }

  if (!subject) {
    throw new OAuthHttpError(
      "Microsoft không trả định danh tài khoản",
      401,
      "IDENTITY_MISSING"
    );
  }

  return {
    provider: "microsoft",
    subject,
    tenant,
    displayName,
    libraryKey: await libraryKey("microsoft", subject, tenant)
  };
}

export function listOneDriveRootChildren(fetchImpl, token) {
  return graphRequest(
    fetchImpl,
    token,
    "/me/drive/root/children?$select=id,name,folder,file,parentReference"
  );
}

export async function findOrCreateOneDriveRoot(
  fetchImpl, token, name = LIBRARY_FOLDER_NAME
) {
  const rootChildren = await listOneDriveRootChildren(fetchImpl, token);
  const folders = (rootChildren.value || [])
    .filter(item => item.folder && item.name === name);
  const valid = [];

  for (const folder of folders) {
    const children = await listOneDriveChildren(fetchImpl, token, folder.id);
    const marker = (children.value || [])
      .find(item => item.file && item.name === LIBRARY_MARKER_NAME);
    if (!marker) continue;
    const text = await downloadOneDriveText(
      fetchImpl, token, folder.id, marker.id
    );
    const parsed = parseLibraryMarker(text);
    if (parsed) valid.push({
      ...folder,
      markerId: marker.id,
      libraryId: parsed.libraryId
    });
  }

  if (valid.length > 1) {
    throw new OAuthHttpError(
      "Có nhiều thư mục Thư Viện Số hợp lệ",
      409,
      "MULTIPLE_LIBRARY_ROOTS"
    );
  }
  if (valid.length === 1) return valid[0];
  if (folders.length) {
    throw new OAuthHttpError(
      "Đã có thư mục Thư Viện Số nhưng thiếu dấu nhận diện",
      409,
      "LIBRARY_MARKER_MISSING"
    );
  }

  const root = await graphRequest(
    fetchImpl,
    token,
    "/me/drive/root/children",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        folder: {},
        "@microsoft.graph.conflictBehavior": "fail"
      })
    }
  );
  const marker = await uploadOneDriveText(
    fetchImpl,
    token,
    root.id,
    LIBRARY_MARKER_NAME,
    libraryMarkerContent()
  );
  return { ...root, markerId: marker.id };
}

export function listOneDriveChildren(fetchImpl, token, rootId) {
  return graphRequest(
    fetchImpl,
    token,
    `/me/drive/items/${encodeURIComponent(rootId)}/children` +
    "?$select=id,name,size,lastModifiedDateTime,file,folder,parentReference"
  );
}

export async function assertOneDriveChild(fetchImpl, token, rootId, fileId) {
  const item = await graphRequest(
    fetchImpl,
    token,
    `/me/drive/items/${encodeURIComponent(fileId)}` +
    "?$select=id,name,parentReference,file,folder"
  );
  if (item.parentReference?.id !== rootId) {
    throw new OAuthHttpError(
      "Tệp không thuộc thư mục gốc",
      403,
      "ROOT_BOUNDARY"
    );
  }
  return item;
}

export function uploadOneDriveBinary(
  fetchImpl, token, rootId, name, bytes,
  mimeType = "application/octet-stream"
) {
  return requestJson(
    fetchImpl,
    `${GRAPH_API}/me/drive/items/${encodeURIComponent(rootId)}:` +
    `/${encodeURIComponent(name)}:/content`,
    {
      method: "PUT",
      headers: { ...bearer(token), "Content-Type": mimeType },
      body: bytes
    }
  );
}

export function uploadOneDriveText(fetchImpl, token, rootId, name, text) {
  return uploadOneDriveBinary(
    fetchImpl, token, rootId, name, text, "text/plain; charset=utf-8"
  );
}

export async function downloadOneDriveText(fetchImpl, token, rootId, fileId) {
  await assertOneDriveChild(fetchImpl, token, rootId, fileId);
  const response = await fetchImpl(
    `${GRAPH_API}/me/drive/items/${encodeURIComponent(fileId)}/content`,
    { headers: bearer(token) }
  );
  if (!response.ok) {
    throw new OAuthHttpError(
      "Không tải được tệp",
      response.status,
      `HTTP_${response.status}`
    );
  }
  return response.text();
}

export async function deleteOneDriveFile(fetchImpl, token, rootId, fileId) {
  await assertOneDriveChild(fetchImpl, token, rootId, fileId);
  return requestJson(
    fetchImpl,
    `${GRAPH_API}/me/drive/items/${encodeURIComponent(fileId)}`,
    { method: "DELETE", headers: bearer(token) }
  );
}

export const endpoints = {
  GOOGLE_API,
  GOOGLE_UPLOAD,
  GRAPH_API,
  MS_AUTHORIZE,
  MS_TOKEN
};

export async function updateDriveTextContent(
  fetchImpl,
  token,
  rootId,
  fileId,
  text,
  mimeType = "text/plain; charset=utf-8"
) {
  await assertDriveChild(fetchImpl, token, rootId, fileId);

  return requestJson(
    fetchImpl,
    `${GOOGLE_UPLOAD}/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,parents,size,modifiedTime,appProperties`,
    {
      method: "PATCH",
      headers: {
        ...bearer(token),
        "Content-Type": mimeType
      },
      body: text
    }
  );
}

export async function upsertDriveJson(
  fetchImpl,
  token,
  rootId,
  name,
  value,
  appProperties = {}
) {
  const children = await listAllDriveChildren(fetchImpl, token, rootId);
  const expectedKind = appProperties.contentKind;
  const matches = children.filter(file =>
    file.name === name && (
      file.appProperties?.contentKind === expectedKind ||
      (file.appProperties?.contentKind === "json" && (
        file.name === CATALOG_NAME ||
        /^progress-[^/]+\.json$/.test(file.name) ||
        /^item-[^/]+\.json$/.test(file.name)
      ))
    )
  );

  if (matches.length > 1) {
    throw new OAuthHttpError(
      `Có nhiều file quản lý cùng tên ${name}`,
      409,
      "MULTIPLE_MANAGED_FILES"
    );
  }

  const text = JSON.stringify(value, null, 2);

  if (matches.length === 1) {
    return updateDriveTextContent(
      fetchImpl,
      token,
      rootId,
      matches[0].id,
      text,
      "application/json; charset=utf-8"
    );
  }

  return uploadDriveJson(
    fetchImpl,
    token,
    rootId,
    name,
    value,
    appProperties
  );
}

export async function ensureLibraryMarker(fetchImpl, token, rootId) {
  const children = await listAllDriveChildren(fetchImpl, token, rootId);
  const markers = children.filter(file =>
    file.name === LIBRARY_MARKER_NAME &&
    file.appProperties?.contentKind === "library-marker"
  );

  if (markers.length > 1) {
    throw new OAuthHttpError(
      "Có nhiều marker thư viện",
      409,
      "MULTIPLE_LIBRARY_MARKERS"
    );
  }

  if (markers.length === 1) {
    const marker = await downloadDriveText(fetchImpl, token, rootId, markers[0].id);
    const parsed = parseLibraryMarker(marker);
    if (!parsed) {
      throw new OAuthHttpError(
        "Marker thư viện không hợp lệ",
        422,
        "LIBRARY_MARKER_INVALID"
      );
    }
    return markers[0];
  }

  return uploadDriveText(
    fetchImpl,
    token,
    rootId,
    LIBRARY_MARKER_NAME,
    libraryMarkerContent(),
    { contentKind: "library-marker", schemaVersion: "1" }
  );
}
