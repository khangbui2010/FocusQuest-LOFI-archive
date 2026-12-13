# ARCHIVE-1 — Track uploader

## 1. Cấu trúc repo đã phát hiện (Chặng 0)

- **Vị trí `tracks.json`**: `docs/tracks.json` (`schemaVersion: 1`, 14 bài ban đầu).
- **Nơi đặt tệp `.mp3`**: `docs/tracks/` (giá trị `file` trong `tracks.json` là tên tệp sạch, không có `/`).
- **Nguồn dữ liệu gốc & cơ chế build**:
  - `docs/meta/*.json` chứa metadata chi tiết của từng bài (kèm `order`, `attribution`, và từ nay có thêm `sha256` tùy chọn cho bài mới).
  - `scripts/build-catalog.mjs` gộp `docs/meta/*.json` thành `docs/tracks.json` và `docs/LICENSES.md`.
  - `.github/workflows/build-catalog.yml` chạy `node scripts/build-catalog.mjs` trên nhánh `main` mỗi khi `docs/meta/**`, `docs/tracks/**` hoặc `scripts/build-catalog.mjs` thay đổi.
- **Tài liệu khác**: `CONTRIBUTING.md`, `README.md` (mới tạo), `.gitignore` (mới tạo).
- **Nhánh / nguồn GitHub Pages**: nhánh `main`, thư mục `docs/` (`https://khangbui2010.github.io/FocusQuest-LOFI-archive/`).

---

## 2. Thư viện đã chọn và lý do

- **`express` (`^5.3.0`)**: Đã có sẵn trong `package.json`; dùng tạo máy chủ HTTP cục bộ nhẹ, bind cứng `127.0.0.1`, phục vụ giao diện tĩnh + API kiểm tra/ghi/xóa/git.
- **`multer` (`^2.5.0`)**: Xử lý tải lên `multipart/form-data` trong bộ nhớ (`memoryStorage`) kèm giới hạn kích thước tệp (mặc định `30 MB`), tránh ghi tệp tạm không kiểm soát xuống đĩa.
- **`music-metadata` (`^13.4.0`)**: Đọc cấu trúc MPEG/MP3 và thẻ ID3 (`TIT2`, `TPE1`, `TALB`, `WOAS`, `WOAF`, `WCOP`, `TCOP`, `COMM`) thuần JS trên Node 22 không cần biên dịch native.
- **`node:test` + `node:assert/strict`**: Bộ chạy test tích hợp sẵn trong Node 22, không thêm phụ thuộc ngoài.

---

## 3. Danh sách tệp mới và tệp đã sửa

### Tệp mới
- `.gitignore`: bỏ qua `node_modules/`, `.DS_Store`, `tools/uploader/.tmp/`, `*.tmp.*`, `.env*`.
- `README.md`: hướng dẫn Node, clone đầy đủ / clone một phần (`--depth 1`, `--filter=blob:none` + `sparse-checkout`), thêm bài, xóa bài và quy tắc giấy phép.
- `tools/uploader/catalog-ops.mjs`: logic kiểm tra MP3, trích xuất metadata, sinh `id`/tên tệp, kiểm tra hợp lệ khớp tiện ích, ghi/xóa nguyên tử gọi `buildCatalog()`, phát hiện trùng `sha256`/`hash8`, chốt an toàn sparse-checkout & câu lệnh git.
- `tools/uploader/server.mjs`: máy chủ Express cục bộ (`127.0.0.1`), chống CSRF/DNS-rebinding (`Host`, `Origin`, `Sec-Fetch-Site`, token phiên ngẫu nhiên `X-Session-Token`), chặn path traversal.
- `tools/uploader/public/index.html`, `tools/uploader/public/styles.css`, `tools/uploader/public/app.js`: giao diện web gồm 2 tab **Thêm bài mới** / **Thư viện**, màn hình xem lại, hộp xác nhận xóa (gõ `XOA` khi xóa tất cả), phát nhạc từ tệp cục bộ hoặc URL GitHub Pages khi thiếu tệp cục bộ, và bảng Git tùy chọn.
- `tools/uploader/tests/uploader.test.mjs`: 8 bộ kiểm thử tự động độc lập hoàn toàn với 14 bài thật và không tạo repo git tạm hay remote giả.

