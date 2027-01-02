# Gói 0 — MVP Google-first

## 1. Mục đích

Gói 0 chốt phạm vi, dữ liệu, kiến trúc kiểm chứng và tiêu chí nghiệm thu tối thiểu cho Thư Viện Số theo hướng Google-first.

Mục tiêu của Gói 0 không phải là hoàn thiện app đọc sách. Mục tiêu là xác nhận nền web tĩnh, luồng Google Drive hiện hành, ranh giới dữ liệu, các giới hạn của quyền `drive.file`, nguyên tắc không thêm toolchain và các blocker cần giải quyết trước Gói 1.

## 2. Quyết định nền

Các quyết định sau có hiệu lực trong Gói 0:

- Google Drive là kho duy nhất được chốt cho triển khai hiện hành.
- OneDrive được hoãn vô thời hạn trong giai đoạn Google-first.
- Gói 0 không thêm bundler, package manager, dependency, service worker hoặc bước build.
- Source tĩnh trong repository là artifact triển khai.
- Kiểm tra tĩnh dùng `git diff --check`.
- Test hiện có chạy bằng `node --test tests/`.
- Serve local dùng `python3 -m http.server 4173 --directory .`.
- GitHub Pages phải hoạt động dưới subpath `/thu-vien-so/`.
- Không đổi prototype, OAuth runtime code, test hoặc license trong Gói 0.
- Không đổi giao diện/runtime hiện tại trong Gói 0.
- Root `index.html` hiện chuyển URL có đồng thời `code` và `state` sang `oauth/`; truy cập bình thường chuyển tới `prototype/`.
- Google Client ID công khai đã được cấu hình trong `oauth/config.js` ở triển khai hiện tại. Client ID không phải secret. Người tự triển khai thay bằng Client ID của họ.
- Không commit client secret, token, cookie, email riêng tư hoặc thông tin xác thực.

## 3. Phạm vi Gói 0

### 3.1. Google OAuth và Drive

Gói 0 ghi nhận và kiểm chứng các hành vi sau:

- Đăng nhập Google bằng Google Identity Services token flow.
- Dùng scope `https://www.googleapis.com/auth/drive.file`.
- Giữ access token trong bộ nhớ JavaScript, không lưu token lâu dài vào repository hoặc `localStorage`.
- Tạo hoặc nhận lại thư mục `Thư Viện Số` có marker `appProperties`.
- Giới hạn thao tác vào root và các đối tượng do ứng dụng quản lý.
- Liệt kê nội dung trong phạm vi mà quyền `drive.file` cho phép.
- Upload file kiểm tra.
- Tải lại file kiểm tra và đối chiếu nội dung.
- Xóa file kiểm tra sau khi hoàn tất.
- Đọc metadata EPUB thật bằng phần lõi hiện có.

Không coi `drive.file` là quyền quét toàn bộ Drive. File người dùng tự chép vào thư mục có thể không được ứng dụng nhìn thấy và không thuộc cam kết của MVP này.

### 3.2. Dữ liệu

Gói 0 chốt các nguyên tắc:

- Item nguồn là nguồn dữ liệu chính.
- Metadata của item phải có khả năng tồn tại độc lập với catalog.
- Catalog chỉ là index để tìm kiếm/liệt kê nhanh và phải có khả năng dựng lại.
- File do ứng dụng tạo hoặc upload qua ứng dụng mới nằm trong phạm vi nhận diện chắc chắn.
- Metadata có thể bắt đầu từ metadata trong file, tên file hoặc dữ liệu người dùng nhập/sửa.
- Metadata người dùng sửa không bị nguồn tự động ghi đè.
- Gói 0 không bật tra metadata online.
- Gói 0 không chốt đồng bộ xung đột hoàn chỉnh, progress đa thiết bị hoặc reader mới.

### 3.3. Giao diện và runtime

- Giữ nguyên giao diện Thư Phòng Ấm đã duyệt tạm thời.
- Không thay entry app thật trong Gói 0.
- Không thêm reader EPUB/CBZ mới trong Gói 0.
- Không biến trang kiểm chứng `oauth/` thành app thư viện hoàn chỉnh.
- Gói 1 sẽ quyết định entry app thật và phạm vi UI/runtime sau khi blocker được xử lý.

## 4. Ma trận phạm vi

