import test from "node:test";
import assert from "node:assert/strict";
import { parseFilename, extractEmbeddedMetadata, applyCandidate, searchOpenLibrary, searchGoogleBooks } from "../oauth/metadata-core.js";
import { findOrCreateOneDriveRoot, libraryMarkerContent, parseLibraryMarker, libraryKey } from "../oauth/oauth-core.js";

function storedZip(files) {
  const encoder = new TextEncoder(); const chunks = []; const central = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = typeof content === "string" ? encoder.encode(content) : content;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(8, 0, true);
    local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(10, 0, true);
    cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((sum, x) => sum + x.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true);
  end.setUint16(10, Object.keys(files).length, true); end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, x) => sum + x.length, 0)); let pos = 0;
  for (const chunk of all) { out.set(chunk, pos); pos += chunk.length; }
  return out.buffer;
}
const fakeFile = (name, buffer) => ({ name, arrayBuffer: async () => buffer });

test("suy tên sách, tác giả và tập từ tên file", () => {
  const result = parseFilename("Kiếm Hiệp Hay - Tác Giả A (Tập 3).epub");
  assert.equal(result.title.value, "Kiếm Hiệp Hay");
  assert.equal(result.author.value, "Tác Giả A");
  assert.equal(result.volume.value, "3");
  assert.equal(result.title.confidence, "low");
});

test("EPUB đọc OPF và bìa nhúng", async () => {
  const zip = storedZip({
    "META-INF/container.xml": '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    "OEBPS/content.opf": '<package><metadata><dc:title>Sách Mẫu</dc:title><dc:creator>Người Viết</dc:creator><dc:description>Giới thiệu mẫu</dc:description><dc:identifier>urn:isbn:978-604-000-000-1</dc:identifier><meta name="cover" content="cover"/></metadata><manifest><item id="cover" href="cover.jpg" media-type="image/jpeg"/></manifest></package>',
    "OEBPS/cover.jpg": new Uint8Array([255, 216, 255, 217])
  });
  const result = await extractEmbeddedMetadata(fakeFile("mau.epub", zip));
  assert.equal(result.title.value, "Sách Mẫu");
  assert.equal(result.author.value, "Người Viết");
  assert.equal(result.isbn.value, "9786040000001");
  assert.equal(result.cover.bytes.length, 4);
});

test("CBZ đọc ComicInfo và ảnh đầu", async () => {
  const zip = storedZip({
    "ComicInfo.xml": "<ComicInfo><Series>Truyện Mẫu</Series><Writer>Họa Sĩ</Writer><Volume>2</Volume><Summary>Tóm tắt</Summary></ComicInfo>",
    "002.jpg": new Uint8Array([2]), "001.jpg": new Uint8Array([1])
  });
  const result = await extractEmbeddedMetadata(fakeFile("truyen.cbz", zip));
  assert.equal(result.title.value, "Truyện Mẫu");
  assert.equal(result.volume.value, "2");
  assert.deepEqual([...result.cover.bytes], [1]);
});

test("PDF đọc Info metadata, không giả vờ có bìa", async () => {
  const pdf = new TextEncoder().encode("%PDF-1.4\n<< /Title (Sach PDF) /Author (Tac Gia) /Subject (Gioi thieu) >>");
  const result = await extractEmbeddedMetadata(fakeFile("sach.pdf", pdf.buffer));
  assert.equal(result.title.value, "Sach PDF");
  assert.equal(result.cover, undefined);
  assert.match(result.coverNote, /Chưa trích bìa/);
});

test("ứng viên online không ghi đè trường sửa tay", () => {
  const current = { title: { value: "Tên đã sửa", source: "manual", confidence: "high" } };
  const candidate = { title: { value: "Tên online", source: "openlibrary", confidence: "medium" }, author: { value: "Tác giả", source: "openlibrary", confidence: "medium" } };
  const result = applyCandidate(current, candidate, new Set(["title"]));
  assert.equal(result.value.title.value, "Tên đã sửa");
  assert.equal(result.value.author.value, "Tác giả");
  assert.deepEqual(result.skipped, ["title"]);
});

test("Open Library mock trả ứng viên có nguồn và bìa", async () => {
  const fetchMock = async url => {
    assert.match(url, /openlibrary\.org\/search\.json/);
    return new Response(JSON.stringify({ docs: [{ title: "Sách", author_name: ["Tác giả"], cover_i: 123, isbn: ["978"] }] }), { status: 200 });
  };
  const [candidate] = await searchOpenLibrary(fetchMock, { isbn: "978" });
  assert.equal(candidate.title.source, "openlibrary");
  assert.match(candidate.cover.url, /covers\.openlibrary\.org/);
});

test("Google Books không gọi khi chưa có API key", async () => {
  await assert.rejects(() => searchGoogleBooks(async () => { throw new Error("không được gọi"); }, { title: "Sách" }), /cần API key/);
});

test("marker thư viện hợp lệ và libraryKey tách provider/tenant", async () => {
  assert.equal(parseLibraryMarker(libraryMarkerContent("abc")).libraryId, "abc");
  assert.notEqual(await libraryKey("google", "same"), await libraryKey("microsoft", "same"));
  assert.notEqual(await libraryKey("microsoft", "same", "tenant-a"), await libraryKey("microsoft", "same", "tenant-b"));
});

test("OneDrive nhận lại đúng thư mục có marker, không chọn thư mục thường", async () => {
  const calls = [];
  const fetchMock = async url => {
    calls.push(url);
    if (url.endsWith("/me/drive/root/children?$select=id,name,folder,file,parentReference")) {
      return new Response(JSON.stringify({ value: [{ id: "root1", name: "Thư Viện Số", folder: {} }] }), { status: 200 });
    }
    if (url.includes("/items/root1/children")) {
      return new Response(JSON.stringify({ value: [{ id: "marker1", name: ".thu-vien-so.library-marker.json", file: {} }] }), { status: 200 });
    }
    if (url.includes("/items/marker1?$select")) {
      return new Response(JSON.stringify({ id: "marker1", parentReference: { id: "root1" } }), { status: 200 });
    }
    if (url.endsWith("/items/marker1/content")) return new Response(libraryMarkerContent("lib1"), { status: 200 });
    throw new Error(`URL lạ: ${url}`);
  };
  const root = await findOrCreateOneDriveRoot(fetchMock, "token");
  assert.equal(root.id, "root1");
  assert.equal(root.libraryId, "lib1");
  assert.equal(calls.some(url => url.includes("conflictBehavior")), false);
});

test("OneDrive không tự tạo trùng khi thư mục cùng tên thiếu marker", async () => {
  const fetchMock = async url => {
    if (url.includes("/me/drive/root/children?")) return new Response(JSON.stringify({ value: [{ id: "root1", name: "Thư Viện Số", folder: {} }] }), { status: 200 });
    if (url.includes("/items/root1/children")) return new Response(JSON.stringify({ value: [] }), { status: 200 });
    throw new Error(`Không được gọi thêm: ${url}`);
  };
  await assert.rejects(() => findOrCreateOneDriveRoot(fetchMock, "token"), error => error.code === "LIBRARY_MARKER_MISSING");
});
