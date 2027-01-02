# Thư Viện Số

Thư Viện Số là công cụ miễn phí, mã nguồn mở giúp người dùng tự quản lý và đọc sách/truyện tranh của chính họ trên Google Drive.

Ứng dụng **không giữ, không phân phối và không bán sách**. Mỗi tài khoản Google có đúng một thư viện/người dùng; file nằm trong thư mục “Thư Viện Số” do ứng dụng tự tạo trong tài khoản đó. Người dùng chịu hoàn toàn trách nhiệm về quyền sử dụng và bản quyền đối với file họ đưa vào thư viện.

## Trạng thái hiện tại

Dự án đang ở **Gói 0: đặc tả và nền Google-first**.

Trang `oauth/` đã kiểm chứng được luồng Google Drive với quyền `drive.file`, gồm đăng nhập, tạo/nhận lại thư mục thư viện, liệt kê, upload, tải lại và xóa file kiểm tra; metadata EPUB thật cũng đã được kiểm chứng. Đây vẫn là pilot giới hạn, chưa phải bản phát hành đại trà và không thay thế bản sao lưu độc lập.

Google Client ID công khai đã được cấu hình trong `oauth/config.js` và bản triển khai hiện tại đã nhận cấu hình đó. Client ID không phải secret. Người tự triển khai phải thay bằng Client ID của môi trường của họ; không commit client secret, token, cookie hoặc thông tin xác thực.

Root `index.html` hiện chuyển callback có `code` và `state` sang `oauth/`; các truy cập thông thường vẫn chuyển tới `prototype/`. Đây là hành vi hiện tại của prototype. Gói 0 không đổi giao diện hoặc runtime; Gói 1 sẽ thay entry app thật theo quyết định được chốt ở gói sau.

## MVP Google-first

- Đăng nhập Google; một tài khoản Google tương ứng với một thư viện/người dùng.
- Ứng dụng tự tạo hoặc nhận lại thư mục `Thư Viện Số` có dấu nhận diện; không cho người dùng chọn thư mục tùy ý.
- Chỉ cam kết nhận diện file do ứng dụng tạo hoặc upload qua ứng dụng.
- File người dùng tự chép trực tiếp vào Drive không thuộc phạm vi được cam kết của MVP Google-first.
- Metadata của item nguồn là dữ liệu chính; catalog chỉ là index có thể dựng lại.
- Metadata có thể đọc từ file, tên file hoặc nhập/sửa trên thiết bị.
- Tra metadata online chưa thuộc Gói 0.
- Gói 1 ưu tiên upload và đọc EPUB/CBZ.
- Gói 1 chỉ EPUB/CBZ; không upload/mở/đọc PDF. PDF thuộc Gói 3.
- Giao diện nền Thư Phòng Ấm đã duyệt tạm thời được giữ nguyên; Gói 0 không đổi giao diện/runtime.
- Không cần Calibre, máy chủ trung tâm giữ sách, bundler, package manager hoặc dependency mới trong Gói 0.

OneDrive được hoãn vô thời hạn trong giai đoạn Google-first. Azure/tenant, Microsoft OAuth, Google Picker, tra metadata online, đồng bộ xóa hoàn chỉnh, nhạc, TV và các định dạng ngoài phạm vi đã chốt đều không phải việc triển khai hiện hành.

## Kiểm chứng OAuth

Trang [`oauth/`](oauth/) là trang kiểm chứng độc lập, không phải bản app đọc sách hoàn chỉnh. Trang hiện kiểm chứng:

- Google Identity Services token flow.
- Quyền Google Drive `drive.file`.
- Tạo hoặc nhận lại thư mục `Thư Viện Số` có marker.
- Liệt kê nội dung trong phạm vi thư mục ứng dụng quản lý.
- Upload, tải lại và xóa một file kiểm tra.
- Đọc metadata EPUB thật trong phần lõi hiện có.

Access token chỉ giữ trong bộ nhớ của trang. Không commit client secret, token, cookie, API key hoặc dữ liệu cá nhân.

Tài liệu liên quan:

- [MVP Google-first Gói 0](docs/goi-0-mvp-google-first.md)
- [Kiến trúc OAuth](docs/oauth-architecture.md)
- [Hướng dẫn tạo Google Client ID](docs/huong-dan-tao-client-id-oauth.md)
- [Đặc tả v1.5 và tầm nhìn dài hạn](docs/dac-ta-mvp-thu-vien-so-v1.5.md)

## Nền chạy, kiểm tra và triển khai

Gói 0 không thêm toolchain hoặc dependency. Source tĩnh trong repository là artifact triển khai; không có bước build.

Kiểm tra:

```sh
git diff --check
node --test tests/
```

Chạy local:

```sh
python3 -m http.server 4173 --directory .
```

Mở:

```text
http://127.0.0.1:4173/
```

Kiểm tra production tại:

```text
https://chagaodau.github.io/thu-vien-so/
```

Mọi asset và redirect phải dùng đường dẫn tương đối để hoạt động dưới subpath `/thu-vien-so/`. Không được giả định ứng dụng luôn được phục vụ tại root `/`.

Deploy là commit và push source lên branch GitHub Pages đang được cấu hình cho repository. GitHub Pages phục vụ trực tiếp thư mục gốc. Gói 0 không có build artifact trung gian.

Khi tự triển khai:

- Dùng Google Web OAuth Client ID của môi trường đó.
- Đăng ký đúng authorized JavaScript origin và redirect URI HTTPS của môi trường đó.
- Thay Client ID công khai hiện có bằng Client ID của mình trong `oauth/config.js` hoặc cấu hình runtime hiện hành.
- Không commit client secret, token, cookie, email riêng tư hoặc thông tin đăng nhập.
- Kiểm tra lại đăng nhập, tạo/nhận lại root, upload, tải, xóa, lỗi quyền và hoạt động dưới subpath.

## Giới hạn hiện tại

- `drive.file` không phải quyền quét toàn bộ Drive.
- File tự chép vào thư mục có thể không được ứng dụng nhìn thấy nếu không do ứng dụng tạo hoặc không được cấp quyền phù hợp.
- Mất quyền truy cập, root bị đổi tên/xóa, token hết hạn, mất mạng hoặc nhiều trạng thái root bất thường phải được báo lỗi rõ ràng; không tự tạo thư viện trùng.
- Prototype vẫn dùng dữ liệu mẫu và không phải app đọc sách thật.
- Gói 0 không thay đổi giao diện, reader hoặc runtime app.

## Giấy phép

Dự án được phát hành theo **GNU Affero General Public License v3.0 (AGPL-3.0)**. Xem file [`LICENSE`](LICENSE).