| Hạng mục | Gói 0/MVP Google-first | Sau MVP | Hoãn |
|---|---|---|---|
| Đăng nhập Google | Kiểm chứng và chốt | Cải thiện UX, xử lý phiên đầy đủ | — |
| Đăng nhập OneDrive | Không triển khai | Chỉ xem xét lại nếu có quyết định mới | Hoãn vô thời hạn |
| Thư mục root `Thư Viện Số` | Tạo/nhận lại bằng marker Google | Khôi phục và chẩn đoán nâng cao | — |
| `drive.file` | Phạm vi quyền hiện hành | Đánh giá quyền khác nếu có nhu cầu | Quét toàn bộ Drive |
| File upload qua app | Nằm trong phạm vi | Upload lớn, resume, retry nâng cao | — |
| File tự chép vào Drive | Không cam kết nhận diện | Chỉ xem xét sau khi đánh giá Picker/quyền | Không thuộc MVP |
| EPUB | Metadata thật đã kiểm chứng; ưu tiên Gói 1 | Reader và workflow hoàn chỉnh | — |
| CBZ | Định hướng ưu tiên Gói 1 | Reader và workflow hoàn chỉnh | — |
| PDF | Không upload/mở/đọc ở Gói 1; thuộc Gói 3 | — | Hoàn thiện PDF ở Gói 3 |
| Metadata item | Nguồn chính | Migration/schema đầy đủ | — |
| Catalog | Index có thể dựng lại | Shard, cache và tối ưu tìm kiếm | — |
| Metadata online | Chưa bật | Chỉ làm khi có consent và chính sách dữ liệu | Gói 0 |
| Bìa | Không mở rộng runtime trong Gói 0 | Trích/chọn/lưu bìa theo workflow | — |
| Tiến độ đọc | Chưa triển khai đầy đủ | Đồng bộ và conflict handling | — |
| Xóa đồng bộ mọi thiết bị | Chưa cam kết | Thiết kế tombstone và reconciliation | Gói 0 |
| Google Picker | Chưa dùng | Đánh giá nếu cần nhập file tự chép | Gói 0 |
| OneDrive/Azure/tenant | Không triển khai | Chỉ khi có quyết định nền mới | Hoãn vô thời hạn |
| Toolchain/dependency | Không thêm | Chỉ thêm khi có blocker đã chứng minh | Gói 0 |
| Giao diện | Giữ nguyên | Entry app thật và UI theo quyết định Gói 1 | Không đổi trong Gói 0 |
| PDF hoàn thiện | Không | — | Gói 3 |

## 5. Mô hình dữ liệu

### 5.1. Root thư viện

Google Drive root được nhận diện bằng:

- Tên hiển thị `Thư Viện Số`.
- `appProperties` marker của ứng dụng.
- ID Drive được xác nhận lại trước các thao tác quan trọng.

Tên thư mục không đủ để nhận diện root. Nếu không xác định được root hợp lệ, ứng dụng không được tự tạo root trùng mà không báo trạng thái cho người dùng.

### 5.2. Item nguồn

Mỗi item nguồn có:

- ID ổn định do ứng dụng quản lý.
- File nguồn trong thư mục do ứng dụng quản lý.
- Tên file gốc.
- Định dạng.
- Metadata đọc từ file hoặc nhập/sửa.
- Thời điểm cập nhật.
- Thông tin trạng thái nếu thao tác chưa hoàn tất.

`metadata item` là nguồn chính. Việc thiếu hoặc hỏng catalog không được làm mất item nguồn.

### 5.3. Catalog

Catalog là index để:

- Liệt kê item nhanh.
- Tìm kiếm.
- Sắp xếp.
- Lưu tham chiếu tới item nguồn.

Catalog phải được coi là dữ liệu dẫn xuất. Khi catalog thiếu, hỏng hoặc lỗi thời, hệ thống phải có chiến lược dựng lại từ metadata item trong phạm vi cho phép.

### 5.4. Phân vùng theo tài khoản

Một tài khoản Google tương ứng với một thư viện/người dùng.

- Không dùng email làm khóa ổn định.
- Không trộn dữ liệu local giữa các tài khoản.
- Đăng xuất không xóa file cloud.
- Dữ liệu local, cache và tiến độ phải được phân vùng theo định danh tài khoản ổn định khi app thật được triển khai.
- Đổi tài khoản phải kiểm tra lại root và quyền trước khi thao tác.

## 6. Lỗi biên và hành vi yêu cầu

| Tình huống | Hành vi yêu cầu |
|---|---|
| Người dùng hủy popup đăng nhập | Giữ trạng thái chưa đăng nhập, không báo thành công giả |
| Client ID thiếu hoặc sai | Hiển thị lỗi cấu hình, không dùng thông tin đăng nhập giả |
| Token hết hạn | Báo cần đăng nhập lại hoặc xin token lại; không lặp vô hạn |
| Người dùng từ chối quyền | Dừng thao tác và nói rõ quyền Google Drive cần thiết |
| Mất mạng | Báo thao tác thất bại/chưa hoàn tất; không đánh dấu item thành công |
| Drive trả lỗi 401/403 | Phân biệt cần đăng nhập lại và không đủ quyền |
| File không hỗ trợ | Từ chối có lý do; không tạo metadata item dở dang |
| Upload thất bại | Không ghi nhận upload thành công; cho phép kiểm tra lại ở workflow sau |
| Tải file thất bại | Báo lỗi và không ghi bản tải hỏng như bản hoàn chỉnh |
| Xóa thất bại | Không xóa item khỏi catalog một cách vô điều kiện |
| Root bị đổi tên | Dùng marker để xác minh; không chỉ dựa vào tên |
| Root bị xóa hoặc mất quyền | Dừng, báo cần khôi phục/xác nhận; không tự tạo root trùng |
| Có nhiều root hợp lệ | Dừng và yêu cầu xử lý rõ ràng; không chọn ngẫu nhiên |
| File tự chép vào Drive | Không hứa sẽ nhìn thấy trong MVP `drive.file` |
| Sai tài khoản | Hiển thị trạng thái tài khoản hiện hành và không trộn thư viện |
| URL có callback ở subpath | Chuyển bằng đường dẫn tương đối, giữ query cần thiết |
| Truy cập root bình thường | Chuyển tới `prototype/` theo hành vi hiện tại |
| Thiếu catalog | Xem catalog là index có thể dựng lại, không coi là mất item nguồn |
| Metadata sửa tay | Không để nguồn tự động ghi đè |
| Secret/token xuất hiện trong source | Không chấp nhận nghiệm thu |

