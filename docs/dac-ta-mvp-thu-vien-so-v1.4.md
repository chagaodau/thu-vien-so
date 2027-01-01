# Đặc tả MVP Thư Viện Số v1.4

Ngày chốt bản đầu: 29/12/2026
Cập nhật sau rà soát Claude Opus: 31/12/2026
Cập nhật theo góp ý và các quyết định của anh Khoa: 01/01/2027
Cập nhật bìa, Nhãn và nền giấy cũ theo góp ý: 02/01/2027
Cập nhật bỏ dán link bìa, Giới thiệu sách và toàn màn hình: 02/01/2027

## 1. Tầm nhìn

Thư Viện Số là công cụ miễn phí giúp người dùng tự quản lý và đọc sách/truyện tranh của chính họ. Thư Viện Số không giữ, không phân phối và không bán sách; file nằm trong kho OneDrive/Google Drive do người dùng chọn. Người dùng chịu hoàn toàn trách nhiệm về quyền sử dụng và bản quyền đối với file họ đưa vào thư viện. Người dùng chọn OneDrive hoặc Google Drive làm kho lưu trữ, nhưng mọi thao tác upload, sửa thông tin, gắn Nhãn, thay bìa, tìm kiếm, sắp xếp và đọc sách đều thực hiện trên giao diện Thư Viện Số. Người dùng không cần copy/paste hay sắp xếp file trực tiếp trên cloud.

File sách/truyện lưu bình thường, không mã hóa, để người dùng vẫn có thể vào cloud tải về, copy hoặc gửi cho người khác khi cần. Ứng dụng chỉ cung cấp nút chia sẻ file của chính người dùng qua bảng chia sẻ của thiết bị/trình duyệt; việc gửi cho ai và quyền chia sẻ thuộc trách nhiệm của người dùng.

App đọc trên Android TV box là ứng dụng riêng ở giai đoạn hai, dùng chung thư viện, thông tin sách và tiến độ đọc với web.

## 2. Người dùng và thiết bị MVP

- Giai đoạn đầu phục vụ một người dùng chính cho mỗi thư viện; hiện tại anh Khoa dùng trước. Sau khi ổn định, đóng gói mã nguồn lên GitHub để mọi người tự tải về, tự triển khai và quản lý thư viện của họ.
- Dùng trên máy tính, máy tính bảng và điện thoại qua trình duyệt.
- Web app cài được lên màn hình chính như PWA.
- Giao diện tiếng Việt, tông chính Thư Phòng Ấm: nền giấy cũ phải nhìn thấy rõ màu thời gian, hoa văn/họa tiết, thớ/xước, vệt ố và mép/góc nâu sẫm theo ảnh mẫu anh Khoa gửi ngày 02/01/2027; trung tâm sáng ấm hơn, vignette rõ nhưng vùng chứa chữ/form/reader vẫn đủ sạch để đọc. Cảm giác bước vào hiệu sách cũ/thư viện xưa; bìa sách lớn, chuyển động mượt, chữ dễ đọc. Giao diện người dùng không xưng “anh/em” vì không biết người dùng cụ thể là ai.
- Chưa làm tài khoản Thư Viện Số riêng trong MVP; đăng nhập bằng tài khoản Microsoft hoặc Google tương ứng với kho đã chọn.

## 3. Phạm vi MVP

### 3.1. Chọn kho và khởi tạo thư viện

Màn hình đầu tiên cho chọn:

- OneDrive — đăng nhập Microsoft.
- Google Drive — đăng nhập Google.

Sau đăng nhập, người dùng:

