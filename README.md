# Thư Viện Số

Thư Viện Số là công cụ miễn phí, mã nguồn mở giúp người dùng tự quản lý và đọc Sách/Truyện Tranh của chính họ trên OneDrive hoặc Google Drive.

Ứng dụng **không giữ, không phân phối và không bán sách**. Mỗi tài khoản Google/Microsoft có đúng một thư viện/người dùng; file nằm trong thư mục “Thư Viện Số” do ứng dụng tự tạo trong tài khoản đó. Người dùng chịu hoàn toàn trách nhiệm về quyền sử dụng và bản quyền đối với file họ đưa vào thư viện.

## Trạng thái hiện tại

Dự án đang ở giai đoạn **nguyên mẫu và đặc tả MVP**. Nguyên mẫu dùng dữ liệu mẫu; trang `oauth/` đã có code đăng nhập thật nhưng chưa kiểm chứng với Client ID/tài khoản thật, chưa phải bản dùng với thư viện thật.

## Định hướng MVP

- Đăng nhập OneDrive hoặc Google Drive; một tài khoản là một thư viện/người dùng, ứng dụng tự tạo/nhận lại thư mục “Thư Viện Số” có dấu nhận diện và không cho chọn thư mục có sẵn.
- Upload Sách/Truyện Tranh, tự điền thông tin/bìa từ file và tên file, tra Open Library/Google Books khi người dùng đồng ý, rồi sửa tay trước khi lưu.
- Sách có trường “Giới thiệu sách” không bắt buộc; Truyện Tranh không có trường này.
- Trình đọc cân bằng Sách và Truyện Tranh, có chế độ toàn màn hình.
- Đồng bộ tiến độ và bản tải trên thiết bị qua kho cloud của người dùng.
- Không cần Calibre, không máy chủ trung tâm giữ sách.

## Kiểm chứng OAuth thật

Trang [`oauth/`](oauth/) là vòng kiểm chứng thật độc lập, không phải nguyên mẫu mô phỏng. Khi đã cấu hình Client ID riêng, trang có thể đăng nhập Google Drive bằng GIS token flow hoặc OneDrive bằng Authorization Code + PKCE, tự tạo/nhận lại thư mục thư viện, liệt kê và upload → tải lại → xóa một file văn bản kiểm tra. Chưa có Client ID thì nút đăng nhập bị vô hiệu; không có thông tin đăng nhập giả.

- Kiến trúc và giới hạn: [`docs/oauth-architecture.md`](docs/oauth-architecture.md)
- Kiểm tra lõi: chạy `node --test tests/`
- Root GitHub Pages chuyển callback OneDrive có `code` + `state` sang `oauth/`, còn truy cập bình thường vẫn mở `prototype/`.

Tự triển khai: tạo OAuth client riêng, đăng ký đúng origin/redirect URI HTTPS của bản triển khai, rồi nhập Client ID trên trang OAuth hoặc điền vào `oauth/config.js`. Google dùng Web client ID cho GIS; OneDrive dùng SPA redirect URI. Không đưa client secret, API key hoặc token vào repository. Không còn chọn thư mục có sẵn ở cả hai nhà cung cấp. Google dùng marker `appProperties`; OneDrive dùng file marker trong thư mục. Với Google `drive.file`, file tự chép vào thư mục có thể không được ứng dụng nhìn thấy nếu chưa cấp quyền qua Picker.

## Tài liệu và nguyên mẫu

- Đặc tả MVP: [`docs/dac-ta-mvp-thu-vien-so-v1.5.md`](docs/dac-ta-mvp-thu-vien-so-v1.5.md)
- Nguyên mẫu tĩnh: [`prototype/index.html`](prototype/index.html) nếu bản xuất độc lập được đưa vào repository.

Nguyên mẫu chỉ chứa dữ liệu mẫu. Không đưa sách, dữ liệu cá nhân, API key, cookie hoặc thông tin đăng nhập vào repository.

## Tự triển khai

Bản thật dự kiến là web tĩnh/PWA chạy trên GitHub Pages hoặc hosting tĩnh HTTPS tương đương. Người tự triển khai cần:

1. Tạo OAuth client riêng cho Google Drive và/hoặc Microsoft OneDrive.
2. Đăng ký đúng redirect URI HTTPS của bản triển khai.
3. Cấu hình client ID công khai theo hướng dẫn của bản phát hành; không đưa client secret vào frontend hoặc repository.
4. Kiểm thử tạo/nhận lại thư mục thư viện, upload/tải file, đổi tên/xóa/khôi phục thư mục và marker trước khi dùng dữ liệu thật.

OAuth thật và phạm vi quyền của từng nhà cung cấp vẫn cần kiểm chứng trong giai đoạn dựng bản thật.

## Giấy phép

Dự án được phát hành theo **GNU Affero General Public License v3.0 (AGPL-3.0)**. Xem file [`LICENSE`](LICENSE).
