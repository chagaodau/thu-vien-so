export function parseFilename(name = "") {
  const base = name.replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
  const volume = base.match(
    /(?:tập|tap|vol(?:ume)?\.?|chương|chuong|chapter)\s*(\d+(?:\.\d+)?)/i
  );
  const cleaned = base
    .replace(
      /\s*[\[(](?:tập|tap|vol(?:ume)?\.?|chương|chuong|chapter)\s*\d+(?:\.\d+)?[\])]\s*/i,
      " "
    )
    .trim();
  const parts = cleaned.split(/\s+-\s+/).map(x => x.trim()).filter(Boolean);
  const field = (value, confidence = "low") =>
    value ? { value, source: "filename", confidence } : null;

  if (parts.length >= 2) {
    return {
      title: field(parts[0]),
      author: field(parts.slice(1).join(" - ")),
      volume: field(volume?.[1])
    };
  }
  return { title: field(cleaned), volume: field(volume?.[1]) };
}

function decodeXml(value) {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function xmlText(xml, tag) {
  const escaped = tag.replace(":", "\\:");
  const match = String(xml).match(
    new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i")
  );
  return match
    ? decodeXml(match[1].replace(/<[^>]+>/g, "").trim())
    : "";
}

const field = (value, source = "embedded", confidence = "high") =>
  value ? { value, source, confidence } : null;

function clean(obj) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) =>
      value !== null && value !== undefined && value !== ""
    )
  );
}

function normalizePath(path) {
  const result = [];
  for (const part of String(path).replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!result.length) throw new Error("Đường dẫn ZIP vượt thư mục gốc");
      result.pop();
    } else {
      result.push(part);
    }
  }
  return result.join("/");
}

function resolveRelative(base, href) {
  const cleanHref = decodeURIComponent(String(href).split("#")[0]);
  const prefix = base.includes("/")
    ? base.slice(0, base.lastIndexOf("/") + 1)
    : "";
  return normalizePath(prefix + cleanHref);
}

