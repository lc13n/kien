# Tắt và bật lại web và app Android

Hướng dẫn cho máy đồ án (Windows). Hệ thống chạy trong Docker (`pnpm app:up`): web ở `http://localhost:8080`,
ảnh sản phẩm (MinIO) ở cổng 9000. App Android mở web đó qua đường nối `adb reverse`. Cách build app: `apps/mobile/README.md`.

Mọi lệnh `pnpm` chạy ở thư mục gốc của repo.

## 1. Tắt

Tắt theo thứ tự: app → máy ảo → backend.

```bash
# 1. Đóng app trên máy ảo (không bắt buộc)
adb shell am force-stop vn.hkshop.app

# 2. Tắt máy ảo (hoặc bấm nút X trên cửa sổ máy ảo)
adb emu kill

# 3. Tắt web và 4 service, kèm PostgreSQL, RabbitMQ, Redis, MinIO, Mailpit
pnpm app:down
```

`pnpm app:down` **giữ nguyên dữ liệu** (tài khoản, đơn hàng, ảnh), vì dữ liệu nằm trong volume `pgdata` và `miniodata`
của Docker. Lần bật sau dữ liệu vẫn còn.

> **Không** chạy `docker compose ... down -v`: cờ `-v` xóa luôn volume, mất hết database và ảnh. Chỉ dùng khi muốn
> làm lại từ đầu (xem mục 4).

Muốn tắt hẳn để giải phóng RAM: thoát Docker Desktop (chuột phải biểu tượng cá voi ở khay hệ thống → Quit).

## 2. Bật lại

Bật theo thứ tự ngược lại: backend → máy ảo → đường nối → app.

### Bước 1: bật backend và web

Mở Docker Desktop, đợi nó báo _Engine running_, rồi:

```bash
pnpm app:up
```

Lệnh này build lại image nếu code đổi, nên lần đầu sau khi sửa code mất vài phút. Code không đổi thì vài giây.

Kiểm tra: mở `http://localhost:8080` trên trình duyệt máy tính, thấy trang chủ có sản phẩm là được. Mới bật thì các service
cần khoảng 20–30 giây để sẵn sàng; nếu báo lỗi thì đợi chút rồi tải lại. Xem trạng thái:

```bash
docker compose -f infra/docker-compose.yml --profile app ps
```

Cột `STATUS` của các service đều phải là `Up` (không phải `Restarting`).

### Bước 2: bật máy ảo

Cách 1: Android Studio → **Device Manager** → bấm ▶ ở dòng `HK_Shop_Pixel`.

Cách 2: bằng lệnh (PowerShell):

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd HK_Shop_Pixel
```

Đợi tới khi thấy màn hình chính Android, rồi kiểm tra máy tính đã thấy máy ảo:

```bash
adb devices        # phải có dòng: emulator-5554   device
```

Dùng điện thoại thật thì cắm cáp USB (đã bật _Gỡ lỗi USB_) và bấm _Cho phép_ trên điện thoại.

### Bước 3: nối `localhost` của máy ảo về máy tính

**Phải làm lại mỗi lần bật máy ảo hoặc cắm lại cáp**, vì đường nối mất khi máy ảo tắt:

```bash
pnpm --filter @san/mobile reverse
adb reverse --list     # phải thấy 2 dòng tcp:8080 và tcp:9000
```

Quên bước này thì app hiện trang **"Không kết nối được máy chủ"**. Chạy lệnh trên rồi bấm **Thử lại** trong app.

### Bước 4: mở app

Bấm biểu tượng **HK Shop** trên máy ảo, hoặc:

```bash
adb shell monkey -p vn.hkshop.app 1
```

App đã cài từ trước thì không cần build lại. Chỉ build và cài lại khi sửa `apps/mobile` (ví dụ đổi địa chỉ máy chủ,
sửa `MainActivity.java`):

```bash
pnpm --filter @san/mobile apk
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Sửa web (`apps/web`) thì **không** phải build lại app: chạy `pnpm app:up` để build lại web, rồi đóng và mở lại app
là thấy bản mới.

## 3. Chỉ khởi động lại một phần

| Muốn | Lệnh |
| --- | --- |
| Khởi động lại một service (ví dụ sau khi sửa `.env` của nó) | `docker compose -f infra/docker-compose.yml --profile app up -d --force-recreate user-service` |
| Build lại sau khi sửa code một service hoặc web | `pnpm app:up` |
| Xem log một service | `docker compose -f infra/docker-compose.yml logs -f --tail 100 payment-service` |
| Tải lại app mà không tắt máy ảo | `adb shell am force-stop vn.hkshop.app` rồi mở lại app |
| Xóa dữ liệu app (đăng nhập, bộ nhớ đệm) | `adb shell pm clear vn.hkshop.app` |

Sửa `.env` của service thì chỉ cần `--force-recreate` service đó, không phải build lại. Đổi khóa ký JWT
(`JWT_PRIVATE_KEY`) thì mọi người, kể cả app, phải đăng nhập lại.

## 4. Làm lại từ đầu (xóa hết dữ liệu)

Chỉ làm khi dữ liệu demo bị hỏng và muốn nạp lại:

```bash
docker compose -f infra/docker-compose.yml --profile app down -v   # XÓA database và ảnh
pnpm app:up
pnpm seed:demo                                                    # nạp lại dữ liệu demo (README)
adb shell pm clear vn.hkshop.app                                  # app quên phiên đăng nhập cũ
```

## 5. Gặp lỗi

| Hiện tượng | Cách xử lý |
| --- | --- |
| App: "Không kết nối được máy chủ" | Backend chưa bật (bước 1) hoặc quên `reverse` (bước 3). Làm xong bấm **Thử lại** |
| App mở được nhưng không có ảnh sản phẩm | Thiếu đường nối cổng 9000: chạy lại `pnpm --filter @san/mobile reverse` |
| `adb devices` không thấy máy ảo | Máy ảo chưa bật xong; hoặc chạy `adb kill-server` rồi `adb devices` |
| `pnpm app:up` báo không kết nối được Docker | Docker Desktop chưa chạy; mở nó và đợi _Engine running_ |
| Một service cứ `Restarting` | Xem log (mục 3). Thường do thiếu biến trong `services/<ten>/.env` (ví dụ `JWT_PRIVATE_KEY`) |
| Báo cổng 8080 đã bị dùng | Có chương trình khác chiếm cổng: tắt nó, hoặc đặt `WEB_PORT` khác trong `.env` gốc và build lại app với `HK_SHOP_SERVER_URL` tương ứng |
| Máy ảo tự tắt khi mở trang VNPay | Lỗi trình giả lập trên máy đồ án; tắt bớt VPN rồi bật lại máy ảo, hoặc dùng điện thoại thật |
| App vẫn hiện giao diện web cũ | Đóng hẳn app rồi mở lại; vẫn cũ thì `adb shell pm clear vn.hkshop.app` |

## 6. Tóm tắt

```bash
# Tắt
adb emu kill
pnpm app:down

# Bật
pnpm app:up                                                         # đợi ~30 giây
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd HK_Shop_Pixel   # PowerShell, hoặc Device Manager
pnpm --filter @san/mobile reverse                                   # mỗi lần bật máy ảo
# mở app HK Shop trên máy ảo
```