### Tệp đã sửa
- `scripts/build-catalog.mjs`:
  - Tách và xuất hàm `buildCatalog()` dùng chung giữa CI và `tools/uploader` (một nguồn sự thật duy nhất).
  - Cho phép danh mục rỗng (`tracks: []`) không báo lỗi thoát mã 1.
  - Xuất khóa tùy chọn `attribution` sang `docs/tracks.json` khi có giá trị (bỏ khóa khi trống).
  - Cho phép khóa tùy chọn `sha256` (chuỗi hex 64 ký tự) trong `docs/meta/*.json` (không xuất ra `docs/tracks.json`).
  - Nới kiểm tra `durationSec` thành số nguyên `0..86400` và `file.length <= 200` khớp quy tắc tiện ích; ghi tệp nguyên tử qua tệp tạm + `renameSync`.
- `docs/tracks.json`: chạy lại `node scripts/build-catalog.mjs` (14 bài giữ nguyên thứ tự và trường cũ, chỉ bổ sung `attribution` từ `docs/meta/*.json`).
- `package.json`: bổ sung `"upload"`, `"test"`, cập nhật `"lint"`.

---

## 4. Mô tả luồng hoạt động

1. **Thêm bài mới**: Chọn/kéo thả `.mp3` → nghe thử cục bộ (`URL.createObjectURL`) → `POST /api/inspect` kiểm tra magic/frame MP3 + `music-metadata`, tính `sha256`, phát hiện trùng qua `meta.sha256`, file trên đĩa hoặc tiền tố 8 ký tự `_<hash8>.mp3` → chỉnh/điền form & kiểm tra lỗi inline → **Submit** mở màn hình xem lại → **Xác nhận ghi vào repo** chạy `git fetch` kiểm tra đi sau remote, ghi nguyên tử `.mp3` rồi `docs/meta/<id>.json` (`order = maxOrder + 1`, `sha256`), rồi gọi `buildCatalog()`. Nếu lỗi giữa chừng thì xóa ngay tệp vừa ghi (hoàn tác).
2. **Thư viện & Xóa bài**: Liệt kê từ `docs/tracks.json` + `docs/meta/*.json`; bài có `.mp3` trên đĩa phát qua `/api/audio/<file>`, bài không có trên đĩa phát trực tiếp từ `https://khangbui2010.github.io/FocusQuest-LOFI-archive/tracks/<file>`. Khi xác nhận xóa: xóa `docs/meta/<id>.json` → gọi `buildCatalog()` cập nhật `docs/tracks.json` và `docs/LICENSES.md` trước → xóa `.mp3` trên đĩa (bỏ qua nếu không có sẵn trên đĩa, báo rõ tệp còn sót nếu lỗi xóa mà không hoàn tác `tracks.json`).
3. **Chốt an toàn Git & sparse-checkout**:
   - Từ chối ghi/xóa nếu `core.sparseCheckout = true` mà `docs/tracks/` không nằm ngoài vùng sparse.
   - Cảnh báo nếu phát hiện `.mp3` thiếu trên đĩa ngoài thao tác xóa của công cụ và không bao giờ đưa vào commit.
   - Không cho Commit khi `git status --porcelain` có tệp `.mp3` ở trạng thái `D` không nằm trong danh sách xóa của công cụ.
   - Chỉ cho phép chạy `git sparse-checkout reapply` khi working tree sạch (`git status --porcelain` rỗng).

---

## 5. Danh sách từng lệnh Git công cụ thực thi

