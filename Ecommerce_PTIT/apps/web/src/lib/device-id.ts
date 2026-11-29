/**
 * Mã thiết bị (P7, chống gian lận): một mã ngẫu nhiên tạo lần đầu và lưu trong trình duyệt, gửi kèm khi đặt hàng
 * (header X-Device-Id). Marketplace chỉ băm mã này vào sự kiện order.placed, không lưu. Không chứa thông tin gì về
 * máy hay người dùng. Trình duyệt chặn lưu trữ thì không gửi (đặt hàng vẫn bình thường).
 */
const KEY = 'hk-device-id';

export function getDeviceId(): string | null {
  try {
    let id = localStorage.getItem(KEY);
    if (!id || !/^[a-z0-9-]{8,64}$/.test(id)) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}
