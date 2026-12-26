# ARCHIVE-2 — Tài sản ambience (`v1`)

Đã sao chép nguyên vẹn 5 tệp ambience vào `docs/ambience/v1/`, thêm công cụ kiểm tra `scripts/verify-ambience.mjs` kèm bộ test `scripts/tests/verify-ambience.test.mjs`, và cập nhật tài liệu.

## 1. Tệp đã thêm và đã sửa

### Tệp đã thêm

| Đường dẫn | Dung lượng (byte) |
| --- | ---: |
| `docs/ambience/v1/rain.ogg` | 62618 |
| `docs/ambience/v1/wind.ogg` | 303550 |
| `docs/ambience/v1/campfire.ogg` | 72221 |
| `docs/ambience/v1/ambience.json` | 3312 |
| `docs/ambience/v1/CREDITS.md` | 1209 |
| `docs/ambience/README.md` | 1598 |
| `scripts/verify-ambience.mjs` | 13129 |
| `scripts/tests/verify-ambience.test.mjs` | 5517 |

### Tệp đã sửa

- `README.md` (chỉ thêm mục `## Ambience (âm thanh nền)` ở cuối tệp, không sửa phần có sẵn)
- `package.json` (thêm script `verify:ambience`, thêm `node --check scripts/verify-ambience.mjs` vào `lint`, thêm `scripts/tests/*.test.mjs` vào `test`)
- `respond.md` (ghi đè báo cáo của lượt này)

### Xác nhận phạm vi & `git status --short`

- Không sửa, xóa hay đổi tên: `docs/tracks.json`, `docs/LICENSES.md`, `docs/meta/*`, `docs/tracks/*`, `scripts/build-catalog.mjs`, `.github/workflows/*`, `tools/uploader/*`, `server.js`.
- Kết quả chạy `git status --short` trong môi trường workspace:
  ```text
  fatal: not a git repository (or any of the parent directories): .git
  ```
  *(Workspace snapshot này không chứa thư mục `.git`; cần kiểm tra lại `git status --short` trên bản clone thật trước khi commit.)*

## 2. Kiểm tra toàn vẹn 3 tệp `.ogg` so với manifest & bảng chuẩn

| Tệp | Kích thước thực (byte) | Kích thước manifest (byte) | SHA-256 thực tế | Khớp manifest | Khớp bảng chuẩn | Ogg/Opus | Kết quả |
| --- | ---: | ---: | --- | :---: | :---: | :---: | :---: |
| `rain.ogg` | 62618 | 62618 | `d866cf9e87748b9c586011969cd16f0f9daa7fee9307e944fb52c3da8336fa1f` | OK | OK | OK (`OggS` + `OpusHead`) | **OK** |
| `wind.ogg` | 303550 | 303550 | `89085610e116d2cb04b867f477f26657dbdc3e578a1e4248c958af4490364603` | OK | OK | OK (`OggS` + `OpusHead`) | **OK** |
| `campfire.ogg` | 72221 | 72221 | `2779b4b9f83a82a67f4dd82dce7a5f2774fec1c0dfaa3b41e66f89662b8a8741` | OK | OK | OK (`OggS` + `OpusHead`) | **OK** |

Kiểm tra sao chép nguyên vẹn byte từ tệp đính kèm sang `docs/ambience/v1/`: cả 5 tệp (`rain.ogg`, `wind.ogg`, `campfire.ogg`, `ambience.json`, `CREDITS.md`) đều trùng từng byte (`byteEqual: true`).

## 3. Kết quả kiểm tra

- `npm run lint`: **PASS** (`node --check` cho `server.js`, `scripts/build-catalog.mjs`, `scripts/verify-ambience.mjs`, `tools/uploader/catalog-ops.mjs`, `tools/uploader/server.mjs`, `tools/uploader/public/app.js`).
- `npm test`: **14/14 PASS** (6 test mới trong `scripts/tests/verify-ambience.test.mjs` + 8 test hiện có trong `tools/uploader/tests/uploader.test.mjs`, 0 fail).
- `npm run verify:ambience`: **25 OK, 0 FAIL**.
- `npm run build`: **PASS** (`OK: 16 bài -> /app/applet/docs/tracks.json, /app/applet/docs/LICENSES.md`).
  - SHA-256 `docs/tracks.json` trước và sau build: `5ec5d04d2b6df4c1718d6562c20686dc6c748ae24304800933ef2ab47aa0d134` (**không đổi**).
  - SHA-256 `docs/LICENSES.md` trước và sau build: `fae7dded06015053f6af1bca824f6756137890b4e07cdf7fe0bc9f0db2c5167e` (**không đổi**).

## 4. Xác nhận ràng buộc

- Không commit, không push.
- Không dùng `git add -A`, không dùng `--force`, `rm -rf`, `git clean`, `git reset --hard`.
- Không cài thêm dependency nào (`scripts/verify-ambience.mjs` và test chỉ dùng module có sẵn của Node).
- Không tạo/sửa/xóa tệp `.mp3`, `docs/tracks.json`, `docs/LICENSES.md`, `docs/meta/*`, `docs/tracks/*`, `scripts/build-catalog.mjs`, `.github/workflows/*`, `tools/uploader/*`, hay `server.js`.

## 5. Việc chủ dự án làm tiếp

1. Kiểm tra `git status --short` trên repo thật, rồi stage đúng các đường dẫn cần thêm/sửa (không dùng `git add -A`):
   ```bash
   git add docs/ambience scripts/verify-ambience.mjs scripts/tests README.md package.json
   ```
   *(Thêm `git add respond.md` nếu bạn muốn lưu cả báo cáo vào repo.)*
2. Commit và push lên nhánh chính.
3. Sau khi GitHub Pages cập nhật, mở kiểm tra:
   `https://khangbui2010.github.io/FocusQuest-LOFI-archive/ambience/v1/ambience.json`
   và ba tệp `.ogg` cùng thư mục (`rain.ogg`, `wind.ogg`, `campfire.ogg`).
