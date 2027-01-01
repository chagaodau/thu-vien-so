# Thư Viện Số

Thư Viện Số là công cụ miễn phí, mã nguồn mở giúp người dùng tự quản lý và đọc Sách/Truyện Tranh của chính họ trên OneDrive hoặc Google Drive.

Ứng dụng **không giữ, không phân phối và không bán sách**. File nằm trong thư mục cloud do người dùng chọn. Người dùng chịu hoàn toàn trách nhiệm về quyền sử dụng và bản quyền đối với file họ đưa vào thư viện.

## Trạng thái hiện tại

Dự án đang ở giai đoạn **nguyên mẫu và đặc tả MVP**. Nguyên mẫu dùng dữ liệu mẫu, chưa kết nối OAuth thật với OneDrive/Google Drive và chưa phải bản dùng với thư viện thật.

## Định hướng MVP

- Chọn OneDrive hoặc Google Drive, chỉ làm việc trong một thư mục thư viện do người dùng chọn.
- Upload Sách/Truyện Tranh, sửa thông tin, ảnh bìa và Nhãn trên web.
- Sách có trường “Giới thiệu sách” không bắt buộc; Truyện Tranh không có trường này.
- Trình đọc cân bằng Sách và Truyện Tranh, có chế độ toàn màn hình.
- Đồng bộ tiến độ và bản tải trên thiết bị qua kho cloud của người dùng.
- Không cần Calibre, không máy chủ trung tâm giữ sách.

## Tài liệu và nguyên mẫu

- Đặc tả MVP: [`docs/dac-ta-mvp-thu-vien-so-v1.4.md`](docs/dac-ta-mvp-thu-vien-so-v1.4.md)
- Nguyên mẫu tĩnh: [`prototype/index.html`](prototype/index.html) nếu bản xuất độc lập được đưa vào repository.

Nguyên mẫu chỉ chứa dữ liệu mẫu. Không đưa sách, dữ liệu cá nhân, API key, cookie hoặc thông tin đăng nhập vào repository.

## Tự triển khai

Bản thật dự kiến là web tĩnh/PWA chạy trên GitHub Pages hoặc hosting tĩnh HTTPS tương đương. Người tự triển khai cần:

1. Tạo OAuth client riêng cho Google Drive và/hoặc Microsoft OneDrive.
2. Đăng ký đúng redirect URI HTTPS của bản triển khai.
3. Cấu hình client ID công khai theo hướng dẫn của bản phát hành; không đưa client secret vào frontend hoặc repository.
4. Kiểm thử chọn thư mục, upload/tải file, đổi tên/xóa/khôi phục thư mục gốc trước khi dùng dữ liệu thật.

OAuth thật và phạm vi quyền của từng nhà cung cấp vẫn cần kiểm chứng trong giai đoạn dựng bản thật.

## Giấy phép

Dự án được phát hành theo **GNU Affero General Public License v3.0 (AGPL-3.0)**. Xem file [`LICENSE`](LICENSE).