1. Chọn một thư mục có sẵn hoặc tạo thư mục thư viện mới.
2. Thư Viện Số chỉ làm việc trong thư mục gốc đã chọn và các thư mục con do app quản lý.
3. App không quét toàn bộ OneDrive/Google Drive.
4. App lưu mã định danh thư mục để đổi tên thư mục vẫn tìm đúng.
5. Có thể đổi thư mục kho trong Cài đặt; đổi kho không tự xóa dữ liệu cũ.
6. Ứng dụng chỉ thao tác trên thư mục gốc do người dùng chọn và các hậu duệ của thư mục đó theo logic của ứng dụng. Quyền OAuth thực tế do Google Drive hoặc OneDrive cấp có thể rộng hơn phạm vi này; ứng dụng không thực hiện thao tác ngoài root. Màn hình người dùng chỉ giải thích ngắn gọn, đời thường về thư mục sẽ dùng; không hiển thị panel kỹ thuật kiểu “Cần biết” làm người dùng rối.
7. Trước khi dựng bản thật phải kiểm thử OAuth thật trên tài khoản cá nhân và tên miền HTTPS: chọn thư mục có sẵn, upload/tải file lớn, đổi tên root, xóa/khôi phục root, đăng nhập lại trên trình duyệt khác. Google `drive.file` có thể không đủ để quản lý thư mục có sẵn; OneDrive/Graph có thể cấp quyền rộng hơn một thư mục. Không lưu client secret trong frontend; dùng Authorization Code + PKCE/thư viện OAuth chính thức.

### 3.2. Cấu trúc lưu trữ

Trong thư mục thư viện, app tự tổ chức dữ liệu theo cấu trúc ổn định, ví dụ:

```text
Thu Vien So/
  books/
    <book-id>/
      <ten-file-goc>.epub
      cover.jpg
      metadata.json
  comics/
    <series-id>/
      <volume-or-chapter-id>/
        <ten-file-goc>.cbz
        cover.jpg
        metadata.json
  library/
    catalog.json
    labels.json
  reading/
    progress.json
    bookmarks.json
    highlights.json
  settings/
    preferences.json
```

Nguyên tắc:

- File gốc giữ nguyên định dạng và tên dễ nhận biết.
- Mỗi cuốn/tập/chương có mã định danh riêng, không phụ thuộc tên file.
- `metadata.json` của từng item là nguồn dữ liệu chính. `catalog` chỉ là index có thể dựng lại từ các metadata này; hỏng, thiếu hoặc lỗi thời catalog không được làm mất dữ liệu thư viện. Khi thư viện lớn, chia index thành shard và lưu bản index cục bộ trong IndexedDB để tìm kiếm nhanh.
- Mọi bản ghi metadata, progress, bookmark và highlight phải có `schemaVersion`, `updatedAt`, `deviceId` và định danh item ổn định. Xung đột không được giải quyết chỉ bằng thời gian của đồng hồ thiết bị; các thay đổi không thể merge phải được lưu vào vùng conflict và thông báo cho người dùng.
- Thao tác ghi có trạng thái đang chờ, thành công hoặc thất bại; có retry có giới hạn và không đánh dấu item hoàn tất trước khi provider xác nhận. Nếu index cập nhật thất bại sau khi metadata đã ghi, ứng dụng phải có khả năng dựng lại index ở lần mở sau.
- Bìa gốc và bìa thu nhỏ lưu riêng để hiện thư viện nhanh. Bìa chỉ lấy từ ảnh người dùng upload từ thiết bị hoặc bìa trích từ tệp, được sao lưu thành file trong thư viện; metadata ghi nguồn bìa và thời điểm cập nhật. Không hỗ trợ dán link ảnh bìa.
- Nhãn có mã định danh ổn định (`labelId`), tên hiển thị và màu; metadata mỗi cuốn lưu `labelIds`, không lưu tên Nhãn tự do. Đổi tên/màu Nhãn không phải sửa từng cuốn. Xóa Nhãn chỉ gỡ liên kết khỏi các cuốn, không xóa Sách/Truyện Tranh. Dữ liệu cũ dùng `shelves.json`/`tags.json` phải có đường migration sang `labels.json`/`labelIds`, giữ ID ổn định và không làm mất liên kết.
- Tiến độ, dấu trang, highlight và ghi chú lưu trong thư mục `reading`.
- Không mã hóa file, bìa hay thông tin.
- Không phụ thuộc máy chủ riêng giữ sách; cloud của người dùng là kho chính.

