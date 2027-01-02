# Gói 1 Pilot

## Mục tiêu

Kiểm chứng ứng dụng thật dùng core hiện tại để:

1. đăng nhập Google;
2. nhận lại đúng root thư viện;
3. upload EPUB/CBZ;
4. reload metadata từ Drive;
5. đọc EPUB/CBZ;
6. lưu progress;
7. logout và không lộ thư viện cũ.

## Chuẩn bị

Chạy server tĩnh từ thư mục repository:

```sh
python3 -m http.server 4173 --directory .
```

Mở:

```text
http://127.0.0.1:4173/
```

Kiểm tra `oauth/config.js` đã có cấu hình client phù hợp với origin local. Không ghi client secret hoặc access token vào repository.

## Test đăng nhập

1. Mở `/`.
2. Xác nhận trang chuyển sang `/app/`.
3. Bấm `Đăng nhập Google`.
4. Chọn tài khoản Google.
5. Nếu Google hỏi consent, xác nhận quyền Drive giới hạn.
6. Xác nhận tên tài khoản hiển thị vừa đủ.
7. Xác nhận thư viện được tải.
8. Trong Google Drive, kiểm tra có đúng một thư mục `Thư Viện Số`.
9. Kiểm tra có marker `.thu-vien-so.library-marker.json`.

Test hủy:

1. Đăng xuất.
2. Bấm đăng nhập.
3. Đóng hoặc hủy cửa sổ Google.
4. Xác nhận thông báo lỗi/hủy xuất hiện.
5. Xác nhận không có thư viện cũ trên màn hình.

## Test root boundary

1. Tạo thủ công một folder tên `Thư Viện Số` không có marker.
2. Đăng nhập tài khoản tương ứng.
3. Xác nhận app báo folder cùng tên thiếu dấu nhận diện.
4. Không xác nhận app tạo thêm root thứ hai.

Test nhiều root marker:

1. Tạo tình huống có hai root mang app marker.
2. Đăng nhập.
3. Xác nhận app báo có nhiều thư mục hợp lệ.
4. Xác nhận app không tự chọn một root.

## Test upload EPUB hợp lệ

Chuẩn bị một EPUB hợp lệ, nhỏ hơn 100 MiB.

1. Bấm `+ Thêm`.
2. Chọn EPUB.
3. Xác nhận app đọc được title/author nếu EPUB có metadata.
4. Sửa title hoặc author.
5. Chọn loại `Sách`.
6. Nhập volume và introduction nếu cần.
7. Bấm `Lưu vào thư viện`.
8. Xác nhận trạng thái upload.
9. Xác nhận item chỉ xuất hiện sau khi state là ready.
10. Trong Drive, xác nhận có:
    - `item-<itemId>.json`;
    - binary EPUB;
    - `catalog.json`.
11. Reload tab.
12. Đăng nhập lại.
13. Xác nhận item vẫn còn.

## Test upload CBZ hợp lệ

1. Chọn CBZ có ít nhất một ảnh JPG, PNG, WEBP hoặc GIF.
2. Xác nhận loại được chọn là `Truyện Tranh`.
3. Sửa metadata.
4. Upload.
5. Xác nhận item xuất hiện sau khi hoàn tất.
6. Reload và đăng nhập lại.
7. Xác nhận item vẫn còn.

## Test file bị từ chối

Thử lần lượt:

- PDF;
- file ZIP không có `.epub` hoặc `.cbz`;
- EPUB thiếu `META-INF/container.xml`;
- EPUB có đường dẫn vượt root;
- CBZ không có ảnh;
- file rỗng;
- file lớn hơn 100 MiB;
- ZIP bị cắt hoặc central directory hỏng.

Mỗi trường hợp phải:

- bị từ chối trước upload binary;
- có thông báo tiếng Việt;
- không xuất hiện item ready.

## Test catalog không nhân bản

1. Upload một item.
2. Reload và đăng nhập lại nhiều lần.
3. Kiểm tra root chỉ có một `catalog.json`.
4. Sửa metadata item bằng một lần upload khác hoặc test fixture.
5. Reload.
6. Xác nhận `catalog.json` được cập nhật nội dung thay vì tạo bản sao.

Nếu có nhiều catalog cùng tên, app phải báo lỗi và không tự chọn.

## Test reader EPUB

1. Mở một EPUB có ít nhất hai spine item.
2. Xác nhận chapter đầu tiên hiển thị.
3. Dùng nút/chọn mục để chuyển chapter.
4. Dùng phím mũi tên trái/phải.
5. Đổi cỡ chữ.
6. Bấm toàn màn hình.
7. Kiểm tra fallback focus mode nếu browser không hỗ trợ fullscreen.
8. Kiểm tra script trong EPUB không chạy.
9. Kiểm tra event handler trong HTML không chạy.
10. Kiểm tra ảnh nội bộ hiển thị nếu resource hợp lệ.
11. Kiểm tra link chapter nội bộ chỉ chuyển chapter trong app.
12. Kiểm tra link nguy hiểm không rời app.
13. Đóng reader và mở lại.
14. Xác nhận mở gần chapter đã đọc.

