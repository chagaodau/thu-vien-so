# Kiến trúc kiểm chứng OAuth

## Phạm vi vòng này

`oauth/` là trang kiểm chứng độc lập cho GitHub Pages. Trang chỉ thử đăng nhập, chọn/khởi tạo root, liệt kê, upload một file văn bản nhỏ, tải lại kiểm chứng nội dung và xóa file kiểm tra. Không có dữ liệu sách thật, client secret, token hay API key trong repository.

## Google Drive

- Dùng **Google Identity Services token flow** (`google.accounts.oauth2.initTokenClient`), không dùng authorization-code exchange ở frontend. Google Web application authorization-code exchange thường cần client secret; web tĩnh không có nơi an toàn để giữ secret.
- Scope: `https://www.googleapis.com/auth/drive.file`.
- Access token chỉ ở bộ nhớ JavaScript, không lưu `localStorage`; đăng xuất cố gắng gọi revoke rồi xóa token.
- Ứng dụng tìm hoặc tạo thư mục `Thư Viện Số` có `appProperties[thu-vien-so-root]=true`, lưu ID root trong `localStorage`, rồi giới hạn truy vấn con bằng `parents`.
- Mỗi tải/xóa file kiểm tra đều đọc metadata và yêu cầu `parents` chứa root trước khi thao tác.
- Vòng này **chưa dùng Google Picker** vì Picker cần API key. Với `drive.file`, ứng dụng chưa thể chọn tùy ý một thư mục có sẵn mà ứng dụng chưa tạo/được cấp quyền nhìn thấy. Vòng sau cần Picker + API key hoặc đánh giá scope rộng hơn.

## OneDrive

- Dùng Authorization Code + **PKCE S256** cho SPA, không gửi `client_secret`.
- Redirect URI cố định của bản GitHub Pages: `https://chagaodau.github.io/thu-vien-so/` (khi tự triển khai phải đăng ký root URL tương ứng).
- Scope: `Files.ReadWrite offline_access openid profile`.
- `state` và `code_verifier` chỉ ở `sessionStorage` trong lúc callback; access token chỉ ở bộ nhớ. Dù xin `offline_access`, refresh token mặc định không lưu `localStorage`: web tĩnh không có kho bí mật phù hợp, và lưu lâu dài làm tăng tác động nếu XSS/local profile bị lộ. Đổi lại, người dùng có thể phải đăng nhập lại sau khi token hết hạn; cơ chế refresh an toàn hơn cần được thiết kế ở vòng sau.
- Sau đăng nhập, người dùng chọn thư mục cấp gốc OneDrive hoặc tạo thư mục mới. ID root lưu localStorage để khởi động lại nhanh; mọi thao tác chỉ gọi `/me/drive/items/{rootId}/children` hoặc file trực tiếp trong root.
- Tải/xóa kiểm tra `parentReference.id` trước khi tiếp tục.

## Callback và cấu hình

Root `index.html` kiểm tra URL có đồng thời `code` và `state` hay không. Khi có, nó chuyển tới `oauth/` bằng URL tương đối và giữ nguyên query; khi không có callback thì giữ redirect cũ tới `prototype/`. `oauth/config.js` có thể chứa Client ID công khai để trống; trang cũng cho nhập và lưu Client ID trên trình duyệt. Không đưa client secret/API key/token vào file.

## Giới hạn và việc còn thiếu

1. Chưa thể coi đây là bản phát hành dùng thư viện thật: cần kiểm thử trên tài khoản cá nhân với upload/tải file lớn, mất mạng, 401, root bị đổi tên/xóa/khôi phục và trình duyệt khác.
2. Google cần cấu hình OAuth consent screen, authorized JavaScript origins, client ID đúng loại Web application; nếu dùng scope rộng hơn `drive.file` cần xem xét xác minh ứng dụng Google.
3. Google Picker + API key và quyết định scope là việc còn thiếu để chọn thư mục có sẵn tùy ý.
4. Microsoft cần đăng ký SPA redirect URI chính xác; tenant có thể yêu cầu admin consent cho quyền Graph. Cần quyết định chính sách refresh token trước khi dùng lâu dài.
5. Quyền OAuth thực tế có thể rộng hơn root; ràng buộc root là quy tắc ứng dụng, không phải sandbox do nhà cung cấp áp đặt. Root bị mất không được tự tạo root mới trong luồng thư viện thật.
