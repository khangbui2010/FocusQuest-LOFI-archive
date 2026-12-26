# FocusQuest LOFI Archive

Kho lưu trữ nhạc Lo-Fi dùng chung cho tiện ích **Focus Quest**, phục vụ tĩnh qua GitHub Pages (`docs/tracks.json`, `docs/tracks/`, `docs/LICENSES.md`).

---

## Thêm nhạc mới

### Yêu cầu môi trường
- **Node.js ≥ 22** và **npm** (cài phụ thuộc bằng `npm install`).
- **Git** (≥ 2.34 nếu dùng chế độ clone một phần `sparse-checkout`).

### Clone repo (hỗ trợ đầy đủ hoặc clone một phần)

- **Clone đầy đủ (nhẹ, không kèm lịch sử cũ):**
  ```bash
  git clone --depth 1 https://github.com/khangbui2010/FocusQuest-LOFI-archive.git
  cd FocusQuest-LOFI-archive
  npm install
  ```

- **Clone một phần (blobless + sparse-checkout, không tải sẵn các `.mp3` cũ về máy):**
  ```bash
  git clone --filter=blob:none --sparse https://github.com/khangbui2010/FocusQuest-LOFI-archive.git
  cd FocusQuest-LOFI-archive
  git sparse-checkout set --no-cone '/*' '!/docs/tracks/*.mp3'
  npm install
  ```
  > Ở chế độ này, thư mục `docs/tracks/` không chứa các `.mp3` cũ trên đĩa. Công cụ cục bộ vẫn liệt kê đầy đủ thư viện từ `docs/meta/*.json` & `docs/tracks.json`, nghe thử bài cũ trực tiếp qua URL GitHub Pages, kiểm tra trùng nội dung theo tiền tố hash 8 ký tự, và dùng `git add --sparse` / `git rm --sparse` khi Commit.

### Chạy công cụ cục bộ

```bash
npm run upload
```

Sau đó mở trình duyệt tại `http://127.0.0.1:4173` (công cụ chỉ lắng nghe `127.0.0.1`, có thể đổi cổng qua biến `UPLOADER_PORT` hoặc giới hạn dung lượng qua `UPLOADER_MAX_MB`, mặc định `30` MB).

### Quy trình thêm bài (`Submit → Commit → Push`)

1. Mở tab **Thêm bài mới**, kéo thả hoặc chọn tệp `.mp3` gốc.
2. Nghe thử qua trình phát âm thanh và kiểm tra thông tin tự trích xuất từ thẻ ID3 (`Title`, `Artist`, `Album`, `durationSec`, gợi ý URL nguồn).
3. Điền/kiểm tra các trường bắt buộc:
   - **License**: chọn một trong 5 giấy phép hợp lệ.
   - **sourceUrl**: liên kết `https://` tới trang nguồn chính thức của bài hát/nghệ sĩ.
   - **Attribution**: câu ghi công đầy đủ (bắt buộc với mọi giấy phép có `BY`; tùy chọn với `CC0-1.0`). Có nút **Tạo lại gợi ý**.
   - **Đã chỉnh sửa so với bản gốc**: bật nếu tệp đã bị cắt/chỉnh sửa so với bản gốc.
4. Bấm **Submit (Xem lại trước khi ghi)** → kiểm tra kỹ tên tệp đích (`docs/tracks/<slug>_<hash8>.mp3`), `docs/meta/<id>.json`, và bản ghi `tracks.json` → bấm **Xác nhận ghi vào repo**. Công cụ sẽ ghi nguyên tử và tự chạy `scripts/build-catalog.mjs` để cập nhật `docs/tracks.json` + `docs/LICENSES.md`.
5. Mở bảng **Git cục bộ (tùy chọn)**: kiểm tra `git diff --stat`, chỉnh thông điệp nếu cần, bấm **Commit** (chỉ gom đúng các tệp vừa thêm và danh mục), rồi bấm **Push** (cần xác nhận).
6. Nếu dùng chế độ `sparse-checkout` và muốn gỡ tệp `.mp3` vừa đẩy khỏi đĩa cho nhẹ máy (chỉ chạy khi working tree sạch): bấm **Gỡ MP3 khỏi đĩa (sparse-checkout reapply)**.

