# Thư Viện Số

Thư Viện Số là ứng dụng web tĩnh giúp người dùng tự quản lý và đọc EPUB/CBZ của chính họ trên Google Drive.

Ứng dụng không giữ, không phân phối và không bán sách. File được lưu trong tài khoản Google của người dùng. Người dùng chịu trách nhiệm về quyền sử dụng và bản quyền đối với file đã đưa vào thư viện.

## Trạng thái

Dự án đang ở **Gói 1: pilot app đọc EPUB/CBZ**.

Gói 1 đã có:

- Đăng nhập Google bằng Google Identity Services.
- Quyền Google Drive `drive.file`.
- Root thư viện có marker.
- Upload EPUB và CBZ tối đa 100 MiB.
- Kiểm tra ZIP và cấu trúc EPUB/CBZ trước upload.
- Trích metadata EPUB, ComicInfo.xml và tên file.
- Chỉnh title, author, type, volume và introduction trước khi lưu.
- Metadata item trên Drive.
- Catalog JSON được upsert, không tạo bản sao vô hạn.
- Progress EPUB/CBZ được lưu local partition và Drive.
- Reader EPUB theo spine.
- Reader CBZ theo trang, natural sort, LTR/RTL và zoom.
- Giao diện responsive theo phong cách Thư Phòng Ấm.
- Xử lý logout, token hết hạn, lỗi quyền, lỗi mạng, lỗi upload/download và file hỏng.

## Chạy local

```sh
python3 -m http.server 4173 --directory .
```

Mở:

```text
http://127.0.0.1:4173/
```

Không mở file HTML bằng `file://`. ES module, Google Identity Services và Google Drive API cần HTTP(S).

## Kiểm tra

```sh
git diff --check
node --test tests/
```

## Cấu trúc Drive của Gói 1

Gói 1 cố ý đặt các file do ứng dụng quản lý trực tiếp dưới thư mục root `Thư Viện Số`.

Không có thư mục `items/` hoặc `progress/` vì boundary core hiện tại chỉ xác nhận parent trực tiếp bằng ID.

Các file có `appProperties` để nhận diện:

- `.thu-vien-so.library-marker.json`
- `item-<itemId>.json`
- binary EPUB/CBZ
- `catalog.json`
- `progress-<itemId>.json`

Các file JSON được upsert. Khi đã có đúng một file cùng tên và cùng `contentKind`, app cập nhật nội dung file đó thay vì upload bản sao mới.

Nếu phát hiện nhiều file quản lý cùng tên, app không tự chọn và báo lỗi.

## Quyền và dữ liệu

Ứng dụng dùng:

```text
openid profile email https://www.googleapis.com/auth/drive.file
```

Access token chỉ nằm trong bộ nhớ tab. Reload yêu cầu đăng nhập lại là giới hạn được chấp nhận trong pilot.

Tên hiển thị tài khoản chỉ được dùng để xác nhận tài khoản đang mở. Email không dùng làm local storage key.

Local progress dùng key đã băm theo:

```text
provider + subject
```

Không lưu token, cookie, client secret hoặc email riêng tư vào repository.

## Định dạng

Gói 1 chỉ nhận:

- EPUB
- CBZ

Không nhận:

- PDF
- ZIP thông thường
- file ảnh riêng lẻ
- file vượt 100 MiB
- EPUB/CBZ hỏng hoặc thiếu cấu trúc cần thiết

PDF thuộc phạm vi khác và không được mở rộng trong Gói 1.

## An toàn nội dung

EPUB được sanitize trước khi đưa vào DOM:

- loại script;
- loại event handler;
- loại style;
- loại iframe, object, embed và form;
- loại `javascript:`;
- ảnh nội bộ được đọc từ ZIP và đổi sang blob URL;
- link chapter nội bộ chỉ chuyển tới spine tương ứng;
- link không xác định không được phép điều hướng khỏi app reader.

CSS nội bộ EPUB chưa được giữ lại. Đây là giới hạn rõ của pilot.

## Boundary

Mọi thao tác tải xuống, cập nhật và xóa dữ liệu do app gọi đều xác nhận file có parent trực tiếp là root thư viện.

App không quét toàn bộ Drive. File người dùng tự chép vào Drive có thể không được ứng dụng nhìn thấy vì giới hạn `drive.file`.

## Rollback upload

Upload tạo item `pending` trước, sau đó upload binary và đổi metadata thành `ready`.

Chỉ item có metadata hợp lệ, state `ready` và `source.driveFileId` mới được hiển thị.

Nếu upload lỗi:

- item không được hiển thị ready;
- metadata pending/error có thể còn lại;
- file binary đã upload thành công không bị xóa tự động;
- file gốc trên thiết bị không bị xóa.

## Triển khai dưới subpath

Asset app dùng đường dẫn tương đối:

- `/app/`
- `/oauth/`

Không hard-code origin hoặc root path.

Trang root chuyển callback OAuth có `code` và `state` tới `oauth/`; truy cập thông thường chuyển tới `app/`.

## Giới hạn pilot

- Token GIS chỉ giữ trong memory.
- Reload cần đăng nhập lại.
- `drive.file` không phải quyền quét toàn bộ Drive.
- Không có đồng bộ xóa hoàn chỉnh.
- Không có chia sẻ sách.
- Không có PDF.
- Không có tra metadata online.
- Không lưu bìa trích xuất vào Drive.
- CSS EPUB bị loại.
- Tài liệu EPUB phức tạp có thể hiển thị chưa hoàn toàn giống trình đọc chuyên dụng.
- Không thay thế bản sao lưu độc lập.

## Giấy phép

Dự án phát hành theo GNU Affero General Public License v3.0 (AGPL-3.0).