- **Kiểm tra trạng thái sparse-checkout (trước khi ghi/xóa/reapply):**
  - `git rev-parse --is-inside-work-tree`
  - `git config --bool core.sparseCheckout`
  - `git sparse-checkout list`
- **Kiểm tra nhánh đi sau remote (trước khi ghi/xóa và khi mở trang):**
  - `git rev-parse --abbrev-ref --symbolic-full-name @{u}` (dự phòng `git rev-parse --abbrev-ref HEAD` + `git remote`)
  - `git fetch --quiet`
  - `git rev-list --left-right --count HEAD...<upstream>`
- **Xem diff sau khi ghi/xóa:**
  - `git diff --stat -- <exact-paths>`
  - `git status --short -- <exact-paths>`
- **Luồng Thêm bài (khi bấm Commit):**
  - `git status --porcelain` *(chặn nếu có `.mp3` trạng thái `D`)*
  - `git add --sparse -- docs/tracks/<file>.mp3 docs/meta/<id>.json docs/tracks.json docs/LICENSES.md`
  - `git commit -m "<message>" -- docs/tracks/<file>.mp3 docs/meta/<id>.json docs/tracks.json docs/LICENSES.md`
- **Luồng Xóa bài (khi bấm Commit):**
  - `git status --porcelain` *(chặn nếu có `.mp3` trạng thái `D` ngoài danh sách xóa)*
  - `git rm --sparse --ignore-unmatch -f -- docs/tracks/<file>.mp3 docs/meta/<id>.json`
  - `git add --sparse -- docs/tracks.json docs/LICENSES.md`
  - `git commit -m "<message>" -- docs/tracks.json docs/LICENSES.md docs/tracks/<file>.mp3 docs/meta/<id>.json`
- **Luồng Push (chỉ bật sau Commit, có hộp xác nhận):**
  - `git push` *(không bao giờ dùng `--force`)*
- **Luồng Reapply để gỡ MP3 khỏi đĩa (chỉ khi working tree sạch):**
  - `git status --porcelain` *(phải rỗng)*
  - `git sparse-checkout reapply` *(không bao giờ dùng `rm`, `git clean`, `git reset --hard`)*

---

## 6. Kết quả kiểm thử (số liệu thực tế)

- `npm test` (`node --test tools/uploader/tests/*.test.mjs`): **8/8 bài test đạt (pass: 8, fail: 0)**, thời gian ~828 ms.
  - Bao gồm: slug/tiếng Việt/ký tự độc hại, đọc ID3 + thiếu thẻ, ánh xạ 5 giấy phép + toàn bộ giới hạn kiểm tra, ghi nguyên tử + hoàn tác khi lỗi giữa chừng + giữ nguyên bản ghi cũ + idempotent sau `buildCatalog`, xóa một/nhiều/tất cả (`tracks: []`) + JSON cập nhật trước khi unlink + thêm bài vào danh mục rỗng, fixture không có MP3 (URL GitHub Pages + trùng `hash8`), bảo mật HTTP (`127.0.0.1`, `Host`/`Origin`/token, non-MP3, path traversal, `XOA`), và logic Git/sparse-checkout/chốt an toàn `D`-mp3/reapply.
- `npm run lint`: **đạt (exit 0)** trên tất cả các tệp JS/MJS.
- `npm run build` (`node scripts/build-catalog.mjs`): **đạt (exit 0)** với 14 bài hiện có; chạy lại lần 2 giữ nguyên `updatedAt` và không sinh khác biệt.
- Thử đầu-cuối trên bản sao thư mục `docs/` + `scripts/` trong thư mục tạm: `E2E_COPY_TEST_PASSED` (thêm bài → idempotent → xóa bài → idempotent → xóa sạch thư mục tạm).
- `bun audit`: **0 lỗ hổng** (kiểm tra 76 gói).

---

## 7. Các quyết định tự đưa ra & Rủi ro