### 3.3. Upload và quản thư

- Kéo thả hoặc bấm Upload để chọn nhiều file cùng lúc. Không bắt người dùng chọn trước loại file/định dạng; hộp chọn file chỉ lọc và hiển thị các định dạng ứng dụng hỗ trợ.
- Định dạng mục tiêu:
  - Sách: hướng tới các định dạng đọc sách phổ biến như KOReader, gồm EPUB, PDF, TXT, FB2, MOBI/AZW3, HTML, RTF, DOC, CHM, DjVu, XPS và PDB khi thư viện trình duyệt kiểm chứng được chất lượng. Thứ tự triển khai theo mức phổ biến và độ ổn định trên web; định dạng chưa đọc trực tiếp được phải báo rõ, không giả vờ hỗ trợ.
  - Truyện tranh: CBZ, PDF và EPUB. CBR và tự động đóng gói thư mục ảnh để sau MVP, trừ khi kiểm thử riêng chứng minh thư viện giải nén, hiệu năng và bộ nhớ ổn định.
- Tự đọc thông tin sẵn có trong file: tên, tác giả, bìa, ngôn ngữ, số trang/chương, bộ truyện nếu có.
- Sau khi upload xong mới mở màn hình điền/rà soát thông tin. Tại đây người dùng chọn rõ mục này là **Sách** hay **Truyện Tranh**, rồi sửa tên, tác giả, dịch giả, nhà xuất bản, năm, ngôn ngữ, thể loại, Nhãn, bộ truyện, tập/chương, đánh giá. Không có mục Kệ trong thông tin sách. Riêng **Sách** có trường **Giới thiệu sách** dạng textarea đoạn ngắn, không bắt buộc, tối đa 2.000 ký tự, giữ xuống dòng; **Truyện Tranh** không có trường này. Đổi Sách → Truyện Tranh trong cùng phiên sửa thì ẩn trường và không lưu giới thiệu cho Truyện Tranh, nhưng giữ bản nháp trong phiên để đổi ngược lại không mất nội dung; nếu đã nhập, cảnh báo trước khi lưu rằng giới thiệu sẽ không được lưu. Metadata dùng `introduction: string | null`, chỉ đọc/ghi khi loại là Sách.
- Thêm sách và Sửa thông tin đều có khu vực bìa rõ ràng: xem trước tỷ lệ 2:3; chỉ upload ảnh từ thiết bị, thay bìa, xóa bìa có xác nhận hoặc dùng bìa trích từ file nếu có; cắt/căn về tỷ lệ 2:3 trước khi lưu. Không có ô dán link ảnh bìa. Ứng dụng kiểm tra JPG/PNG/WebP, kích thước và dung lượng, tạo bản thu nhỏ và sao lưu bản bìa vào thư viện. Thay bìa lỗi không làm mất bìa cũ.
- Nhãn trong form là dropdown/multi-select xổ xuống để chọn nhiều Nhãn cho một cuốn, có tìm kiếm trong danh sách và hiển thị Nhãn đã chọn; không nhập tay tự do. Có thể tạo nhanh Nhãn mới trong luồng chọn nếu thiết kế UX cho phép, nhưng Nhãn tạo ra vẫn đi vào trình quản lý Nhãn chung.
- Có trình quản lý Nhãn để tạo, sửa tên, đổi màu, xóa Nhãn và xem số Sách/Truyện Tranh đang gắn với từng Nhãn. Xóa Nhãn phải xác nhận và nói rõ chỉ gỡ Nhãn khỏi các cuốn, không xóa sách.
- Phát hiện file trùng theo dung lượng và dấu vân tay nội dung; cảnh báo trước khi tạo bản sao.
- Upload lớn có thanh tiến trình, tạm dừng/tiếp tục khi trình duyệt và cloud hỗ trợ.
- Sửa thông tin/Nhãn/bìa không upload lại file sách.
- Xóa trong Thư Viện Số là xóa chủ động, không có thùng rác riêng trong app; vẫn có hộp xác nhận rõ tên sách trước khi xóa.