## Test reader CBZ

1. Mở CBZ có các file `001.jpg`, `002.jpg`, `010.jpg`.
2. Xác nhận thứ tự là 001, 002, 010.
3. Dùng `Trước` và `Sau`.
4. Dùng phím trái/phải.
5. Đổi LTR/RTL.
6. Đổi zoom.
7. Kiểm tra ảnh không tràn ngang trên mobile.
8. Đóng và mở lại.
9. Xác nhận trang trước đó được khôi phục.

## Test progress

1. Đọc tới chapter/trang khác chapter/trang đầu.
2. Chờ ghi progress.
3. Kiểm tra có `progress-<itemId>.json`.
4. Reload tab.
5. Đăng nhập lại cùng tài khoản.
6. Mở item.
7. Xác nhận reader gần vị trí cũ.
8. Đăng nhập tài khoản khác.
9. Xác nhận không thấy progress hoặc thư viện của tài khoản trước.

## Test logout

1. Đang ở thư viện, bấm `Đăng xuất`.
2. Xác nhận token trong memory bị bỏ.
3. Xác nhận tên tài khoản biến mất.
4. Xác nhận toàn bộ item/progress đang hiển thị biến mất.
5. Xác nhận app trở về màn đăng nhập.
6. Đóng/mở lại tab.
7. Xác nhận không có thư viện hiển thị trước khi đăng nhập.

## Test lỗi

Có thể mô phỏng bằng DevTools hoặc tắt mạng:

- 401 khi tải;
- 403 khi truy cập root;
- mất mạng trong upload;
- mất mạng trong download;
- JSON hỏng;
- file Drive bị xóa;
- root bị đổi tên/xóa.

Mỗi lỗi phải:

- hiển thị thông báo tiếng Việt;
- không hiển thị item chưa xác thực là ready;
- không hiển thị token hoặc stack trace;
- có retry hoặc đăng nhập lại phù hợp.

## Hành vi mới trong pilot

- Metadata item và progress được tải song song sau khi danh sách children đã có; reload không ghi lại `catalog.json` chỉ để hiển thị thư viện.
- Binary sách được cache tối đa trong bộ nhớ tab cho các lần mở gần nhất. Cache bị xóa khi đăng xuất; không cache token và không dùng chung giữa tài khoản.
- EPUB lấy nhãn từ mục lục `nav` nếu có, sau đó thử tiêu đề `h1`–`h3` trong tài liệu, rồi dùng fallback như `Phần mở đầu`/`Chương N`. Tên file kỹ thuật không được dùng khi có nhãn tốt hơn.
- EPUB có ô `Trang ước lượng (1–100)`, phần trăm và vị trí chương+đoạn. Đây là vị trí ước lượng cho văn bản reflow, không phải số trang in cố định; progress cũ theo `spineIndex`/`href` vẫn được dùng.
- CBZ giữ số trang thật và có thể nhập trực tiếp số trang.
- Ảnh bìa JPG/PNG/WEBP/GIF tối đa 5 MiB có thể chọn từ thiết bị, xem trước, thay hoặc xóa trong lúc thêm/sửa. Bìa được lưu thành file Drive quản lý riêng và tham chiếu trong item metadata; xóa bìa không xóa file sách. Nếu có bìa nhúng, ứng dụng giữ bìa đó cho tới khi chọn thay thế.
- `Chỉnh mục` chỉ đổi nhãn và ẩn/hiện spine item trong lớp metadata điều hướng. Không sửa, gộp hoặc tách nội dung trong EPUB gốc.

## Giới hạn đã biết

- Reload cần đăng nhập lại vì GIS token chỉ giữ trong memory.
- CSS nội bộ EPUB bị loại.
- Một số EPUB dùng layout phức tạp có thể hiển thị không hoàn toàn như trình đọc chuyên dụng.
- Việc gộp/tách chương theo nội dung chưa triển khai trong pilot; làm ở lớp metadata mà không sửa EPUB chỉ có thể đổi điểm điều hướng, không tạo nội dung mới.
- Không mở PDF.
- Không quét file người dùng tự chép vào Drive ngoài phạm vi `drive.file`.
- Binary orphan sau một lỗi mạng bất thường có thể cần dọn thủ công; app không tự xóa để tránh xóa nhầm dữ liệu.
- Catalog là index, không phải nguồn sự thật; item metadata mới là nguồn chính.
- Chưa đo được thời gian end-to-end với tài khoản Google/Drive thật trong môi trường này. GitHub Pages không xử lý file; thời gian còn phụ thuộc mạng, kích thước ZIP, giải nén trên trình duyệt và giới hạn Drive API.