export async function readZipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < 22) throw new Error("File ZIP quá ngắn");
  const view = new DataView(arrayBuffer);
  let eocd = -1;
  for (
    let i = bytes.length - 22;
    i >= Math.max(0, bytes.length - 66000);
    i--
  ) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("File ZIP/EPUB/CBZ không hợp lệ");

  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const entries = new Map();
  const decoder = new TextDecoder();

  for (let n = 0; n < count; n++) {
    if (offset + 46 > bytes.length ||
        view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error("Central directory ZIP không hợp lệ");
    }

    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const rawName = decoder.decode(
      bytes.slice(offset + 46, offset + 46 + nameLength)
    );
    const name = normalizePath(rawName);

    if (localOffset + 30 > bytes.length ||
        view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error("Local ZIP entry không hợp lệ");
    }

    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > bytes.length) {
      throw new Error("Dữ liệu ZIP bị cắt");
    }

    entries.set(name, {
      name,
      method,
      compressed: bytes.slice(dataStart, dataStart + compressedSize)
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export async function unzipEntry(entry) {
  if (!entry) return null;
  if (entry.method === 0) return entry.compressed;
  if (entry.method !== 8 ||
      typeof DecompressionStream === "undefined") {
    throw new Error("Trình duyệt chưa giải nén được định dạng này");
  }
  const stream = new Blob([entry.compressed])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const textOf = async entry =>
  entry ? new TextDecoder().decode(await unzipEntry(entry)).normalize("NFC") : "";

function mimeFor(name) {
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.webp$/i.test(name)) return "image/webp";
  if (/\.gif$/i.test(name)) return "image/gif";
  return "image/jpeg";
}

function entryByResolvedPath(entries, base, href) {
  try {
    return entries.get(resolveRelative(base, href)) ||
      entries.get(normalizePath(decodeURIComponent(href)));
  } catch (_) {
    return null;
  }
}

export function validateEpubStructure(entries) {
  if (!(entries instanceof Map) || !entries.size) {
    throw new Error("EPUB không có ZIP entries");
  }
  const mimetype = entries.get("mimetype");
  if (mimetype) {
    if (mimetype.method !== 0) {
      throw new Error("EPUB mimetype phải không nén");
    }
  }
  const container = entries.get("META-INF/container.xml");
  if (!container) throw new Error("EPUB thiếu META-INF/container.xml");
  return true;
}

export function validateCbzStructure(entries) {
  if (!(entries instanceof Map) || !entries.size) {
    throw new Error("CBZ không có ZIP entries");
  }
  const pages = [...entries.keys()].filter(name =>
    /\.(jpe?g|png|webp|gif)$/i.test(name)
  );
  if (!pages.length) throw new Error("CBZ không có trang ảnh");
  return true;
}

function plainLabel(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

function fallbackChapterLabel(index, path) {
  const name = String(path || "").split("/").pop() || "";
  const technical = /^(?:titlepage|cover|nav|toc|contents?|index|en|[a-z]?\d+(?:[-_.].*)?)\.(?:x?html?|xml)$/i.test(name);
  if (index === 0 && /(?:cover|titlepage)/i.test(name)) return "Trang bìa";
  if (index === 0 && technical) return "Phần mở đầu";
  if (index === 0) return "Phần mở đầu";
  if (index === 1 && technical) return "Mục lục";
  return `Chương ${index + 1}`;
}

export async function readEpubNavigation(packageData, { readHeadings = true } = {}) {
  const labels = new Map();
  if (packageData.nav) {
    const entry = packageData.entries.get(packageData.nav.path);
    if (entry) {
      const html = await textOf(entry);
      for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        try {
          const path = resolveRelative(packageData.nav.path, match[1]);
          const label = plainLabel(match[2]);
          if (label && !labels.has(path)) labels.set(path, label);
        } catch (_) {
          // Ignore malformed navigation targets; the spine remains usable.
        }
      }
    }
  }

  return Promise.all(packageData.spine.map(async (item, index) => {
    let contentLabel = "";
    if (readHeadings && !labels.has(item.path)) {
      try {
        const chapter = await extractEpubChapter(packageData, index);
        contentLabel = plainLabel(
          chapter.html.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1]
        );
      } catch (_) {
        contentLabel = "";
      }
    }
    return {
      spineIndex: index,
      href: item.href,
      path: item.path,
      label: labels.get(item.path) || contentLabel || fallbackChapterLabel(index, item.path),
      hidden: false
    };
  }));
}

export async function readEpubPackage(entries) {
  validateEpubStructure(entries);
  const container = await textOf(entries.get("META-INF/container.xml"));
  const match = container.match(/full-path\s*=\s*["']([^"']+)["']/i);
  const opfPath = match
    ? normalizePath(match[1])
    : [...entries.keys()].find(name => /\.opf$/i.test(name));
  if (!opfPath || !entries.has(opfPath)) {
    throw new Error("EPUB thiếu package document OPF");
  }

  const opf = await textOf(entries.get(opfPath));
  const manifest = new Map();
  for (const tag of opf.matchAll(/<item\b[^>]*>/gi)) {
    const raw = tag[0];
    const id = raw.match(/\bid=["']([^"']+)["']/i)?.[1];
    const href = raw.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (id && href) {
      manifest.set(id, {
        id,
        href,
        path: resolveRelative(opfPath, href),
        mediaType: raw.match(/\bmedia-type=["']([^"']+)["']/i)?.[1] || "",
        properties: raw.match(/\bproperties=["']([^"']+)["']/i)?.[1] || ""
      });
    }
  }

  const spine = [];
  for (const ref of opf.matchAll(/<itemref\b[^>]*>/gi)) {
    const idref = ref[0].match(/\bidref=["']([^"']+)["']/i)?.[1];
    const item = idref ? manifest.get(idref) : null;
    if (item) spine.push(item);
  }

  const nav = [...manifest.values()].find(item =>
    /\bnav\b/i.test(item.properties) ||
    /xhtml|html/i.test(item.mediaType) && /nav/i.test(item.href)
  );

  return {
    opfPath,
    opf,
    manifest,
    spine,
    nav,
    entries
  };
}

export async function extractEpubChapter(packageData, locator = 0) {
  const item = typeof locator === "number"
    ? packageData.spine[locator]
    : packageData.spine.find(x => x.path === locator || x.href === locator);
  if (!item) throw new Error("Không tìm thấy chapter EPUB");
  const entry = packageData.entries.get(item.path);
  if (!entry) throw new Error("Không tìm thấy dữ liệu chapter EPUB");
  return {
    item,
    path: item.path,
    html: sanitizeHtml(await textOf(entry))
  };
}

export async function extractEpubResource(packageData, href, fromPath = "") {
  const path = resolveRelative(fromPath, href);
  const entry = packageData.entries.get(path);
  if (!entry) throw new Error("Không tìm thấy resource EPUB");
  return {
    path,
    bytes: await unzipEntry(entry),
    mimeType: entry.name.endsWith(".css") ? "text/css" : mimeFor(entry.name)
  };
}

export function sanitizeHtml(html = "") {
  const template = globalThis.document?.createElement?.("template");
  const normalizedHtml = String(html).normalize("NFC");
  if (!template) {
    return normalizedHtml
      .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
      .replace(/<style\b[\s\S]*?<\/style\s*>/gi, "")
      .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, "")
      .replace(/\s(href|src)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, "");
  }

  template.innerHTML = normalizedHtml;
  for (const node of template.content.querySelectorAll(
    "script, iframe, object, embed, form, input, button, style"
  )) node.remove();

  for (const node of template.content.querySelectorAll("*")) {
    for (const attr of [...node.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith("on") ||
          name === "style" ||
          ((name === "href" || name === "src") &&
           value.startsWith("javascript:"))) {
        node.removeAttribute(attr.name);
      }
    }
  }
  return template.innerHTML;
}

