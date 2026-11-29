/**
 * Cấu hình app Android HK Shop (Capacitor).
 *
 * App không đóng gói giao diện mà mở thẳng web của sàn từ máy chủ (HK_SHOP_SERVER_URL). Nhờ vậy app
 * dùng chung địa chỉ với API: cookie đăng nhập (SameSite=Lax), Socket.IO, trang kết quả VNPay đều chạy
 * như trên trình duyệt, không phải sửa CORS hay cookie của 4 service.
 *
 * Đặt địa chỉ lúc đồng bộ, ví dụ (PowerShell):
 *   $env:HK_SHOP_SERVER_URL = 'http://192.168.1.10:8080'; pnpm --filter @san/mobile sync
 * Mặc định http://localhost:8080: dùng cho máy ảo hoặc điện thoại cắm cáp USB sau khi chạy
 * `pnpm --filter @san/mobile reverse` (adb chuyển localhost:8080 và localhost:9000 về máy tính).
 */
import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = (process.env.HK_SHOP_SERVER_URL ?? 'http://localhost:8080').replace(/\/+$/, '');

const config: CapacitorConfig = {
  appId: 'vn.hkshop.app',
  appName: 'HK Shop',
  // Trang dự phòng đóng gói sẵn trong app (khi không mở được máy chủ)
  webDir: 'www',
  server: {
    url: serverUrl,
    // Máy chủ demo trên LAN chạy http, chưa có https
    cleartext: serverUrl.startsWith('http://'),
    // Mở ngay trong app (không bật trình duyệt ngoài) để VNPay sandbox quay về được trang kết quả
    allowNavigation: ['sandbox.vnpayment.vn', '*.vnpayment.vn'],
    errorPath: 'offline.html',
  },
  plugins: {
    // Web chưa dùng viewport-fit=cover: để Android chừa chỗ thanh trạng thái/thanh điều hướng,
    // nội dung không bị che dưới tai thỏ. Vùng thanh trạng thái nền sáng nên icon màu tối (LIGHT)
    SystemBars: { insetsHandling: 'native', style: 'LIGHT' },
  },
  android: {
    // Chỉ bật khi build debug; bản phát hành không cho Chrome DevTools soi WebView
    webContentsDebuggingEnabled: process.env.NODE_ENV !== 'production',
  },
};

export default config;
