// Metadata tự điền mức kiểm chứng: đọc trong file trước, tên file sau,
// tra online chỉ khi người dùng chủ động bấm tìm. Không ghi đè trường đã sửa tay.

export function parseFilename(name = "") {
  const base = name.replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
  const volume = base.match(/(?:tập|tap|vol(?:ume)?\.?|chương|chuong|chapter)\s*(\d+(?:\.\d+)?)/i);
  const cleaned = base.replace(/\s*[\[(](?:tập|tap|vol(?:ume)?\.?|chương|chuong|chapter)\s*\d+(?:\.\d+)?[\])]\s*/i, " ").trim();
  const parts = cleaned.split(/\s+-\s+/).map(x => x.trim()).filter(Boolean);
  const field = (value, confidence = "low") => value ? { value, source: "filename", confidence } : null;
  if (parts.length >= 2) return { title: field(parts[0]), author: field(parts.slice(1).join(" - ")), volume: field(volume?.[1]) };
  return { title: field(cleaned), volume: field(volume?.[1]) };
}

function xmlText(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? decodeXml(match[1].replace(/<[^>]+>/g, "").trim()) : "";
}
function decodeXml(value) {
  return value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
const field = (value, source = "embedded", confidence = "high") => value ? { value, source, confidence } : null;

export async function readZipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer); const view = new DataView(arrayBuffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("File ZIP/EPUB/CBZ không hợp lệ");
  const count = view.getUint16(eocd + 10, true); let offset = view.getUint32(eocd + 16, true);
  const entries = new Map(); const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.slice(offset + 46, offset + 46 + nameLength));
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    entries.set(name, { name, method, compressed: bytes.slice(dataStart, dataStart + compressedSize) });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export async function unzipEntry(entry) {
  if (!entry) return null;
  if (entry.method === 0) return entry.compressed;
  if (entry.method !== 8 || typeof DecompressionStream === "undefined") throw new Error("Trình duyệt chưa giải nén được định dạng này");
  const stream = new Blob([entry.compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const textOf = async entry => entry ? new TextDecoder().decode(await unzipEntry(entry)) : "";
function mimeFor(name) {
  if (/\.png$/i.test(name)) return "image/png";
  if (/\.webp$/i.test(name)) return "image/webp";
  if (/\.gif$/i.test(name)) return "image/gif";
  return "image/jpeg";
}

export async function extractEmbeddedMetadata(file) {
  const name = file.name || ""; const lower = name.toLowerCase();
  const fallback = parseFilename(name);
  if (lower.endsWith(".epub") || lower.endsWith(".cbz")) {
    const entries = await readZipEntries(await file.arrayBuffer());
    if (lower.endsWith(".epub")) {
      const container = await textOf(entries.get("META-INF/container.xml"));
      const opfPath = container.match(/full-path="([^"]+)"/i)?.[1] || [...entries.keys()].find(x => x.toLowerCase().endsWith(".opf"));
      const opf = opfPath ? await textOf(entries.get(opfPath)) : "";
      const coverId = opf.match(/<meta[^>]+name="cover"[^>]+content="([^"]+)"/i)?.[1];
      const itemTags = [...opf.matchAll(/<item\b[^>]*>/gi)].map(m => m[0]);
      const coverItem = itemTags.find(tag => (coverId && tag.includes(`id="${coverId}"`)) || /properties="[^"]*cover-image/i.test(tag));
      const href = coverItem?.match(/href="([^"]+)"/i)?.[1];
      const base = opfPath?.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
      const coverEntry = href ? entries.get(base + decodeURIComponent(href)) || entries.get(decodeURIComponent(href)) : null;
      const isbn = (opf.match(/urn:isbn:([0-9Xx-]+)/i)?.[1] || xmlText(opf, "dc:identifier").match(/97[89][0-9-]{10,}/)?.[0] || "").replace(/-/g, "");
      return clean({
        title: field(xmlText(opf, "dc:title")), author: field(xmlText(opf, "dc:creator")),
        introduction: field(xmlText(opf, "dc:description")), language: field(xmlText(opf, "dc:language")),
        publisher: field(xmlText(opf, "dc:publisher")), isbn: field(isbn),
        cover: coverEntry ? { bytes: await unzipEntry(coverEntry), mimeType: mimeFor(coverEntry.name), source: "embedded", confidence: "high" } : null,
        ...pickFallback(fallback, ["volume"])
      });
    }
    const comicInfoName = [...entries.keys()].find(x => /(^|\/)ComicInfo\.xml$/i.test(x));
    const xml = comicInfoName ? await textOf(entries.get(comicInfoName)) : "";
    const images = [...entries.values()].filter(x => /\.(jpe?g|png|webp|gif)$/i.test(x.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return clean({
      introduction: field(xmlText(xml, "Summary")),
      cover: images[0] ? { bytes: await unzipEntry(images[0]), mimeType: mimeFor(images[0].name), source: "embedded", confidence: "medium" } : null,
      title: field(xmlText(xml, "Series") || xmlText(xml, "Title")) || fallback.title,
      author: field(xmlText(xml, "Writer")) || fallback.author,
      volume: field(xmlText(xml, "Volume") || xmlText(xml, "Number")) || fallback.volume
    });
  }
  if (lower.endsWith(".pdf")) {
    const raw = new TextDecoder("latin1").decode(new Uint8Array(await file.arrayBuffer()));
    const info = key => {
      const match = raw.match(new RegExp(`/${key}\\s*\\(([^)]*)\\)`));
      return match ? match[1].replace(/\\([()\\])/g, "$1").trim() : "";
    };
    return clean({ title: field(info("Title"), "embedded", "medium") || fallback.title, author: field(info("Author"), "embedded", "medium") || fallback.author,
      introduction: field(info("Subject"), "embedded", "low"), volume: fallback.volume,
      coverNote: "Chưa trích bìa trang đầu PDF trong vòng kiểm chứng; có thể upload bìa riêng." });
  }
  return clean(fallback);
}
function pickFallback(fallback, keys) { return Object.fromEntries(keys.filter(k => fallback[k]).map(k => [k, fallback[k]])); }
function clean(obj) { return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined && v !== "")); }