export function listCbzPages(entries) {
  validateCbzStructure(entries);
  return [...entries.values()]
    .filter(entry => /\.(jpe?g|png|webp|gif)$/i.test(entry.name))
    .sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );
}

export async function extractCbzPage(entries, page = 0) {
  const pages = listCbzPages(entries);
  const entry = typeof page === "number"
    ? pages[page]
    : pages.find(x => x.name === page);
  if (!entry) throw new Error("Không tìm thấy trang CBZ");
  return {
    name: entry.name,
    mimeType: mimeFor(entry.name),
    bytes: await unzipEntry(entry)
  };
}

export async function extractEmbeddedMetadata(file, providedEntries = null) {
  const name = file.name || "";
  const lower = name.toLowerCase();
  const fallback = parseFilename(name);

  if (lower.endsWith(".epub") || lower.endsWith(".cbz")) {
    const entries = providedEntries || await readZipEntries(await file.arrayBuffer());

    if (lower.endsWith(".epub")) {
      const pkg = await readEpubPackage(entries);
      const opf = pkg.opf;
      const coverId = opf.match(
        /<meta[^>]+name=["']cover["'][^>]+content=["']([^"']+)["']/i
      )?.[1];
      const coverItem = coverId
        ? pkg.manifest.get(coverId)
        : [...pkg.manifest.values()].find(x => /cover-image/i.test(x.properties));
      const coverEntry = coverItem
        ? entries.get(coverItem.path)
        : null;
      const isbn = (
        opf.match(/urn:isbn:([0-9Xx-]+)/i)?.[1] ||
        xmlText(opf, "dc:identifier").match(/97[89][0-9-]{10,}/)?.[0] ||
        ""
      ).replace(/-/g, "");

      return clean({
        ...fallback,
        title: field(xmlText(opf, "dc:title")) || fallback.title,
        author: field(xmlText(opf, "dc:creator")) || fallback.author,
        introduction: field(xmlText(opf, "dc:description")) ||
          fallback.introduction,
        language: field(xmlText(opf, "dc:language")) || fallback.language,
        publisher: field(xmlText(opf, "dc:publisher")) || fallback.publisher,
        isbn: field(isbn) || fallback.isbn,
        cover: coverEntry ? {
          bytes: await unzipEntry(coverEntry),
          mimeType: mimeFor(coverEntry.name),
          source: "embedded",
          confidence: "high"
        } : null
      });
    }

    const comicInfoName = [...entries.keys()].find(
      x => /(^|\/)ComicInfo\.xml$/i.test(x)
    );
    const xml = comicInfoName ? await textOf(entries.get(comicInfoName)) : "";
    const images = listCbzPages(entries);

    return clean({
      introduction: field(xmlText(xml, "Summary")),
      cover: images[0] ? {
        bytes: await unzipEntry(images[0]),
        mimeType: mimeFor(images[0].name),
        source: "embedded",
        confidence: "medium"
      } : null,
      title: field(xmlText(xml, "Series") || xmlText(xml, "Title")) ||
        fallback.title,
      author: field(xmlText(xml, "Writer")) || fallback.author,
      volume: field(xmlText(xml, "Volume") || xmlText(xml, "Number")) ||
        fallback.volume
    });
  }

  if (lower.endsWith(".pdf")) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = new TextDecoder("latin1").decode(bytes);

    const pdfInfo = key => {
      const match = text.match(
        new RegExp(`/${key}\\s*\\((([\\\\].|[^)])*)\\)`, "i")
      );
      if (!match) return "";

      return match[1]
        .replace(/\\([\\()\\])/g, "$1")
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, "\r")
        .replace(/\\t/g, "\t")
        .replace(/\\\\/g, "\\")
        .trim();
    };

    const title = pdfInfo("Title");
    const author = pdfInfo("Author");
    const subject = pdfInfo("Subject");

    return clean({
      ...fallback,
      title: field(title) || fallback.title,
      author: field(author) || fallback.author,
      introduction: field(subject) || fallback.introduction,
      coverNote: "Chưa trích bìa từ PDF"
    });
  }

  return clean(fallback);
}

