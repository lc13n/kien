# @san/mobile: app Android HK Shop

Vỏ app Android làm bằng [Capacitor](https://capacitorjs.com) 8. App **mở web của sàn từ máy chủ**
(cả 3 khu: mua hàng, Kênh người bán, quản trị), nên mọi chức năng web có thì app có, không phải viết lại giao diện.

Vì sao mở từ máy chủ mà không đóng gói web vào app: web gọi API cùng địa chỉ, giữ đăng nhập bằng cookie
`SameSite=Lax`, VNPay/trang mô phỏng đưa người mua về `WEB_URL`. Mở từ máy chủ thì tất cả chạy y như trình duyệt,
không phải mở CORS hay đổi cookie ở 4 service.

## Cần cài

- JDK 21 (đã có).
- **Android Studio** (kèm Android SDK 36). Cài xong mở một lần để nó tải SDK, rồi đặt biến
  `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk` (hoặc tạo `android/local.properties` với dòng `sdk.dir=...`).

## Chạy thử

1. Bật cả hệ thống: `pnpm app:up` (web ở cổng 8080, ảnh MinIO ở cổng 9000).
2. Mở máy ảo (trên máy đồ án đã có máy ảo `HK_Shop_Pixel`; Android Studio → Device Manager → ▶), hoặc cắm điện thoại
   đã bật _Gỡ lỗi USB_.
3. Cho `localhost` trong máy ảo/điện thoại trỏ về máy tính (làm lại mỗi lần khởi động máy ảo hoặc cắm lại cáp):

   ```bash
   pnpm --filter @san/mobile reverse
   ```

   Nhờ vậy app, ảnh sản phẩm (`localhost:9000`), trang thanh toán và link trong email dùng đúng địa chỉ như trên máy tính,
   không phải đổi cấu hình máy chủ.

4. Build và cài: `pnpm --filter @san/mobile apk` rồi
   `adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`.
   Hoặc mở Android Studio (`pnpm --filter @san/mobile open`) và bấm Run.

### Điện thoại qua Wi-Fi (không cắm cáp)

Dùng IP LAN của máy tính (xem bằng `ipconfig`), ví dụ `http://192.168.1.10:8080`:

- Đặt `PUBLIC_WEB_URL=http://192.168.1.10:8080` trong `.env` ở gốc rồi chạy lại `pnpm app:up`, để trang thanh toán đưa
  người mua về đúng máy chủ. Có thể phải mở cổng 8080 trên Windows Firewall.
- Build với địa chỉ đó (PowerShell): `$env:HK_SHOP_SERVER_URL = 'http://192.168.1.10:8080'; pnpm --filter @san/mobile apk`.
- **Hạn chế khi chạy Docker (đã thử 19/11/2026):**
  - Bị đăng xuất sau khi vé đăng nhập hết hạn hoặc khi mở lại app: Docker chạy `NODE_ENV=production` nên cookie làm
    mới phiên có cờ `Secure`, mà `http://<IP LAN>` không phải kết nối bảo mật nên WebView (và trình duyệt điện thoại)
    bỏ cookie đó. `localhost` thì được coi là bảo mật nên cách cắm cáp không bị.
  - Ảnh sản phẩm demo không hiện: đường dẫn ảnh lưu đầy đủ `http://localhost:9000/...` trong database lúc nạp dữ liệu.

  Vì vậy buổi demo nên dùng cách cắm cáp (`adb reverse`), hoặc chạy trên k3s có https.

Đổi địa chỉ máy chủ (ví dụ khi lên k3s) thì build lại.

## Giới hạn

- **Không có đăng nhập Google trong app:** Google chặn đăng nhập OAuth trong WebView, nên trang đăng nhập/đăng ký
  ẩn nút Google khi chạy trong app (`apps/web/src/lib/native-app.ts`). Dùng email và mật khẩu.
- Không có mạng hoặc máy chủ tắt: app hiện trang "Không kết nối được máy chủ" (`www/offline.html`).
- Nút Back của Android lùi trang trong web; tới trang đầu thì thoát app.
- Biểu tượng app đang là biểu tượng mặc định của Capacitor. Thay ở `android/app/src/main/res/mipmap-*`
  (Android Studio: chuột phải `res` → New → Image Asset).

## Các file

| File                                                        | Để làm gì                                                     |
| ----------------------------------------------------------- | ------------------------------------------------------------- |
| `capacitor.config.ts`                                       | Tên app, mã app `vn.hkshop.app`, địa chỉ máy chủ, trang lỗi   |
| `www/`                                                      | Trang đóng gói sẵn trong app (chỉ dùng khi không mở được web) |
| `android/`                                                  | Project Android Studio do Capacitor sinh ra                   |
| `android/app/src/main/java/vn/hkshop/app/MainActivity.java` | Xử lý nút Back                                                |
