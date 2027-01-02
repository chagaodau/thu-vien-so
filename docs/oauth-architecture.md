# Kiến trúc kiểm chứng OAuth

## Phạm vi vòng này

`oauth/` là trang kiểm chứng độc lập cho GitHub Pages. Trang chỉ thử đăng nhập, tự tạo/nhận lại thư mục thư viện, liệt kê, upload một file văn bản nhỏ, tải lại kiểm chứng nội dung và xóa file kiểm tra. Không có dữ liệu sách thật, client secret, token hay API key trong repository.

## Google Drive

- Dùng **Google Identity Services token flow** (`google.accounts.oauth2.initTokenClient`), không dùng authorization-code exchange ở frontend. Google Web application authorization-code exchange thường cần client secret; web tĩnh không có nơi an toàn để giữ secret.
- Scope: `https://www.googleapis.com/auth/drive.file`.
- Access token chỉ ở bộ nhớ JavaScript, không lưu `localStorage`; đăng xuất cố gắng gọi revoke rồi xóa token.
- Ứng dụng tìm hoặc tạo thư mục `Thư Viện Số` có `appProperties[thu-vien-so-root]=true`, lưu ID root trong `localStorage`, rồi giới hạn truy vấn con bằng `parents`.
- Mỗi tải/xóa file kiểm tra đều đọc metadata và yêu cầu `parents` chứa root trước khi thao tác.
- Không cho chọn thư mục có sẵn. Với `drive.file`, ứng dụng chỉ bảo đảm thấy file/thư mục do ứng dụng tạo hoặc file người dùng cấp quyền qua Google Picker; file tự chép vào thư mục có thể không quét được. Muốn quét thư mục đúng nghĩa phải đánh giá Picker/API key hoặc scope rộng hơn và xác minh ứng dụng.

## OneDrive

- Dùng Authorization Code + **PKCE S256** cho SPA, không gửi `client_secret`.
- Redirect URI cố định của bản GitHub Pages: `https://chagaodau.github.io/thu-vien-so/` (khi tự triển khai phải đăng ký root URL tương ứng).
- Scope: `Files.ReadWrite offline_access openid profile`.
- `state` và `code_verifier` chỉ ở `sessionStorage` trong lúc callback; access token chỉ ở bộ nhớ. Dù xin `offline_access`, refresh token mặc định không lưu `localStorage`: web tĩnh không có kho bí mật phù hợp, và lưu lâu dài làm tăng tác động nếu XSS/local profile bị lộ. Đổi lại, người dùng có thể phải đăng nhập lại sau khi token hết hạn; cơ chế refresh an toàn hơn cần được thiết kế ở vòng sau.
- Sau đăng nhập, ứng dụng tìm thư mục cấp gốc tên “Thư Viện Số” có file marker `.thu-vien-so.library-marker.json` hợp lệ. Có nhiều marker hoặc thư mục cùng tên thiếu marker thì dừng, không tự tạo trùng. Chưa có thư mục cùng tên mới tạo thư mục và marker. ID thư viện lưu local theo khóa tài khoản để khởi động lại nhanh nhưng luôn kiểm chứng marker khi đăng nhập.
- Tải/xóa kiểm tra `parentReference.id` trước khi tiếp tục.

## Callback và cấu hình

Root `index.html` kiểm tra URL có đồng thời `code` và `state` hay không. Khi có, nó chuyển tới `oauth/` bằng URL tương đối và giữ nguyên query; khi không có callback thì giữ redirect cũ tới `prototype/`. `oauth/config.js` có thể chứa Client ID công khai để trống; trang cũng cho nhập và lưu Client ID trên trình duyệt. Không đưa client secret/API key/token vào file.

## Giới hạn và việc còn thiếu

1. Chưa thể coi đây là bản phát hành dùng thư viện thật: cần kiểm thử trên tài khoản cá nhân với upload/tải file lớn, mất mạng, 401, root bị đổi tên/xóa/khôi phục và trình duyệt khác.
2. Google cần cấu hình OAuth consent screen, authorized JavaScript origins, client ID đúng loại Web application; nếu dùng scope rộng hơn `drive.file` cần xem xét xác minh ứng dụng Google.
3. Google Picker/API key hoặc scope rộng hơn là việc còn thiếu nếu muốn quét file người dùng tự chép vào thư mục; mô hình hiện tại không chọn thư mục có sẵn.
4. Microsoft cần đăng ký SPA redirect URI chính xác; tenant có thể yêu cầu admin consent cho quyền Graph. Cần quyết định chính sách refresh token trước khi dùng lâu dài.
5. Quyền OAuth thực tế có thể rộng hơn root; ràng buộc root là quy tắc ứng dụng, không phải sandbox do nhà cung cấp áp đặt. Root bị mất không được tự tạo root mới trong luồng thư viện thật.


## Một tài khoản = một thư viện/người dùng

- Khóa thư viện local suy từ định danh ổn định của tài khoản (Google `sub`; Microsoft `oid` + `tid` khi có), không dùng email làm khóa. Google và Microsoft luôn là hai thư viện khác nhau.
- Đổi thư viện là đăng xuất rồi đăng nhập tài khoản khác. Đăng xuất chỉ xóa token trong bộ nhớ và hỏi xóa bản tải local của thư viện đó; sách cloud, tiến độ và cài đặt không tự bị xóa.
- Dữ liệu local phải phân vùng theo khóa thư viện để hai tài khoản trên cùng thiết bị không lẫn bản tải/tiến độ/cài đặt.

## Metadata tự điền

- `oauth/metadata-core.js` đọc EPUB OPF/bìa, CBZ ComicInfo/ảnh đầu, PDF Info metadata và suy từ tên file ngay trên trình duyệt.
- Tra Open Library chỉ khi người dùng bấm tìm và đồng ý; Google Books chỉ khi có API key cấu hình. Ứng viên ghi nguồn/độ chắc, không ghi đè trường sửa tay, không tìm thấy thì để trống.
- Bìa ứng viên được chọn sẽ tải bản sao và upload vào thư mục thư viện; CORS/hotlink/rate limit có thể chặn tải. Sách Việt/truyện tranh có thể thiếu hoặc sai dữ liệu. PDF chưa trích bìa trang đầu trong vòng kiểm chứng.