export function applyCandidate(current, candidate, dirtyFields = new Set()) {
  const next = { ...current }; const applied = []; const skipped = [];
  for (const key of ["title", "author", "introduction", "language", "publisher", "isbn", "volume"]) {
    if (!candidate[key]) continue;
    if (dirtyFields.has(key)) { skipped.push(key); continue; }
    next[key] = candidate[key]; applied.push(key);
  }
  if (candidate.cover && !dirtyFields.has("cover")) { next.cover = candidate.cover; applied.push("cover"); }
  else if (candidate.cover) skipped.push("cover");
  return { value: next, applied, skipped };
}

export async function searchOpenLibrary(fetchImpl, { title = "", author = "", isbn = "" } = {}) {
  const params = new URLSearchParams({ limit: "5", fields: "key,title,author_name,first_publish_year,isbn,cover_i,publisher,language" });
  if (isbn) params.set("isbn", isbn); else { if (title) params.set("title", title); if (author) params.set("author", author); }
  if (!isbn && !title && !author) return [];
  const response = await fetchImpl(`https://openlibrary.org/search.json?${params}`);
  if (!response.ok) throw new Error(`Open Library trả lỗi HTTP ${response.status}`);
  const data = await response.json();
  return (data.docs || []).map(doc => clean({
    title: field(doc.title, "openlibrary", isbn ? "high" : "medium"),
    author: field((doc.author_name || []).join(", "), "openlibrary", isbn ? "high" : "medium"),
    publisher: field((doc.publisher || [])[0], "openlibrary", "medium"),
    isbn: field((doc.isbn || [])[0], "openlibrary", "medium"),
    cover: doc.cover_i ? { url: `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`, source: "openlibrary", confidence: "medium" } : null
  }));
}

export async function searchGoogleBooks(fetchImpl, { title = "", author = "", isbn = "", apiKey = "" } = {}) {
  if (!apiKey) throw new Error("Google Books cần API key cấu hình riêng; chưa có key nên không gọi.");
  const q = isbn ? `isbn:${isbn}` : [title && `intitle:${title}`, author && `inauthor:${author}`].filter(Boolean).join(" ");
  if (!q) return [];
  const params = new URLSearchParams({ q, maxResults: "5", key: apiKey });
  const response = await fetchImpl(`https://www.googleapis.com/books/v1/volumes?${params}`);
  if (!response.ok) throw new Error(`Google Books trả lỗi HTTP ${response.status} (có thể do quota/API key)`);
  const data = await response.json();
  return (data.items || []).map(item => {
    const info = item.volumeInfo || {};
    const isbnValue = (info.industryIdentifiers || []).find(x => x.type === "ISBN_13")?.identifier || (info.industryIdentifiers || [])[0]?.identifier;
    const coverUrl = info.imageLinks?.thumbnail?.replace(/^http:/, "https:");
    return clean({
      title: field(info.title, "googlebooks", isbn ? "high" : "medium"),
      author: field((info.authors || []).join(", "), "googlebooks", isbn ? "high" : "medium"),
      introduction: field(info.description, "googlebooks", "medium"),
      publisher: field(info.publisher, "googlebooks", "medium"), isbn: field(isbnValue, "googlebooks", "medium"),
      cover: coverUrl ? { url: coverUrl, source: "googlebooks", confidence: "medium" } : null
    });
  });
}

export async function downloadCoverCopy(fetchImpl, cover) {
  if (!cover?.url) return cover;
  const response = await fetchImpl(cover.url);
  if (!response.ok) throw new Error(`Không tải được bản sao bìa (HTTP ${response.status}); có thể do CORS/hotlink.`);
  return { ...cover, bytes: new Uint8Array(await response.arrayBuffer()), mimeType: response.headers.get("content-type") || "image/jpeg" };
}
