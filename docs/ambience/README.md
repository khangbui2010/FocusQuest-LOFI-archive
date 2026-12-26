# Ambience Assets (`docs/ambience/`)

Thư mục này lưu trữ các tệp âm thanh nền (mono Ogg/Opus) và manifest phiên bản hóa cho tiện ích **Focus Quest**.

- **Cấu trúc**: mỗi phiên bản nằm trong `docs/ambience/<version>/` (ví dụ `v1/`).
- **Tính bất biến**: các thư mục phiên bản đã phát hành (`v1/`) là **bất biến** — khi cần thay đổi tệp hoặc metadata, hãy tạo thư mục phiên bản mới (`v2/`, ...) thay vì ghi đè `v1/`.
- **Phục vụ tĩnh & CORS**: GitHub Pages phục vụ toàn bộ tệp trong `docs/` qua HTTPS kèm header CORS cho phép tiện ích Focus Quest fetch trực tiếp (`https://khangbui2010.github.io/FocusQuest-LOFI-archive/ambience/v1/ambience.json` và các tệp `.ogg` cùng thư mục).

## Nguồn & giấy phép (`v1`)

Thông tin trích từ [`v1/CREDITS.md`](./v1/CREDITS.md):

| Kênh | Tác phẩm | Tác giả | Giấy phép | Nguồn |
| --- | --- | --- | --- | --- |
| `rain` | Rain on Window Loop | alxl | CC0 1.0 | https://opengameart.org/content/rain-on-window-loop |
| `wind` | Wind, Synthesized, A (loop: Wind Loop) | Jonathan Shaw (InspectorJ); loop by AntumDeluge | CC BY 3.0 | https://opengameart.org/content/wind-loop (bản gốc: https://freesound.org/people/InspectorJ/sounds/376415/) |
| `campfire` | Ambiance_Campfire_Loop_Stereo | Nox_Sound | CC0 1.0 | https://freesound.org/s/558967/ |

Ghi công chi tiết và lưu ý chỉnh sửa (mono, baked loop crossfade, high-pass filter, điều chỉnh mức âm, mã hóa Opus) xem tại [`v1/CREDITS.md`](./v1/CREDITS.md).
