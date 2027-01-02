# Hướng dẫn tạo Client ID OAuth cho Thư Viện Số

Mục đích: tạo **Client ID công khai** để bản kiểm chứng trên GitHub Pages đăng nhập Google Drive và OneDrive. Chỉ gửi Client ID cho Muse. **Không gửi Client Secret, mật khẩu, cookie hay mã xác thực.**

Địa chỉ bản kiểm chứng:

- Trang ứng dụng: `https://chagaodau.github.io/thu-vien-so/`
- Redirect URI dùng chung: `https://chagaodau.github.io/thu-vien-so/`
- Authorized JavaScript origin của Google: `https://chagaodau.github.io`

## A. Google Drive

1. Mở Google Cloud Console, chọn hoặc tạo project dành riêng cho Thư Viện Số. Điểm kiểm tra: tên project hiện ở thanh trên cùng; nếu đang ở project của ứng dụng khác thì dừng và chụp màn hình.
2. Vào **APIs & Services → Library**, tìm **Google Drive API**, bấm **Enable**. Điểm kiểm tra: trang API hiện trạng thái đã bật.
3. Vào **Google Auth Platform** (giao diện cũ có thể là **APIs & Services → OAuth consent screen**):
   - App name: `Thư Viện Số`
   - User support email: email của anh Khoa.
   - Audience/User type: **External**.
   - Publishing status: giữ **Testing** trong vòng kiểm chứng.
   - Thêm email Google sẽ dùng test vào **Test users**.
   - Điểm kiểm tra: trạng thái là Testing và email test đã nằm trong danh sách.
4. Vào **Data Access** hoặc phần Scopes của OAuth consent screen, thêm scope:
   - `https://www.googleapis.com/auth/drive.file`
   - Không thêm `drive.readonly` hoặc `drive` trong vòng đầu. Hai scope này rộng và thuộc nhóm restricted, có thể kéo theo quy trình xác minh ứng dụng/đánh giá bảo mật khi phát hành công khai.
   - `drive.file` chỉ cho ứng dụng làm việc với file/thư mục do ứng dụng tạo hoặc người dùng chọn qua Google Picker. Ứng dụng không cho chọn thư mục có sẵn; nó tự tạo/nhận lại thư mục “Thư Viện Số”. File tự chép vào thư mục có thể không được nhìn thấy nếu chưa cấp quyền qua Picker; không quét toàn bộ Drive.
5. Vào **Clients** hoặc **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - Name: `Thu Vien So GitHub Pages`
   - Authorized JavaScript origins: `https://chagaodau.github.io`
   - Authorized redirect URIs: `https://chagaodau.github.io/thu-vien-so/`
   - Bấm **Create**.
6. Sao chép **Client ID** gửi Muse. Google có thể hiện Client Secret: không sao chép/gửi, không đưa vào GitHub hay frontend.
7. Nếu màn hình khác các tên trên, dừng tại màn hình đang đứng và chụp gửi Muse; không tự chọn scope rộng hơn.

Kiến trúc đã chốt khi triển khai (02/01/2027): Google dùng **Google Identity Services token flow** (`initTokenClient`, popup) với scope `drive.file`, access token chỉ giữ trong bộ nhớ — không dùng authorization code exchange nên không cần Client Secret trong frontend. Authorized JavaScript origin `https://chagaodau.github.io` là mục bắt buộc phải đúng; redirect URI vẫn khai như trên để dự phòng. Vòng này chưa có Google Picker (Picker cần thêm API key) nên ứng dụng tự tạo/tìm thư mục gốc “Thư Viện Số” do chính ứng dụng tạo; không chọn thư mục có sẵn.

## B. Microsoft OneDrive

1. Mở Microsoft Entra admin center, vào **Entra ID → App registrations → New registration**.
2. Điền:
   - Name: `Thu Vien So`
   - Supported account types: **Accounts in any organizational directory and personal Microsoft accounts** nếu muốn dùng cả OneDrive cá nhân và Microsoft 365; nếu chỉ test tài khoản cá nhân, vẫn chọn mục có personal Microsoft accounts.
   - Redirect URI: chọn nền tảng **Single-page application (SPA)**, nhập `https://chagaodau.github.io/thu-vien-so/`
   - Bấm **Register**.
   - Điểm kiểm tra: redirect URI nằm trong mục Single-page application, không nằm trong Web.
3. Tại trang Overview, sao chép **Application (client) ID** gửi Muse. Không tạo/gửi Client Secret; SPA dùng Authorization Code + PKCE.
4. Vào **API permissions → Add a permission → Microsoft Graph → Delegated permissions**, thêm:
   - `Files.ReadWrite`
   - `offline_access`
   - `openid`
   - `profile`
   - `User.Read` nếu giao diện yêu cầu thông tin đăng nhập cơ bản.
5. Không thêm `Files.ReadWrite.All`. `Files.ReadWrite.AppFolder` hẹp hơn nhưng đặt dữ liệu trong thư mục ứng dụng riêng; mô hình đã chốt là thư mục “Thư Viện Số” nhìn thấy được do ứng dụng tự tạo/nhận lại bằng file marker, nên vòng kiểm chứng dùng `Files.ReadWrite` và khóa mọi thao tác vào thư mục đó.
6. Nếu tài khoản tổ chức yêu cầu admin consent, dừng và chụp màn hình; tài khoản cá nhân thường tự đồng ý khi đăng nhập.
7. Nếu không thấy personal Microsoft accounts hoặc nền tảng SPA, dừng và chụp màn hình đang đứng.

## C. Sau khi có hai Client ID

Gửi Muse đúng hai dòng:

```text
Google Client ID: ...
Microsoft Application (client) ID: ...
```

Không gửi Client Secret. Muse sẽ cấu hình public client ID, đăng nhập thử, để ứng dụng tự tạo/nhận lại thư mục “Thư Viện Số”, liệt kê nội dung trong root, upload file kiểm tra nhỏ, tải lại và xóa file kiểm tra. Không dùng sách thật trong vòng đầu.

## Nguồn chính thức đã đối chiếu

- Google Drive scopes: https://developers.google.com/workspace/docs/api/auth
- Google OAuth client cho web: https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid
- Microsoft SPA Authorization Code + PKCE: https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-single-page-app-sign-in
- Quyền OneDrive/Microsoft Graph: https://learn.microsoft.com/en-us/onedrive/developer/rest-api/concepts/permissions_reference?view=odsp-graph-online
- App Folder OneDrive: https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder
