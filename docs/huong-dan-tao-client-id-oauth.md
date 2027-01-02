# Hướng dẫn tạo Google Client ID OAuth cho Thư Viện Số

## 1. Mục đích

Tài liệu này chỉ hướng dẫn tạo **Google Web OAuth Client ID** cho triển khai Google Drive hiện hành.

Google Client ID công khai đã được cấu hình trong `oauth/config.js` của bản triển khai hiện tại. Tài liệu không nêu giá trị Client ID. Người tự triển khai phải dùng Client ID của môi trường của họ và thay cấu hình hiện có bằng giá trị đó.

Client ID không phải secret và có thể xuất hiện trong frontend. Tuyệt đối không commit hoặc gửi:

- Client Secret.
- Access token.
- Refresh token.
- Cookie.
- Mật khẩu.
- Email riêng tư.
- Mã xác thực.

OneDrive được hoãn vô thời hạn trong giai đoạn Google-first. Không cần tạo Microsoft client cho phạm vi hiện hành.

## 2. Địa chỉ triển khai mẫu

Các địa chỉ dưới đây là địa chỉ của bản GitHub Pages hiện hành:

- Trang ứng dụng: `https://chagaodau.github.io/thu-vien-so/`
- Redirect URI: `https://chagaodau.github.io/thu-vien-so/`
- Authorized JavaScript origin: `https://chagaodau.github.io`

Khi tự triển khai, thay các địa chỉ này bằng origin và subpath HTTPS thực tế của môi trường đó.

## 3. Tạo Google Cloud project

1. Mở Google Cloud Console.
2. Chọn project dành cho triển khai Thư Viện Số hoặc tạo project riêng.
3. Kiểm tra tên project trước khi thay đổi cấu hình.
4. Không dùng project của ứng dụng khác nếu chưa xác nhận quyền quản trị.

## 4. Bật Google Drive API

1. Vào **APIs & Services → Library**.
2. Tìm **Google Drive API**.
3. Bấm **Enable**.
4. Kiểm tra trang API hiển thị trạng thái đã bật.

## 5. Cấu hình OAuth consent screen

Trong Google Auth Platform hoặc giao diện cũ **APIs & Services → OAuth consent screen**:

1. Đặt tên ứng dụng phù hợp, chẳng hạn `Thư Viện Số`.
2. Chọn loại audience phù hợp với cách triển khai.
3. Trong giai đoạn kiểm chứng, có thể giữ trạng thái Testing theo chính sách của Google.
4. Thêm tài khoản thử nghiệm cần dùng theo chính sách của project.
5. Chỉ thêm scope cần thiết:

```text
https://www.googleapis.com/auth/drive.file
```

Không thêm `drive.readonly` hoặc `drive` rộng hơn cho Gói 0. `drive.file` chỉ bảo đảm phạm vi file do ứng dụng tạo/upload hoặc được cấp quyền theo workflow phù hợp; không phải quyền quét toàn bộ Drive.

## 6. Tạo Web OAuth Client ID

1. Vào **Clients** hoặc **APIs & Services → Credentials**.
2. Chọn **Create credentials → OAuth client ID**.
3. Chọn application type **Web application**.
4. Đặt tên nhận diện cho môi trường, chẳng hạn `Thu Vien So GitHub Pages`.
5. Thêm authorized JavaScript origin:

```text
https://chagaodau.github.io
```

6. Thêm authorized redirect URI:

```text
https://chagaodau.github.io/thu-vien-so/
```

7. Với môi trường khác, thay bằng origin và redirect URI của chính môi trường đó.
8. Bấm **Create**.
9. Sao chép giá trị **Client ID** công khai.
10. Không sao chép, gửi hoặc commit Client Secret.

## 7. Cấu hình trong repository

Thay Client ID hiện có trong `oauth/config.js` bằng Client ID của môi trường tự triển khai theo cấu trúc cấu hình đang có.

Không đưa giá trị Client ID cụ thể vào tài liệu, patch hoặc báo cáo công khai.

Không đưa vào repository:

```text
client secret
access token
refresh token
cookie
password
private email
```

Client ID công khai không được xem là secret, nhưng việc công khai Client ID không cho phép công khai các thông tin xác thực khác.

## 8. Kiểm tra sau cấu hình

Chạy kiểm tra tĩnh và test:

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

Kiểm tra production dưới subpath:

```text
https://chagaodau.github.io/thu-vien-so/
```

Trong trang OAuth, kiểm tra theo thứ tự:

1. Đăng nhập Google.
2. Chấp thuận đúng scope đã cấu hình.
3. Ứng dụng tạo hoặc nhận lại thư mục `Thư Viện Số`.
4. Ứng dụng liệt kê được đối tượng trong phạm vi cho phép.
5. Upload file kiểm tra nhỏ.
6. Tải lại và xác nhận nội dung.
7. Xóa file kiểm tra.
8. Đăng xuất và xác nhận token trong bộ nhớ được dọn.

Không dùng sách thật trong vòng kiểm chứng OAuth đầu tiên.

## 9. Giới hạn cần nhớ

- File tự chép trực tiếp vào Drive có thể không được ứng dụng nhìn thấy với `drive.file`.
- Gói 0 không dùng Google Picker.
- Gói 0 không quét toàn bộ Drive.
- Gói 0 không tra metadata online.
- Gói 0 không thêm dependency hoặc bước build.
- Client ID sai origin/redirect URI sẽ làm đăng nhập thất bại.
- Client secret không được đưa vào frontend vì frontend là môi trường công khai.

## 10. OneDrive

OneDrive được hoãn vô thời hạn trong giai đoạn Google-first. Không tạo Microsoft client, không đăng ký Microsoft redirect URI và không cấu hình Microsoft Graph cho phạm vi hiện hành. Các tham chiếu OneDrive còn lại trong code hoặc tài liệu lịch sử không phải hướng dẫn triển khai và không phải cam kết sản phẩm.