### 3.4. Thư viện, Nhãn, tìm kiếm và sắp xếp

- Trang chủ gồm: Đọc tiếp, Mới thêm, Sách, Truyện Tranh và lối vào Nhãn/trình quản lý Nhãn theo thiết kế điều hướng. Không dùng “Kệ của tôi” và không dùng nhãn “Sách chữ”.
- Xem dạng lưới bìa lớn và dạng danh sách chi tiết.
- Tìm theo tên, tác giả, dịch giả, Nhãn, thể loại, bộ truyện.
- Lọc theo loại nội dung, định dạng, tác giả, thể loại, một hoặc nhiều Nhãn, trạng thái đọc, đánh giá; hiển thị bộ lọc Nhãn đang áp dụng và cho xóa bộ lọc.
- Sắp xếp theo mới thêm, tên, tác giả, bộ truyện/tập, tiến độ, đánh giá.
- Trang chi tiết: bìa lớn, thông tin đầy đủ, Nhãn, tiến độ, nút Đọc tiếp, nút **Chia sẻ**, tải file gốc, sửa thông tin. Với Sách, khối **Giới thiệu sách** hiện sau metadata cơ bản nếu có nội dung, giữ xuống dòng; trống thì không hiện tiêu đề/khối rỗng. Truyện Tranh không hiện Giới thiệu sách. Nút Chia sẻ gửi file gốc qua bảng chia sẻ của thiết bị/trình duyệt để người dùng chọn Zalo hoặc ứng dụng khác nếu nền tảng hỗ trợ chia sẻ file; nếu không hỗ trợ, ứng dụng tải file xuống để người dùng tự gửi.
- Bộ truyện gom theo tập/chương, hiện thứ tự và trạng thái từng tập/chương.

### 3.5. Trình đọc sách

Mục tiêu: mạnh như KOReader ở các tính năng cốt lõi nhưng giao diện đẹp và dễ dùng hơn.

EPUB/TXT:

- Reflow thật: đổi font, cỡ chữ, giãn dòng, giãn đoạn, lề, căn đều/căn trái, một cột/hai cột.
- Nền giấy sáng, sepia, tối; độ sáng riêng cho vùng đọc.
- Mục lục, nhảy chương, tìm trong sách.
- Dấu trang, highlight, ghi chú.
- Tra từ điển khi chọn từ, ưu tiên Anh–Việt và Việt–Việt nếu có nguồn dữ liệu phù hợp.
- Đọc thành tiếng bằng giọng của thiết bị/trình duyệt.
- Nhớ vị trí theo chương và đoạn, không chỉ số trang hiển thị.
- Lật trang bằng chạm, vuốt, phím mũi tên, phím cách.
- Có nút **Toàn màn hình** trong toolbar; thoát bằng nút hoặc Esc, toolbar tự ẩn sau khoảng 3 giây và hiện lại khi chạm/di chuột. Nếu Fullscreen API không hỗ trợ/bị từ chối, chuyển sang chế độ Tập trung phủ viewport trong ứng dụng và báo ngắn gọn.

PDF có chữ thật:

- Đọc trang gốc, phóng to/thu nhỏ, vừa chiều rộng, vừa trang.
- Auto-crop cắt lề trắng tự động; chỉnh mức cắt thủ công.
- Đọc theo cột/vùng chữ; tăng tương phản; đảo màu chế độ đêm.
- MVP cam kết đọc PDF ở chế độ trang gốc, zoom, tìm chữ khi PDF có text layer, crop cơ bản và chế độ hiển thị ban đêm. PDF Reflow chỉ là chế độ thử nghiệm trên các file tương thích, luôn có nút quay lại trang gốc và không phải điều kiện đạt MVP.
- Mục lục PDF, tìm chữ, dấu trang, highlight nếu lớp chữ cho phép.

