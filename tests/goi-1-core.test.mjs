import test from "node:test";
import assert from "node:assert/strict";

import {
  findOrCreateDriveRoot,
  listAllDriveChildren,
  uploadDriveBinary,
  upsertDriveBinary,
  upsertDriveJson,
  downloadDriveBinary,
  updateDriveMetadata,
  assertDriveChild,
  OAuthHttpError
} from "../oauth/oauth-core.js";

import {
  readZipEntries,
  validateEpubStructure,
  validateCbzStructure,
  readEpubPackage,
  readEpubNavigation,
  extractEpubChapter,
  sanitizeHtml,
  listCbzPages,
  extractCbzPage
} from "../oauth/metadata-core.js";

import {
  MAX_PILOT_FILE_SIZE,
  validateBookFile,
  createItemMetadata,
  validateItemMetadata,
  buildCatalog,
  filterCatalog,
  createProgress,
  validateProgress,
  resolveEpubProgress,
  resolveCbzProgress,
  partitionedKey,
  clearSessionState,
  mapLibraryError,
  isManagedDriveFile,
  validateCoverFile,
  MAX_COVER_SIZE,
  mergeItemMetadata,
  visibleNavigationEntries,
  resolveNavigationIndex,
  shiftNavigationIndex
} from "../app/library-core.js";

function storedZip(files) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = typeof content === "string" ? encoder.encode(content) : content;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, 0, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(10, 0, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);

    offset += 30 + nameBytes.length + data.length;
  }

  const centralSize = central.reduce((sum, x) => sum + x.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, Object.keys(files).length, true);
  end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, x) => sum + x.length, 0));
  let position = 0;
  for (const chunk of all) {
    out.set(chunk, position);
    position += chunk.length;
  }
  return out.buffer;
}

function fakeFile(name, size = 10) {
  return { name, size };
}

test("file validation chỉ nhận EPUB/CBZ và giới hạn kích thước", () => {
  assert.equal(validateBookFile(fakeFile("sach.epub")).ok, true);
  assert.equal(validateBookFile(fakeFile("truyen.cbz")).kind, "comic");
  assert.equal(validateBookFile(fakeFile("sach.pdf")).code, "UNSUPPORTED_FORMAT");
  assert.equal(
    validateBookFile(fakeFile("lon.epub", MAX_PILOT_FILE_SIZE + 1)).code,
    "FILE_TOO_LARGE"
  );
});

test("item metadata có schema ổn định và validate được", () => {
  const item = createItemMetadata({
    file: fakeFile("Sách Mẫu.epub", 100),
    driveFileId: "drive-file-1",
    metadata: { title: "Sách Mẫu", author: "Tác giả" }
  });

  assert.equal(item.schemaVersion, 1);
  assert.equal(item.format, "epub");
  assert.equal(item.source.driveFileId, "drive-file-1");
  assert.equal(item.metadata.title, "Sách Mẫu");
  assert.equal(validateItemMetadata(item).ok, true);
});

test("catalog chỉ chứa item ready có drive file và lọc theo truy vấn", () => {
  const ready = createItemMetadata({
    file: fakeFile("A.epub"),
    driveFileId: "a",
    metadata: { title: "Alpha", author: "Người A" }
  });
  const pending = createItemMetadata({
    file: fakeFile("B.cbz"),
    driveFileId: "",
    metadata: { title: "Beta" },
    state: "pending"
  });

  const catalog = buildCatalog([pending, ready]);
  assert.equal(catalog.items.length, 1);
  assert.equal(catalog.items[0].itemId, ready.itemId);
  assert.equal(filterCatalog(catalog, "alpha").length, 1);
  assert.equal(filterCatalog(catalog, "beta").length, 0);
});