export function applyCandidate(current, candidate, dirtyFields = new Set()) {
  const next = { ...current };
  const applied = [];
  const skipped = [];

  for (const key of [
    "title", "author", "introduction", "language",
    "publisher", "isbn", "volume"
  ]) {
    if (!candidate[key]) continue;
    if (dirtyFields.has(key)) skipped.push(key);
    else {
      next[key] = candidate[key];
      applied.push(key);
    }
  }

  if (candidate.cover && !dirtyFields.has("cover")) {
    next.cover = candidate.cover;
    applied.push("cover");
  } else if (candidate.cover) {
    skipped.push("cover");
  }
  return { value: next, applied, skipped };
}

export async function searchOpenLibrary(
  fetchImpl, { title = "", author = "", isbn = "" } = {}
) {
  const params = new URLSearchParams({
    limit: "5",
    fields: "key,title,author_name,first_publish_year,isbn,cover_i,publisher,language"
  });
  if (isbn) params.set("isbn", isbn);
  else {
    if (title) params.set("title", title);
    if (author) params.set("author", author);
  }
  if (!isbn && !title && !author) return [];

  const response = await fetchImpl(
    `https://openlibrary.org/search.json?${params}`
  );
  if (!response.ok) throw new Error(`Open Library trả lỗi HTTP ${response.status}`);
  const data = await response.json();

  return (data.docs || []).map(doc => clean({
    title: field(doc.title, "openlibrary", isbn ? "high" : "medium"),
    author: field((doc.author_name || []).join(", "), "openlibrary",
      isbn ? "high" : "medium"),
    publisher: field((doc.publisher || [])[0], "openlibrary", "medium"),
    isbn: field((doc.isbn || [])[0], "openlibrary", "medium"),
    cover: doc.cover_i ? {
      url: `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`,
      source: "openlibrary",
      confidence: "medium"
    } : null
  }));
}

export async function searchGoogleBooks(
  fetchImpl, { title = "", author = "", isbn = "", apiKey = "" } = {}
) {
  if (!apiKey) {
    throw new Error("Google Books cần API key cấu hình riêng; chưa có key nên không gọi.");
  }
  const q = isbn
    ? `isbn:${isbn}`
    : [title && `intitle:${title}`, author && `inauthor:${author}`]
      .filter(Boolean).join(" ");
  if (!q) return [];

  const params = new URLSearchParams({ q, maxResults: "5", key: apiKey });
  const response = await fetchImpl(
    `https://www.googleapis.com/books/v1/volumes?${params}`
  );
  if (!response.ok) {
    throw new Error(`Google Books trả lỗi HTTP ${response.status}`);
  }

  const data = await response.json();
  return (data.items || []).map(item => {
    const info = item.volumeInfo || {};
    const isbnValue =
      (info.industryIdentifiers || [])
        .find(x => x.type === "ISBN_13")?.identifier ||
      info.industryIdentifiers?.[0]?.identifier;
    const coverUrl = info.imageLinks?.thumbnail?.replace(/^http:/, "https:");

    return clean({
      title: field(info.title, "googlebooks", isbn ? "high" : "medium"),
      author: field((info.authors || []).join(", "), "googlebooks",
        isbn ? "high" : "medium"),
      introduction: field(info.description, "googlebooks", "medium"),
      publisher: field(info.publisher, "googlebooks", "medium"),
      isbn: field(isbnValue, "googlebooks", "medium"),
      cover: coverUrl ? {
        url: coverUrl,
        source: "googlebooks",
        confidence: "medium"
      } : null
    });
  });
}

export async function downloadCoverCopy(fetchImpl, cover) {
  if (!cover?.url) return cover;
  const response = await fetchImpl(cover.url);
  if (!response.ok) {
    throw new Error(`Không tải được bản sao bìa (HTTP ${response.status})`);
  }
  return {
    ...cover,
    bytes: new Uint8Array(await response.arrayBuffer()),
    mimeType: response.headers.get("content-type") || "image/jpeg"
  };
}