PDF scan:

- Auto-crop, khử nghiêng cơ bản, tăng nét, làm trắng nền, đảo màu.
- Phóng vùng đọc và đọc từng nửa trang/cột.
- OCR và Reflow scan không cam kết trong MVP; chỉ đưa vào khi kiểm chứng được chất lượng tiếng Việt trên file thật.

### 3.6. Trình đọc truyện tranh

- Tổ chức theo bộ truyện → tập/chương.
- Đọc một trang, hai trang cạnh nhau, cuộn dọc cho webtoon.
- Hướng đọc trái sang phải hoặc phải sang trái.
- Auto-crop viền trắng/đen; chỉnh mức cắt.
- Phóng to, kéo vùng phóng, phóng theo khung hình khi nhận diện được.
- Tăng nét/tương phản, nền đen/trắng.
- Tải trước trang kế tiếp có giới hạn bộ nhớ.
- Nhớ trang/chương, tự chuyển chương, đánh dấu đã đọc.
- Lọc riêng Truyện Tranh trong thư viện.
- Có nút **Toàn màn hình** cùng hành vi toolbar/fallback như trình đọc Sách; PDF cũng có nút này.

### 3.7. Tiến độ và đồng bộ

- Đồng bộ tiến độ, dấu trang, highlight, ghi chú, Nhãn và tùy chọn đọc qua kho cloud đã chọn.
- Đọc dở trên điện thoại, mở máy tính/máy tính bảng đọc tiếp đúng vị trí gần nhất.
- Khi người dùng mở/đọc tiếp một cuốn trên thiết bị mới, ứng dụng tự tải file về bộ nhớ thiết bị đó trong nền để đọc, không hiện pop-up hỏi tải. Ví dụ đang đọc trên máy tính rồi chuyển sang điện thoại: điện thoại tự tải file và mở đúng tiến độ. File đã tải được lưu trong bộ nhớ trình duyệt/thiết bị có giới hạn; ứng dụng hiển thị dung lượng đang dùng. Tiến độ tạo khi offline được xếp hàng để đồng bộ sau.
- Khi đọc xong, ứng dụng gợi ý nút **Xóa file trên thiết bị**. Nếu người dùng bấm, lệnh xóa bản đã tải của cuốn đó được đồng bộ tới mọi thiết bị của cùng người dùng; thiết bị đang tắt/chưa mở sẽ thực hiện ngay khi mở ứng dụng lần sau. Lệnh này chỉ xóa bản tải trên thiết bị, không xóa file gốc trên OneDrive/Google Drive.
- Trong Cài đặt có nút **Dọn dẹp bộ nhớ**. Sau khi người dùng xác nhận, lệnh xóa toàn bộ file sách/truyện đã tải trên thiết bị được đồng bộ tới mọi thiết bị; thiết bị chưa mở sẽ thực hiện khi mở ứng dụng lần sau. File gốc trên cloud vẫn nguyên.
- Tiến độ dùng locator ổn định theo định dạng: EPUB dùng CFI/href/progression/text quote; PDF dùng pageIndex + tọa độ chuẩn hóa/text quote nếu có; truyện tranh dùng itemId/pageIndex + vị trí cuộn. Không tự động lùi tiến độ khi thiết bị cũ mở lại; bookmark/highlight hợp nhất theo ID ổn định, metadata xung đột không merge được thì giữ bản conflict để người dùng xử lý.
- Không tự ghi đè file gốc khi chỉ sửa thông tin.

### 3.8. Bảo vệ xóa nhầm trên cloud

