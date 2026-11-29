# Tổng kết MOB-01: app Android HK Shop

Ngày 19/11/2026. Code trên nhánh `feat/MOB-01-android-capacitor`, commit `6e9233f`. Nhánh này tách từ `feat/REC-goi-y-san-pham`
nên Pull Request sẽ kèm các commit P7 nếu nhánh đó chưa merge. Cách build và chạy: `apps/mobile/README.md`.

## 1. Trạng thái

- App chạy trên máy ảo `HK_Shop_Pixel` (Android 16, SDK 36), mở được cả 3 khu: mua hàng, Kênh người bán, quản trị.
- App **đang kết nối được backend** (kiểm lại 19/11/2026): máy ảo bật `adb reverse` cổng 8080 và 9000; gọi API từ trong app trả 200.
- `pnpm lint`, `typecheck` qua. Chưa push, chưa mở Pull Request.

## 2. Cách làm

App là vỏ **Capacitor 8.6** (thư viện bọc web thành app native), **mở web của sàn từ máy chủ** thay vì đóng gói web vào app.

Vì sao: web gọi API cùng địa chỉ, giữ đăng nhập bằng cookie `SameSite=Lax`, VNPay đưa người mua về `WEB_URL`, chat dùng
Socket.IO. Mở từ máy chủ thì tất cả chạy y như trình duyệt, **không phải đổi CORS hay cookie ở 4 service**.

```
Điện thoại / máy ảo                       Máy tính
┌──────────────────────┐   adb reverse   ┌──────────────────────────────┐
│ App HK Shop (WebView)│ ──localhost:8080─▶ nginx web ─▶ 4 service      │
│                      │ ──localhost:9000─▶ MinIO (ảnh sản phẩm)        │
└──────────────────────┘                 └──────────────────────────────┘
```

Địa chỉ máy chủ đặt bằng biến môi trường `HK_SHOP_SERVER_URL` lúc build (mặc định `http://localhost:8080`).

## 3. File đã thêm và sửa

| File | Nội dung |
| --- | --- |
| `apps/mobile/` (mới) | `capacitor.config.ts` (mã app `vn.hkshop.app`, địa chỉ máy chủ, cho phép mở trang VNPay trong app, trang lỗi), `www/offline.html`, `scripts/gradle.mjs`, project `android/` |
| `apps/mobile/android/.../MainActivity.java` | Nút Back lùi trang web, tới trang đầu thì thoát; lưu cookie xuống máy khi app vào nền (không mất đăng nhập khi tắt nhanh) |
| `apps/web/src/lib/native-app.ts` (mới) | Nhận biết đang chạy trong app |
| `apps/web/src/pages/auth/login.tsx`, `register.tsx` | Ẩn nút Google trong app (Google chặn đăng nhập trong WebView) |
| `apps/web/nginx.conf` | `index.html` không lưu bộ nhớ đệm, để app luôn lấy bản web mới |
| `infra/docker-compose.yml`, `.env.example` | Biến `PUBLIC_WEB_URL` (dùng khi điện thoại vào qua Wi-Fi) |
| `CLAUDE.md`, `eslint.config.mjs`, `.prettierignore` | Thêm dòng `apps/mobile`, bỏ qua thư mục `android/` khi kiểm code |

## 4. Kết quả chạy thử trên máy ảo

| Chức năng | Kết quả |
| --- | --- |
| Trang chủ, ảnh sản phẩm | Đạt (58 sản phẩm, ảnh hiện đủ) |
| Đăng ký + mã 6 số qua email (Mailpit), đăng nhập email | Đạt |
| Giữ đăng nhập khi tắt app, kể cả khi máy ảo sập | Đạt |
| Tìm kiếm không dấu | Đạt |
| Giỏ hàng, đặt hàng, thanh toán mô phỏng | Đạt |
| Đơn COD, hủy đơn có lý do | Đạt |
| Chat realtime, gửi ảnh từ thư viện ảnh Android | Đạt |
| Thông báo realtime (chuông) | Đạt |
| Kênh người bán, quản trị trên màn hình điện thoại | Đạt |
| Nút Back, xoay ngang giữ trạng thái, bàn phím không che ô nhập | Đạt |
| Mất kết nối: trang "Không kết nối được máy chủ" và nút Thử lại | Đạt |

## 5. VNPay sandbox và GHN dev

Khóa nằm trong `.env` của service (không commit). `pnpm check:integrations`: cả hai kết nối được.

- **VNPay:** trang thanh toán mở ngay trong app. Thanh toán thẻ test NCB thành công (mã 00, đơn `261119CPNB85`). Nhưng
  bước tra cứu giao dịch (querydr) của VNPay sandbox trả mã 99 cho **mọi** yêu cầu, kể cả yêu cầu cố tình sai, nên
  hệ thống để đơn ở "đang tra cứu" và chưa ghi "đã trả" (đúng luật tiền ở `CLAUDE.md` mục 4.7). Lỗi phía sandbox, không
  phải code. Khi sandbox chạy lại, job đối soát tự cập nhật.
- **GHN:** tính phí thử ra 20.900đ, nhưng trang đặt hàng dùng phí dự phòng 30.000đ vì địa chỉ người mua và địa chỉ lấy
  hàng của 2 shop trong dữ liệu demo dùng mã quận/phường mẫu. Danh sách tỉnh/huyện/xã chỉ đồng bộ từ GHN lúc database
  trống hoặc lúc 3 giờ sáng.

## 6. Giới hạn đã biết

- **Không có đăng nhập Google trong app**; dùng email và mật khẩu.
- **Điện thoại qua Wi-Fi (IP LAN, http):** bị đăng xuất khi vé đăng nhập hết hạn, vì Docker chạy `NODE_ENV=production`
  nên cookie làm mới phiên có cờ `Secure`, mà `http://<IP LAN>` không được coi là bảo mật. Ảnh demo cũng không hiện vì
  đường dẫn ảnh lưu sẵn `http://localhost:9000/...`. Buổi demo nên **cắm cáp USB và dùng `adb reverse`**, hoặc chạy k3s có https.
- **Máy ảo bản 37.2.13 trên máy đồ án sập** khi mở trang chọn ngân hàng của VNPay (lỗi trình giả lập lúc tra DNS, có thể
  do nhiều card mạng VPN). Điện thoại thật không gặp; có thể tắt bớt VPN rồi thử lại.
- Biểu tượng app còn là biểu tượng mặc định của Capacitor.

## 7. Cần chủ đồ án quyết

1. Push nhánh và mở Pull Request (kèm hay chờ P7 merge trước).
2. Cách xử lý cookie `Secure` khi dùng Wi-Fi: (đề xuất) demo bằng cáp USB; hoặc thêm biến `COOKIE_SECURE` cho user-service;
   hoặc chờ k3s có https.
3. Dữ liệu địa chỉ demo cho GHN: (đề xuất) sau khi đồng bộ danh sách GHN, nhập lại địa chỉ người mua và địa chỉ lấy hàng
   trên app; hoặc sửa `seed:demo` dùng mã GHN thật.

## 8. Chạy lại nhanh

```bash
pnpm app:up                                  # bật backend + web ở cổng 8080
pnpm --filter @san/mobile reverse            # mỗi lần mở máy ảo / cắm lại cáp
pnpm --filter @san/mobile apk                # build app
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```