## 7. Nền triển khai và kiểm tra

Gói 0 không có bước build.

Lệnh kiểm tra:

```sh
git diff --check
node --test tests/
```

Serve local:

```sh
python3 -m http.server 4173 --directory .
```

URL local:

```text
http://127.0.0.1:4173/
```

URL production cần kiểm tra:

```text
https://chagaodau.github.io/thu-vien-so/
```

Khi kiểm tra subpath:

- Asset phải tải được.
- Callback phải dùng URL tương đối phù hợp.
- Không có redirect hoặc asset bắt buộc bắt đầu bằng `/`.
- Không đưa secret hoặc token vào source.
- Root bình thường phải giữ hành vi mở `prototype/`.
- Callback có `code` và `state` phải tới `oauth/`.

## 8. Tiêu chí nghiệm thu Gói 0

Gói 0 đạt khi:

1. Tài liệu nhất quán với quyết định Google-first.
2. OneDrive được ghi là hoãn vô thời hạn, không được trình bày như backend hiện hành.
3. Google Client ID hiện tại được mô tả là public Client ID đã cấu hình; tài liệu không nêu giá trị cụ thể.
4. Tài liệu hướng dẫn self-host yêu cầu thay bằng Client ID riêng.
5. Không có hướng dẫn commit secret, token, cookie hoặc thông tin định danh riêng tư.
6. Không thêm toolchain hoặc dependency.
7. `git diff --check` không báo lỗi.
8. `node --test tests/` chạy đạt trên clone sau khi ghi file.
9. Serve Python được mô tả đúng.
10. Subpath GitHub Pages được mô tả và kiểm tra.
11. Root callback hiện tại được mô tả đúng.
12. Không sửa prototype, OAuth runtime code, test hoặc license.
13. Metadata item được chốt là nguồn chính.
14. Catalog được chốt là index có thể dựng lại.
15. File tự chép không được hứa là sẽ quét thấy.
16. EPUB/CBZ được ưu tiên cho Gói 1.
17. PDF hoàn thiện được hoãn tới Gói 3.
18. Các lỗi biên chính có hành vi được mô tả.
19. Giao diện/runtime không bị mở rộng trong Gói 0.
20. Secret scan không phát hiện secret, token hoặc thông tin xác thực mới.

## 9. Blocker trước Gói 1

Các blocker sau phải được giải quyết hoặc chấp nhận rõ trước khi triển khai app thật ở Gói 1:

- Xác định entry app thật thay cho prototype mà không phá hành vi callback hiện hành.
- Chốt workflow upload item, trạng thái pending/success/failure và retry có giới hạn.
- Chốt schema metadata item và phiên bản migration.
- Chốt cách dựng lại catalog từ metadata item.
- Kiểm chứng hành vi root bị xóa, đổi tên, mất quyền và có nhiều marker.
- Kiểm chứng upload/tải file lớn, lỗi mạng, token hết hạn và đổi tài khoản.
- Chốt chiến lược local cache, bản tải và phân vùng theo tài khoản.
- Chốt phạm vi reader EPUB/CBZ và khả năng thực tế trên trình duyệt mục tiêu.
- Không có xử lý PDF ở Gói 1; PDF thuộc Gói 3.
- Đánh giá có cần dependency hay không bằng một blocker kỹ thuật cụ thể; không thêm dependency theo thói quen.
- Nếu thêm thư viện, phải kiểm tra license/attribution tương thích AGPL-3.0.
- Chốt chính sách nhập file tự chép nếu sản phẩm muốn hỗ trợ; không giả định `drive.file` đã giải quyết việc này.
- Chốt chính sách metadata online và consent nếu muốn đưa vào sau MVP.
- Không coi việc tạo Client ID, Azure/tenant hoặc OneDrive là blocker Gói 1 hiện hành; OneDrive đã hoãn vô thời hạn.

## 10. Ngoài phạm vi

Ngoài phạm vi Gói 0:

- OneDrive và Microsoft OAuth.
- Azure/tenant.
- Google Picker.
- Quét toàn bộ Drive.
- Tra Open Library/Google Books.
- Reader mới.
- EPUB/CBZ runtime hoàn chỉnh.
- PDF hoàn thiện.
- Đồng bộ conflict hoàn chỉnh.
- Nhạc, TV và nền tảng khác.
- Server trung tâm lưu sách.
- Bundler, package manager, dependency, service worker.
- Thay đổi giao diện đã duyệt.