### Lưu ý giấy phép

- **Chỉ chấp nhận**: `CC0-1.0`, `CC-BY-4.0`, `CC-BY-3.0`, `CC-BY-SA-3.0`, `CC-BY-SA-4.0`.
- **Không nhận** nhạc có điều khoản **NC** (NonCommercial / phi thương mại), **ND** (NoDerivatives / không dẫn xuất), hoặc chưa xác minh nguồn.
- Phải điền đúng `sourceUrl` (`https://`) và câu ghi công `attribution` (trừ `CC0-1.0`).

---

## Xóa bài hát

1. Mở tab **Thư viện** (có thể nghe thử từng bài từ tệp cục bộ hoặc URL GitHub Pages nếu đang clone một phần).
2. Tích chọn các bài muốn xóa rồi bấm **Xóa bài đã chọn**, hoặc bấm **Xóa tất cả** (phải gõ đúng `XOA` để xác nhận; danh mục rỗng `tracks: []` vẫn hợp lệ).
3. Công cụ xóa `docs/meta/<id>.json`, chạy lại `scripts/build-catalog.mjs` để cập nhật `docs/tracks.json` và `docs/LICENSES.md` trước, rồi mới xóa tệp `.mp3` trên đĩa (nếu có).
4. Mở bảng **Git cục bộ**, bấm **Commit** (công cụ dùng `git rm --sparse` cho `docs/meta/<id>.json` và `docs/tracks/<file>.mp3`, kể cả khi `.mp3` không nằm trên đĩa) rồi bấm **Push**.

---

## Ambience (âm thanh nền)

Kho cũng lưu trữ các bản thu âm thanh nền (mưa, gió, lửa trại) phục vụ tiện ích **Focus Quest** qua GitHub Pages, tách biệt khỏi danh mục nhạc `.mp3`.

### Cấu trúc & URL công khai

```text
docs/ambience/
├── README.md
└── v1/
    ├── ambience.json
    ├── CREDITS.md
    ├── rain.ogg
    ├── wind.ogg
    └── campfire.ogg
```

- **Manifest công khai**: `https://khangbui2010.github.io/FocusQuest-LOFI-archive/ambience/v1/ambience.json` (các tệp `.ogg` nằm cùng thư mục `/ambience/v1/`).
- **Quy tắc bất biến**: thư mục `v1` là **bất biến**. Sau này nếu cần thay đổi nội dung hoặc thêm/bớt âm thanh, phải tạo thư mục phiên bản mới (ví dụ `docs/ambience/v2/`), không ghi đè `v1`.

### Cách thêm kênh mới (ở phiên bản mới)

1. Tạo thư mục phiên bản mới (ví dụ `docs/ambience/v2/`).
2. Đặt các tệp `.ogg` mono Opus đã chuẩn hóa vào thư mục phiên bản mới.
3. Tạo/cập nhật `ambience.json` trong thư mục đó với đầy đủ thông tin từng kênh, bao gồm `bytes` và `sha256` chính xác của từng tệp, cùng `CREDITS.md`.
4. Chạy kiểm tra tính toàn vẹn:
   ```bash
   npm run verify:ambience
   ```
5. Công cụ upload cục bộ (`npm run upload`) hiện chỉ nhận `.mp3`, vì vậy các tệp ambience được thêm thủ công bằng:
   ```bash
   git add docs/ambience
   ```
   (không dùng `git add -A`).

### Quy tắc giấy phép

- Chỉ chấp nhận cùng danh sách giấy phép với kho nhạc: `CC0-1.0`, `CC-BY-4.0`, `CC-BY-3.0`, `CC-BY-SA-3.0`, `CC-BY-SA-4.0`.
- Không chấp nhận tài sản có điều khoản **NC** (NonCommercial) hoặc **ND** (NoDerivatives).
- Các mục `CC-BY*` / `CC-BY-SA*` bắt buộc có `attribution` không rỗng; `licenseUrl` và `sourceUrl` phải dùng `https://`.