- Thư Viện Số kiểm tra thư mục kho mỗi lần mở. Mỗi lần quét phải phân biệt thành công đầy đủ, chưa hoàn tất, lỗi quyền, lỗi mạng và root không tồn tại. Một lần giảm số lượng item chưa đủ để kết luận mất dữ liệu hoặc dừng đồng bộ.
- Chỉ cảnh báo mất kho khi root ID không truy cập được hoặc bị xóa; cảnh báo giảm bất thường chỉ sau các lần quét thành công đầy đủ và ngưỡng xác nhận. Khi root biến mất, tuyệt đối không tạo kho mới cùng tên và không ghi file; hiển thị lần quét cuối và hướng dẫn khôi phục.
- Cảnh báo hướng dẫn khôi phục từ Recycle Bin của OneDrive hoặc Trash của Google Drive trong thời hạn 30 ngày.
- Không làm thùng rác riêng trong app.
- Không sao lưu chéo OneDrive ↔ Google Drive trong MVP.
- Không đặt tên thư mục/README cảnh báo theo quyết định ngày 29/12/2026.

Giới hạn phải nói rõ cho người dùng: nếu xóa thư mục trên cloud rồi xóa vĩnh viễn khỏi thùng rác, hoặc quá 30 ngày mới phát hiện, Thư Viện Số không tự khôi phục được.

## 4. Ngoài phạm vi MVP

- App Android TV box; để giai đoạn hai.
- OPDS/KOReader và đồng bộ tiến độ với app đọc ngoài.
- Nhiều người dùng, phân quyền gia đình, chia sẻ thư viện.
- Chuyển kho tự động OneDrive ↔ Google Drive.
- Tích hợp/nhập hàng loạt từ Calibre; khi dùng Thư Viện Số thì không cần Calibre nữa.
- OCR/Reflow PDF scan chất lượng cao; CBR; từ điển tích hợp; TTS đồng bộ; Auto-crop thông minh/nhận diện khung hình truyện.
- Sách nói, podcast, nhạc nền trong web MVP.
- Sao lưu chéo hoặc sao lưu ổ cứng tự động.

## 5. Giai đoạn hai: app TV box

- App Android riêng cho Xiaomi MDZ-32-A4 và Android TV/Google TV tương tự.
- Đăng nhập cùng kho OneDrive/Google Drive, chọn cùng thư mục thư viện.
- Giao diện kệ sách tối ưu remote; chọn cuốn nào mới tải cuốn đó về box.
- Đọc Sách và Truyện Tranh bằng remote; Auto-crop, một/hai trang, hướng đọc, phóng vùng.
- Nhạc không lời/âm thanh nền nhẹ, chỉnh âm lượng độc lập.
- Đồng bộ tiến độ với web.
- Quản lý bộ nhớ đệm theo RAM/bộ nhớ trống thật của box; bản thử đầu tiên phải báo Android, RAM và bộ nhớ trống trên máy.

## 6. Tiêu chí nghiệm thu MVP

MVP đạt khi người dùng làm trọn được các việc sau trên cả OneDrive và Google Drive:

1. Đăng nhập, chọn/tạo một thư mục kho; app không quét ngoài thư mục đó.
2. Bấm Upload, hộp chọn file chỉ hiện định dạng hỗ trợ; upload xong mới điền thông tin và chọn Sách/Truyện Tranh; upload bìa từ thiết bị, xem trước/cắt 2:3, không có dán link ảnh; chọn nhiều Nhãn bằng dropdown; Sách có Giới thiệu sách optional, Truyện Tranh không có; đóng/mở lại vẫn còn.
3. Tìm, lọc theo một/nhiều Nhãn, sắp xếp và mở trang chi tiết sách; tạo/sửa tên/đổi màu/xóa Nhãn trong trình quản lý Nhãn, xóa Nhãn không xóa sách.
4. Đọc EPUB với Reflow, đổi font/cỡ chữ/nền, mục lục, dấu trang, highlight.
5. Đọc PDF với Auto-crop, phóng vùng/cột, chế độ đêm và quay lại trang gốc.
6. Đọc truyện tranh một trang/hai trang, hai hướng đọc, cuộn dọc, nhớ trang/chương.
7. Đọc dở trên một thiết bị và đọc tiếp trên thiết bị khác cùng kho.
8. Tải file gốc và bấm Chia sẻ từ trang chi tiết để gửi file qua Zalo/ứng dụng khác khi nền tảng hỗ trợ; file trên cloud vẫn là file thường, không mã hóa.
9. Xóa thử thư mục kho trên cloud trong môi trường kiểm thử; app cảnh báo mất thư mục và hướng dẫn khôi phục từ thùng rác cloud.
10. Giao diện dùng tốt trên điện thoại, máy tính bảng và máy tính; cài PWA lên màn hình chính được.
11. Tắt tab/mất mạng giữa upload hoặc ghi metadata không tạo item hoàn tất giả và không làm mất metadata cũ; catalog bị xóa vẫn dựng lại được từ metadata.
12. Root bị xóa thì app không tạo kho mới/không ghi thêm; lỗi mạng/API tạm thời được phân biệt với root bị xóa; root khôi phục từ thùng rác thì nối lại bằng ID nếu provider giữ ID, nếu ID đổi thì có luồng chọn lại/đối chiếu.
13. Kiểm thử bằng bộ file mẫu cố định: EPUB tiếng Việt có dấu/font nhúng/mục lục, PDF có text layer, PDF scan, CBZ trang ngang/dọc/rất lớn/tên Unicode; đo thời gian mở kệ/mở sách và bộ nhớ trên thiết bị thử.

14. Đọc trên máy tính rồi chuyển sang điện thoại: điện thoại tự tải file trong nền, không pop-up hỏi, mở đúng tiến độ.
15. Đọc xong bấm Xóa file trên thiết bị hoặc dùng Dọn dẹp bộ nhớ trong Cài đặt: bản đã tải bị xóa trên thiết bị hiện tại và mọi thiết bị khác khi chúng mở ứng dụng; file gốc trên cloud vẫn còn.
16. Giao diện dùng nhãn Sách/Truyện Tranh, không xưng anh/em, không hiện panel kỹ thuật “Cần biết” trong luồng người dùng.

17. Thêm/Sửa thông tin: chỉ upload ảnh bìa từ thiết bị hoặc dùng bìa từ tệp, xem trước/cắt 2:3; không còn UI/logic dán link ảnh bìa; thay bìa lỗi giữ bìa cũ, xóa bìa có xác nhận.
18. Không còn mục Kệ/tag hiển thị; Nhãn chọn nhiều bằng dropdown, quản lý Nhãn tạo/sửa tên/đổi màu/xóa và xem số cuốn đang gắn; xóa Nhãn không xóa sách; lọc theo Nhãn hoạt động trên desktop/mobile.
19. Nền giấy cũ nhìn thấy rõ hoa văn/họa tiết, thớ/xước, vệt ố, mép/góc nâu sẫm và vignette theo ảnh mẫu, trong khi chữ/form/reader vẫn đọc rõ và mobile không tràn ngang.

20. Giới thiệu sách: chỉ hiện ở form/chi tiết Sách, textarea optional tối đa 2.000 ký tự, giữ xuống dòng; Truyện Tranh không hiện/không lưu; đổi loại trong cùng phiên không mất bản nháp nhưng lưu Truyện Tranh không lưu giới thiệu.
21. Toàn màn hình: EPUB/PDF/Truyện Tranh đều có nút Toàn màn hình, vào/thoát bằng nút/Esc, toolbar tự ẩn/hiện, trạng thái đồng bộ khi thoát bằng hệ thống; không hỗ trợ Fullscreen API thì dùng chế độ Tập trung, không kẹt trạng thái và không mất vị trí đọc.

## 7. Các quyết định đã chốt ngày 01/01/2027

