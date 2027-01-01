import test from "node:test";
import assert from "node:assert/strict";
import {
  pkceChallenge, oneDriveAuthorizeUrl, exchangeOneDriveCode, driveRequest, graphRequest,
  listDriveChildren, assertDriveChild, assertOneDriveChild, uploadDriveText, OAuthHttpError
} from "../oauth/oauth-core.js";

const vectorVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const vectorChallenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

test("PKCE S256 tạo đúng challenge vector", async () => {
  assert.equal(await pkceChallenge(vectorVerifier), vectorChallenge);
});

test("URL authorize OneDrive chứa PKCE, state và không có secret", () => {
  const url = new URL(oneDriveAuthorizeUrl({ clientId: "client-id", redirectUri: "https://example.test/", state: "state-1", codeChallenge: "challenge-1" }));
  assert.equal(url.hostname, "login.microsoftonline.com");
  assert.equal(url.searchParams.get("client_id"), "client-id");
  assert.equal(url.searchParams.get("state"), "state-1");
  assert.equal(url.searchParams.get("code_challenge"), "challenge-1");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("client_secret"), null);
});

test("đổi code OneDrive gửi code_verifier nhưng không gửi client_secret", async () => {
  let request;
  const fetchMock = async (url, options) => { request = { url, options }; return new Response(JSON.stringify({ access_token: "memory-token" }), { status: 200 }); };
  const result = await exchangeOneDriveCode(fetchMock, { clientId: "client-id", code: "code-1", redirectUri: "https://example.test/", codeVerifier: "verifier-1" });
  const body = new URLSearchParams(request.options.body);
  assert.equal(result.access_token, "memory-token");
  assert.equal(body.get("code_verifier"), "verifier-1");
  assert.equal(body.get("client_secret"), null);
});

test("Drive request dùng URL v3 và Bearer header", async () => {
  let request;
  const fetchMock = async (url, options) => { request = { url, options }; return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  await driveRequest(fetchMock, "drive-token", "/files?q=test");
  assert.equal(request.url, "https://www.googleapis.com/drive/v3/files?q=test");
  assert.equal(request.options.headers.Authorization, "Bearer drive-token");
});

test("Graph request dùng URL v1.0 và Bearer header", async () => {
  let request;
  const fetchMock = async (url, options) => { request = { url, options }; return new Response(JSON.stringify({ ok: true }), { status: 200 }); };
  await graphRequest(fetchMock, "graph-token", "/me/drive/root/children");
  assert.equal(request.url, "https://graph.microsoft.com/v1.0/me/drive/root/children");
  assert.equal(request.options.headers.Authorization, "Bearer graph-token");
});

test("liệt kê Drive giới hạn truy vấn ở root", async () => {
  let url;
  const fetchMock = async (requestUrl) => { url = new URL(requestUrl); return new Response(JSON.stringify({ files: [] }), { status: 200 }); };
  await listDriveChildren(fetchMock, "token", "root-123");
  assert.match(url.searchParams.get("q"), /'root-123' in parents/);
  assert.equal(url.searchParams.get("q").includes("trashed=false"), true);
});

test("Drive từ chối tải/xóa khi file không thuộc root", async () => {
  const fetchMock = async () => new Response(JSON.stringify({ id: "file", parents: ["other"], trashed: false }), { status: 200 });
  await assert.rejects(() => assertDriveChild(fetchMock, "token", "root", "file"), error => error instanceof OAuthHttpError && error.code === "ROOT_BOUNDARY");
});

test("OneDrive từ chối thao tác khi parentReference khác root", async () => {
  const fetchMock = async () => new Response(JSON.stringify({ id: "file", parentReference: { id: "other" } }), { status: 200 });
  await assert.rejects(() => assertOneDriveChild(fetchMock, "token", "root", "file"), error => error instanceof OAuthHttpError && error.code === "ROOT_BOUNDARY");
});

test("upload Drive có multipart metadata và nội dung", async () => {
  let request;
  const fetchMock = async (url, options) => { request = { url, options }; return new Response(JSON.stringify({ id: "new-file" }), { status: 200 }); };
  await uploadDriveText(fetchMock, "token", "root", "kiểm tra.txt", "nội dung kiểm tra");
  assert.match(request.url, /uploadType=multipart/);
  assert.match(request.options.headers["Content-Type"], /multipart\/related; boundary=/);
  assert.match(request.options.body, /thu-vien-so/);
  assert.match(request.options.body, /nội dung kiểm tra/);
});

test("HTTP lỗi được chuyển thành OAuthHttpError có mã", async () => {
  const fetchMock = async () => new Response(JSON.stringify({ error: { code: "invalid_grant", message: "Mã hết hạn" } }), { status: 400 });
  await assert.rejects(() => driveRequest(fetchMock, "token", "/files"), error => error instanceof OAuthHttpError && error.status === 400 && error.code === "invalid_grant");
});