test("EPUB package, spine và chapter được đọc từ fixture ZIP", async () => {
  const zip = storedZip({
    "mimetype": "application/epub+zip",
    "META-INF/container.xml":
      '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
    "OPS/book.opf":
      '<package><manifest><item id="c1" href="text/c1.xhtml" media-type="application/xhtml+xml"/></manifest>' +
      '<spine><itemref idref="c1"/></spine></package>',
    "OPS/text/c1.xhtml":
      '<html><body><h1>Chương 1</h1><script>alert(1)</script><p>Nội dung</p></body></html>'
  });

  const entries = await readZipEntries(zip);
  assert.equal(validateEpubStructure(entries), true);

  const pkg = await readEpubPackage(entries);
  assert.equal(pkg.spine.length, 1);

  const chapter = await extractEpubChapter(pkg, 0);
  assert.match(chapter.html, /Chương 1/);
  assert.doesNotMatch(chapter.html, /script/i);
});

test("EPUB navigation ưu tiên nhãn mục lục, rồi tiêu đề thật, rồi fallback đời thường", async () => {
  const zip = storedZip({
    "META-INF/container.xml": '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>',
    "OPS/book.opf": '<package><manifest>' +
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' +
      '<item id="c1" href="text/technical_001.xhtml" media-type="application/xhtml+xml"/>' +
      '<item id="c2" href="text/technical_002.xhtml" media-type="application/xhtml+xml"/>' +
      '</manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
    "OPS/nav.xhtml": '<nav><ol><li><a href="text/technical_001.xhtml">Mở đầu</a></li></ol></nav>',
    "OPS/text/technical_001.xhtml": '<html><body><h1>Bài học đầu tiên</h1></body></html>',
    "OPS/text/technical_002.xhtml": '<html><body><h1>Chương về ánh sáng</h1></body></html>'
  });
  const pkg = await readEpubPackage(await readZipEntries(zip));
  const navigation = await readEpubNavigation(pkg);
  assert.deepEqual(navigation.map(entry => entry.label), ["Mở đầu", "Chương về ánh sáng"]);
});

test("EPUB chặn path traversal và sanitizer loại bỏ javascript", async () => {
  const bad = storedZip({
    "META-INF/container.xml":
      '<container><rootfiles><rootfile full-path="../book.opf"/></rootfiles></container>'
  });

  await assert.rejects(
    () => readZipEntries(bad).then(readEpubPackage),
    /vượt thư mục gốc/
  );

  const safe = sanitizeHtml(
    '<p onclick="bad()">A</p><a href="javascript:bad()">B</a>'
  );
  assert.doesNotMatch(safe, /onclick/i);
  assert.doesNotMatch(safe, /javascript:/i);
});

test("CBZ natural sort và lấy đúng trang", async () => {
  const zip = storedZip({
    "010.jpg": new Uint8Array([10]),
    "002.jpg": new Uint8Array([2]),
    "001.jpg": new Uint8Array([1]),
    "ComicInfo.xml": "<ComicInfo><Series>Mẫu</Series></ComicInfo>"
  });
  const entries = await readZipEntries(zip);
  assert.equal(validateCbzStructure(entries), true);

  const pages = listCbzPages(entries);
  assert.deepEqual(pages.map(x => x.name), ["001.jpg", "002.jpg", "010.jpg"]);

  const page = await extractCbzPage(entries, 1);
  assert.equal(page.name, "002.jpg");
  assert.deepEqual([...page.bytes], [2]);
});

test("bìa thiết bị bị giới hạn loại và kích thước trước khi upload", () => {
  assert.equal(validateCoverFile({ name: "cover.jpg", type: "image/jpeg", size: 10 }).ok, true);
  assert.equal(validateCoverFile({ name: "cover.svg", type: "image/svg+xml", size: 10 }).ok, false);
  assert.equal(validateCoverFile({ name: "cover.jpg", type: "image/jpeg", size: MAX_COVER_SIZE + 1 }).code, "COVER_TOO_LARGE");
});