- **Định dạng:** Sách hướng tới các định dạng phổ biến như KOReader; Truyện Tranh hỗ trợ CBZ, PDF và EPUB.
- **Ưu tiên trình đọc:** cân bằng Sách và Truyện Tranh.
- **Kho kiểm thử:** cả OneDrive và Google Drive đều đủ dung lượng để test.
- **Người dùng:** hiện tại một mình anh Khoa dùng; sau này đóng gói đưa lên GitHub để mọi người tự tải về quản lý sách của họ.
- **Hosting giai đoạn đầu:** ưu tiên miễn phí. Chọn **GitHub Pages** cho bản web tĩnh/PWA vì cùng hệ GitHub với mã nguồn chia sẻ, có HTTPS, không cần máy chủ riêng và không giữ sách. Ứng dụng dùng OAuth Authorization Code + PKCE, không đặt client secret trong frontend. Khi chia sẻ cho người khác tự triển khai, tài liệu hướng dẫn phải nói rõ cách tạo Google/Microsoft client ID và đăng ký redirect URI của bản triển khai đó; không dùng chung bí mật. Nếu sau này cần tên miền riêng hoặc giới hạn của GitHub Pages gây vướng OAuth, mới cân nhắc Cloudflare Pages/tên miền riêng.
- **Calibre:** không cần tích hợp; dùng Thư Viện Số thì không cần Calibre nữa.
- **Thương mại/bản quyền:** ứng dụng mãi mãi miễn phí, không mua bán sách, không giữ hay phân phối sách. Người dùng tự chịu trách nhiệm về bản quyền file của họ.
- **Giao diện:** tông Thư Phòng Ấm với nền giấy cũ nhìn thấy rõ màu thời gian, hoa văn/họa tiết, thớ/xước, vệt ố, mép/góc nâu sẫm và vignette theo ảnh mẫu ngày 02/01/2027; phân biệt **Sách** và **Truyện Tranh**, không dùng “Sách chữ”; giao diện không xưng anh/em và không hiện panel kỹ thuật thừa cho người dùng.
- **Bìa và Nhãn (02/01/2027):** Thêm/Sửa thông tin có upload ảnh bìa; bỏ mục Kệ, đổi tag thành Nhãn, có trình quản lý Nhãn và dropdown chọn nhiều Nhãn thay nhập tay.
- **Điều chỉnh v1.4 (02/01/2027):** giao diện hiện tại tạm ổn, giữ nguyên để điều chỉnh tiếp sau; bỏ dán link ảnh bìa; thêm Giới thiệu sách optional chỉ cho Sách; reader Sách/PDF/Truyện Tranh có Toàn màn hình với fallback Tập trung khi trình duyệt không hỗ trợ. Repository GitHub công khai `chagaodau/thu-vien-so`, giấy phép AGPL-3.0.

## 8. Thứ tự dựng sau rà soát

1. **Nguyên mẫu kiểm chứng rủi ro:** OAuth thật OneDrive/Google Drive, chọn thư mục có sẵn, upload EPUB/PDF/CBZ, metadata tối thiểu, kệ sách, đọc EPUB Reflow cơ bản/PDF trang gốc/CBZ, progress hai trình duyệt, cảnh báo mất root. Chưa polish sâu nếu OAuth/chọn thư mục chưa qua.
2. **Bản chạy thật đầu tiên:** quản thư ổn định, index cục bộ/tìm kiếm, Nhãn/series, EPUB Reflow + bookmark/highlight cơ bản, PDF trang gốc + crop cơ bản, truyện tranh một/hai trang + cuộn dọc + LTR/RTL, progress đa thiết bị có quy tắc xung đột, tự tải file khi mở/đọc tiếp trên thiết bị mới, xóa bản tải đồng bộ mọi thiết bị và Dọn dẹp bộ nhớ, cảnh báo mất root theo trạng thái scan.
3. **Để sau:** PDF Reflow cam kết chất lượng, OCR/scan nâng cao, CBR, từ điển, TTS đồng bộ, Auto-crop thông minh/nhận diện panel, app TV box, OPDS, nhiều người dùng.

Mô hình dữ liệu dùng chung giữa web và TV box gồm item, metadata, file định dạng gốc, cover và progress theo locator; giao diện và cấu trúc thư mục vật lý không được là hợp đồng bắt buộc đối với client TV.