- **Quyết định**:
  - Giữ `server.js` và `"dev": "node server.js"` ở gốc để không ảnh hưởng môi trường xem trước hiện tại, đồng thời đặt toàn bộ công cụ uploader tại `tools/uploader/` với lệnh `"upload": "node tools/uploader/server.mjs"`.
  - Khi `sparse-checkout` chưa bật (clone đầy đủ), công cụ vẫn cho phép ghi/xóa bình thường; chỉ khi `core.sparseCheckout = true` mới kích hoạt chốt bắt buộc `docs/tracks/` nằm ngoài vùng sparse.
  - Tự động rơi về không `--sparse` nếu máy người dùng dùng Git cũ hơn bản hỗ trợ `--sparse`.
- **Rủi ro**:
  - Nếu chạy trong môi trường không có mạng, `git fetch` trước khi ghi sẽ báo lưu ý không fetch được chứ không chặn người dùng thao tác cục bộ; người dùng cần tự chú ý kéo code mới khi có mạng.
  - Tiện ích Focus Quest cache `tracks.json` tối đa 6 giờ, nên sau khi xóa hết bài hoặc thêm bài mới, trình duyệt/tiện ích có thể mất tối đa 6 giờ (hoặc cần làm mới cache) để thấy thay đổi từ GitHub Pages.

---

## 8. Bảng kiểm tay trên repo thật (dành cho chủ dự án)

| STT | Hạng mục kiểm tay | Cách thực hiện | Kết quả mong đợi |
|---|---|---|---|
| 1 | Clone một phần | `git clone --filter=blob:none --sparse <repo> && git sparse-checkout set --no-cone '/*' '!/docs/tracks/*.mp3'` | `docs/tracks/` không có các `.mp3` cũ trên đĩa; `docs/meta/` và `docs/tracks.json` có đủ. |
| 2 | Chạy công cụ & nghe thử Pages | Chạy `npm run upload`, mở `http://127.0.0.1:4173`, vào tab **Thư viện** | Hiện cảnh báo thiếu MP3 cục bộ; bấm play nghe thử các bài cũ phát được trực tiếp từ GitHub Pages. |
| 3 | Submit một bài thật | Chọn một `.mp3` hợp lệ ở tab **Thêm bài mới**, điền form, **Submit → Xác nhận** | Tạo `docs/tracks/<slug>_<hash8>.mp3`, `docs/meta/<id>.json` (có `sha256` & `order` cuối), `docs/tracks.json` và `docs/LICENSES.md` tự cập nhật; chạy `npm run build` lần nữa không đổi gì. |
| 4 | Kiểm tra chốt an toàn `D` | Dùng lệnh hệ thống xóa nhầm 1 `.mp3` khác rồi thử Commit trong UI | Công cụ chặn Commit và báo lỗi phát hiện `.mp3` trạng thái `D` ngoài thao tác công cụ; khôi phục lại bằng `git checkout -- <file>`. |
| 5 | Commit, Push & Reapply | Bấm **Commit**, xác nhận **Push**, rồi bấm **Gỡ MP3 khỏi đĩa (sparse-checkout reapply)** khi tree sạch | Push lên `main` thành công, Action `build-catalog.yml` chạy xanh; sau reapply, tệp `.mp3` vừa thêm được gỡ khỏi đĩa qua Git. |
| 6 | Xóa thử bài vừa thêm | Vào tab **Thư viện**, chọn bài vừa thêm → **Xóa bài đã chọn** → Commit → Push | Cả `docs/meta/<id>.json` và `docs/tracks/<file>.mp3` biến mất khỏi git (`git rm --sparse`), `tracks.json` không còn bài đó. |
| 7 | Kiểm tra phía tiện ích Focus Quest | Mở tiện ích Focus Quest và tải lại danh mục từ GitHub Pages | `tracks.json` mới được nạp hợp lệ, không bị loại bản ghi nào, bài mới phát được trực tuyến. |
