/**
 * Đang chạy trong app Android HK Shop (apps/mobile, Capacitor) hay không. Capacitor gắn `window.Capacitor`
 * vào trang khi app mở web; đọc thẳng biến này nên web không cần cài thư viện Capacitor.
 */
export function isNativeApp(): boolean {
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return cap?.isNativePlatform?.() ?? false;
}