test("điều hướng EPUB bỏ qua mục ẩn ở mọi hướng", () => {
  const navigation = [
    { spineIndex: 0, label: "Mở đầu", hidden: false },
    { spineIndex: 1, label: "Kỹ thuật", hidden: true },
    { spineIndex: 2, label: "Chương 2", hidden: false },
    { spineIndex: 3, label: "Kỹ thuật khác", hidden: true },
    { spineIndex: 4, label: "Kết", hidden: false }
  ];
  assert.deepEqual(
    visibleNavigationEntries(navigation).map(entry => entry.spineIndex),
    [0, 2, 4]
  );
  assert.equal(resolveNavigationIndex(navigation, 1), 0);
  assert.equal(resolveNavigationIndex(navigation, 3), 2);
  assert.equal(shiftNavigationIndex(navigation, 0, 1), 2);
  assert.equal(shiftNavigationIndex(navigation, 2, 1), 4);
  assert.equal(shiftNavigationIndex(navigation, 4, 1), 4);
});

test("metadata điều hướng và bìa là phụ, giữ source/progress cũ", () => {
  const item = createItemMetadata({
    file: fakeFile("sach.epub", 100),
    driveFileId: "book-drive",
    metadata: { title: "Sách", cover: { driveFileId: "cover-1", mimeType: "image/jpeg", size: 3, name: "cover.jpg" } }
  });
  const next = mergeItemMetadata(item, {
    navigation: { version: 1, entries: [{ spineIndex: 0, label: "Mở đầu", hidden: false }] },
    cover: null
  });
  assert.equal(next.source.driveFileId, "book-drive");
  assert.equal(next.metadata.cover, null);
  assert.equal(next.metadata.navigation.entries[0].label, "Mở đầu");
  assert.equal(validateItemMetadata(next).ok, true);
});

test("progress EPUB/CBZ được validate và resolve theo locator", () => {
  const epub = createProgress({
    itemId: "epub-1",
    format: "epub",
    locator: {
      type: "epub",
      spineIndex: 1,
      href: "Text/two.xhtml",
      percentage: 0.4
    }
  });
  assert.equal(validateProgress(epub).ok, true);
  assert.equal(
    resolveEpubProgress(epub, [
      { href: "Text/one.xhtml" },
      { href: "Text/two.xhtml" }
    ]),
    1
  );

  const cbz = createProgress({
    itemId: "cbz-1",
    format: "cbz",
    locator: {
      type: "cbz",
      pageIndex: 0,
      pageName: "002.jpg"
    }
  });
  assert.equal(validateProgress(cbz).ok, true);
  assert.equal(resolveCbzProgress(cbz, ["001.jpg", "002.jpg"]), 1);
});

test("partition key không chứa email và logout xóa session nhạy cảm", () => {
  const key = partitionedKey("abc123", "catalog");
  assert.equal(key, "thu-vien-so:abc123:catalog");
  assert.doesNotMatch(key, /@/);

  const cleared = clearSessionState({
    authenticated: true,
    accessToken: "memory-only",
    idToken: "memory-only",
    identity: { subject: "subject" },
    root: { id: "root" }
  });
  assert.equal(cleared.authenticated, false);
  assert.equal(cleared.accessToken, null);
  assert.equal(cleared.root, null);
});

test("reload nhận metadata Gói 1 bị contentKind json và không nhận nhầm file", () => {
  assert.equal(isManagedDriveFile({
    name: "item-book-1.json",
    appProperties: { contentKind: "json" }
  }, "item"), true);
  assert.equal(isManagedDriveFile({
    name: "progress-book-1.json",
    appProperties: { contentKind: "json" }
  }, "progress"), true);
  assert.equal(isManagedDriveFile({
    name: "catalog.json",
    appProperties: { contentKind: "json" }
  }, "catalog"), true);
  assert.equal(isManagedDriveFile({
    name: "notes.json",
    appProperties: { contentKind: "json" }
  }, "item"), false);
  assert.equal(isManagedDriveFile({
    name: "item-book-1.json",
    appProperties: { contentKind: "item" }
  }, "item"), true);
});

