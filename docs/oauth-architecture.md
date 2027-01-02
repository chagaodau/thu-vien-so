# Kiến trúc OAuth Google-first

## 1. Phạm vi

`oauth/` là trang kiểm chứng độc lập cho Google Drive, không phải app thư viện hoàn chỉnh.

Gói 0 chỉ chốt Google Drive cho triển khai hiện hành. OneDrive được hoãn vô thời hạn trong giai đoạn Google-first. Nếu repository còn code hoặc đường dẫn tương thích cũ liên quan đến OneDrive, phần đó chỉ là khả năng tương thích lịch sử, không phải cam kết sản phẩm, không phải backend được hướng dẫn triển khai và không thuộc tiêu chí nghiệm thu Google-first.

Trang kiểm chứng hiện thực hiện:

- Đăng nhập Google.
- Tạo hoặc nhận lại thư mục `Thư Viện Số`.
- Liệt kê nội dung trong phạm vi quyền cho phép.
- Upload một file kiểm tra nhỏ.
- Tải lại để kiểm tra nội dung.
- Xóa file kiểm tra.
- Đọc metadata EPUB thật bằng phần lõi hiện có.

Không đưa dữ liệu sách thật, client secret, access token, cookie hoặc thông tin xác thực vào repository.

## 2. Google Identity Services

Google dùng Google Identity Services token flow:

```text
google.accounts.oauth2.initTokenClient
```

Ứng dụng không thực hiện authorization-code exchange ở frontend. Web tĩnh không có nơi an toàn để giữ client secret; token flow phù hợp với mô hình kiểm chứng hiện hành.

Scope hiện hành:

```text
https://www.googleapis.com/auth/drive.file
```

`drive.file` giới hạn khả năng nhìn thấy và thao tác. Ứng dụng chỉ cam kết nhận diện:

- File do ứng dụng tạo.
- File được upload qua ứng dụng.
- Đối tượng mà Google cấp quyền phù hợp cho ứng dụng trong workflow hiện hành.

File người dùng tự chép trực tiếp vào thư mục Drive có thể không được nhìn thấy. Gói 0 không hứa quét hoặc nhập các file đó.

Access token:

- Chỉ giữ trong bộ nhớ JavaScript.
- Không commit vào source.
- Không ghi vào tài liệu.
- Không đưa vào URL.
- Khi đăng xuất, ứng dụng cố gắng revoke và xóa token trong bộ nhớ.

## 3. Nhận diện thư mục thư viện

Ứng dụng tìm hoặc tạo thư mục `Thư Viện Số` có marker:

```text
appProperties[thu-vien-so-root]=true
```

Tên thư mục không phải bằng chứng duy nhất. Khi thao tác với root hoặc file con:

- Xác minh ID root.
- Kiểm tra quan hệ `parents` khi phù hợp.
- Giới hạn truy vấn trong root và các đối tượng do ứng dụng quản lý.
- Không tự chọn ngẫu nhiên nếu có nhiều root hợp lệ.
- Không tự tạo root mới khi root cũ mất quyền, bị xóa hoặc chưa xác định được.
- Báo trạng thái cần khôi phục/xử lý thay vì tạo dữ liệu trùng.

ID root có thể được lưu local để khởi động lại nhanh, nhưng không thay thế bước xác minh quyền và metadata.

## 4. Callback và đường dẫn

Root `index.html` hiện:

- Kiểm tra URL có đồng thời `code` và `state` hay không.
- Khi có hai tham số này, chuyển sang `oauth/` bằng đường dẫn tương đối và giữ query.
- Khi không có callback, chuyển tới `prototype/`.

Đây là hành vi hiện tại của repository. Gói 0 không sửa callback, không đổi runtime và không thay entry app thật.

Mọi kiểm tra production phải dùng subpath:

```text
https://chagaodau.github.io/thu-vien-so/
```

Asset và redirect không được giả định ứng dụng chạy tại `/`.

## 5. Cấu hình Client ID

Google Client ID công khai đã được cấu hình trong `oauth/config.js` ở triển khai hiện tại. Tài liệu không nêu giá trị Client ID.

Client ID:

- Là thông tin cấu hình công khai.
- Không phải client secret.
- Có thể xuất hiện trong frontend.
- Người tự triển khai phải thay bằng Client ID của môi trường riêng.
- Phải đăng ký đúng authorized JavaScript origin và redirect URI.
- Không được dùng thay cho secret hoặc token.

Không commit:

- Client secret.
- Access token.
- Refresh token.
- Cookie.
- Mật khẩu.
- Email riêng tư.
- Thông tin đăng nhập.
- API key không cần thiết cho phạm vi hiện hành.

## 6. OneDrive

OneDrive được hoãn vô thời hạn trong giai đoạn Google-first.

Các tham chiếu OneDrive, Microsoft, Graph, Azure hoặc tenant còn tồn tại trong code/document lịch sử chỉ được xem là tương thích cũ hoặc bối cảnh lịch sử. Chúng không phải:

- Backend hiện hành.
- Phạm vi MVP hiện hành.
- Việc cần tạo client.
- Tiêu chí nghiệm thu Gói 0.
- Cam kết sản phẩm.

Không có hướng dẫn triển khai OneDrive trong kiến trúc hiện hành.

## 7. Giới hạn bảo mật và vận hành

- OAuth frontend không phải môi trường giữ secret.
- Scope `drive.file` không phải sandbox tuyệt đối cho mọi dữ liệu trong Drive.
- Ràng buộc root là quy tắc ứng dụng; quyền thực tế do Google cấp có thể rộng hơn.
- XSS hoặc môi trường trình duyệt bị xâm nhập có thể ảnh hưởng token trong phiên.
- Gói 0 không triển khai server trung tâm để giữ token hoặc file.
- Gói 0 không triển khai service worker, build tool hoặc dependency mới.

Các lỗi 401, 403, token hết hạn, mất mạng, root mất quyền và file ngoài phạm vi phải được báo rõ; không được coi thao tác là thành công khi provider chưa xác nhận.

## 8. Metadata và dữ liệu

Metadata item có thể đến từ:

- Metadata trong file.
- Tên file.
- Dữ liệu người dùng nhập hoặc sửa.

Metadata người dùng sửa không được nguồn tự động ghi đè.

Trong Google-first Gói 0:

- Tra Open Library chưa bật.
- Tra Google Books chưa bật.
- Không gửi dữ liệu item tới nguồn online mà không có consent rõ.
- Catalog chỉ là index dẫn xuất.
- Metadata item là nguồn chính.
- Thiếu catalog không đồng nghĩa mất dữ liệu nguồn.

## 9. Việc còn thiếu

Trước app thật cần kiểm chứng thêm:

1. Upload và tải file lớn.
2. Mất mạng giữa các bước.
3. Token hết hạn và xin lại quyền.
4. Root bị đổi tên, xóa hoặc mất quyền.
5. Nhiều root có marker.
6. Đổi tài khoản trên cùng thiết bị.
7. Cache local và phân vùng dữ liệu theo tài khoản.
8. Hoạt động ổn định dưới GitHub Pages subpath.
9. Reader EPUB/CBZ của Gói 1.
10. Chiến lược catalog có thể dựng lại.
11. Chính sách nhập file tự chép nếu sau này cần hỗ trợ.

Google Picker, scope rộng hơn hoặc tra metadata online chỉ được đánh giá sau MVP, không phải việc tự động thêm trong Gói 0.