test("Drive root từ chối folder cùng tên thiếu marker", async () => {
  const fetchMock = async () => new Response(JSON.stringify({
    files: [{
      id: "ordinary",
      name: "Thư Viện Số",
      mimeType: "application/vnd.google-apps.folder",
      appProperties: {}
    }]
  }), { status: 200 });

  await assert.rejects(
    () => findOrCreateDriveRoot(fetchMock, "token"),
    error => error.code === "LIBRARY_MARKER_MISSING"
  );
});

test("Drive root từ chối nhiều marker", async () => {
  const fetchMock = async () => new Response(JSON.stringify({
    files: [
      {
        id: "root-a",
        name: "Thư Viện Số",
        appProperties: { "thu-vien-so-root": "true" }
      },
      {
        id: "root-b",
        name: "Thư Viện Số",
        appProperties: { "thu-vien-so-root": "true" }
      }
    ]
  }), { status: 200 });

  await assert.rejects(
    () => findOrCreateDriveRoot(fetchMock, "token"),
    error => error.code === "MULTIPLE_LIBRARY_ROOTS"
  );
});

test("Drive list phân trang toàn bộ children", async () => {
  let calls = 0;
  const fetchMock = async url => {
    calls++;
    const parsed = new URL(url);
    if (!parsed.searchParams.get("pageToken")) {
      return new Response(JSON.stringify({
        files: [{ id: "one" }],
        nextPageToken: "next"
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      files: [{ id: "two" }]
    }), { status: 200 });
  };

  const files = await listAllDriveChildren(fetchMock, "token", "root");
  assert.deepEqual(files.map(x => x.id), ["one", "two"]);
  assert.equal(calls, 2);
});

test("upsert bìa theo itemId cập nhật file cũ, không tạo bản sao khi tên thay đổi", async () => {
  const requests = [];
  const fetchMock = async (url, options = {}) => {
    requests.push({ url: String(url), options });
    if (String(url).includes("/files?") && !String(url).includes("upload")) {
      return new Response(JSON.stringify({
        files: [{
          id: "cover-existing",
          name: "cover-book-1.jpg",
          parents: ["root"],
          trashed: false,
          appProperties: { contentKind: "cover", itemId: "book-1" }
        }]
      }), { status: 200 });
    }
    if (String(url).includes("/files/cover-existing?") && !String(url).includes("upload")) {
      return new Response(JSON.stringify({ id: "cover-existing", parents: ["root"], trashed: false }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: "cover-existing" }), { status: 200 });
  };

  await upsertDriveBinary(
    fetchMock, "token", "root", "cover-book-1.png", new Uint8Array([1]), "image/png",
    { contentKind: "cover", itemId: "book-1" }
  );
  assert.equal(requests.some(request => request.options.method === "POST" && request.url.includes("upload")), false);
  assert.equal(requests.some(request => request.options.method === "PATCH" && request.url.includes("cover-existing")), true);
});

test("upsert reload Gói 1 cập nhật file json cũ, không tạo file trùng", async () => {
  const requests = [];
  const fetchMock = async (url, options = {}) => {
    requests.push({ url: String(url), options });
    if (String(url).includes("/files?") && !String(url).includes("upload")) {
      return new Response(JSON.stringify({
        files: [{
          id: "item-existing",
          name: "item-book-1.json",
          parents: ["root"],
          trashed: false,
          appProperties: { contentKind: "json" }
        }]
      }), { status: 200 });
    }
    if (String(url).includes("/files/item-existing?") &&
        !String(url).includes("upload")) {
      return new Response(JSON.stringify({
        id: "item-existing", parents: ["root"], trashed: false
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ id: "item-existing" }), { status: 200 });
  };

  await upsertDriveJson(
    fetchMock,
    "token",
    "root",
    "item-book-1.json",
    { state: "ready" },
    { contentKind: "item" }
  );

  assert.equal(requests.some(request =>
    request.options.method === "POST" && request.url.includes("upload")
  ), false);
  assert.equal(requests.some(request =>
    request.options.method === "PATCH" && request.url.includes("item-existing")
  ), true);
});

test("Drive binary upload có appProperties và download kiểm tra boundary", async () => {
  let uploadRequest;
  const uploadFetch = async (url, options) => {
    uploadRequest = { url, options };
    return new Response(JSON.stringify({ id: "file-1" }), { status: 200 });
  };

  await uploadDriveBinary(
    uploadFetch,
    "token",
    "root",
    "book.epub",
    new Uint8Array([1, 2, 3]),
    "application/epub+zip",
    { itemId: "item-1", format: "epub" }
  );

  assert.match(uploadRequest.options.headers.Authorization, /Bearer token/);
  assert.match(uploadRequest.options.headers["Content-Type"], /multipart/);

  const downloadFetch = async (url, options) => {
    if (String(url).includes("alt=media")) {
      return new Response(new Uint8Array([9, 8]), { status: 200 });
    }
    return new Response(JSON.stringify({
      id: "file-1",
      parents: ["root"],
      trashed: false
    }), { status: 200 });
  };

  const bytes = await downloadDriveBinary(
    downloadFetch,
    "token",
    "root",
    "file-1"
  );
  assert.deepEqual([...bytes], [9, 8]);
});

test("Drive chặn file ngoài root và metadata update cũng giữ boundary", async () => {
  const fetchMock = async () => new Response(JSON.stringify({
    id: "file-1",
    parents: ["other"],
    trashed: false
  }), { status: 200 });

  await assert.rejects(
    () => assertDriveChild(fetchMock, "token", "root", "file-1"),
    error => error instanceof OAuthHttpError &&
      error.code === "ROOT_BOUNDARY"
  );

  await assert.rejects(
    () => updateDriveMetadata(
      fetchMock,
      "token",
      "root",
      "file-1",
      { name: "changed" }
    ),
    error => error.code === "ROOT_BOUNDARY"
  );
});

test("map lỗi phân biệt quyền, boundary và lỗi file", () => {
  assert.match(
    mapLibraryError({ status: 401 }),
    /đăng nhập lại/
  );
  assert.match(
    mapLibraryError({ code: "ROOT_BOUNDARY" }),
    /ngoài thư mục/
  );
  assert.match(
    mapLibraryError({ code: "FILE_TOO_LARGE" }),
    /giới hạn/
  );
});

test("EPUB progress chấp nhận scrollRatio hợp lệ và từ chối giá trị ngoài khoảng", () => {
  const valid = createProgress({
    itemId: "epub-scroll",
    format: "epub",
    locator: {
      type: "epub",
      spineIndex: 0,
      href: "Text/one.xhtml",
      scrollRatio: 0.75,
      percentage: 0.375
    }
  });

  assert.equal(validateProgress(valid).ok, true);

  const invalid = {
    ...valid,
    locator: {
      ...valid.locator,
      scrollRatio: 1.5
    }
  };

  assert.equal(validateProgress(invalid).ok, false);
  assert.ok(validateProgress(invalid).errors.includes("EPUB_SCROLL_RATIO"));
});

test("item metadata không cho phép format và kind lệch nhau", () => {
  const item = createItemMetadata({
    file: fakeFile("comic.cbz", 100),
    driveFileId: "comic-drive",
    metadata: { title: "Comic" }
  });

  assert.equal(item.kind, "comic");
  assert.equal(item.format, "cbz");

  const invalid = {
    ...item,
    kind: "book"
  };

  assert.equal(validateItemMetadata(invalid).ok, false);
  assert.ok(
    validateItemMetadata(invalid).errors.includes("FORMAT_KIND_MISMATCH")
  );
});
